// Holds the authoritative state and persists it to disk.
//
// Layout of the data directory:
//   state.json             { activeMapId, blackout }
//   maps/<id>/meta.json    MapMeta
//   maps/<id>/image        the uploaded map image
//   maps/<id>/fog.json     { ops, playerView }
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FogOp, MapMeta, Point, Snapshot, View } from '../src/lib/shared/protocol';

interface MapRecord {
	meta: MapMeta;
	ops: FogOp[];
	playerView: View | null;
}

interface PersistedState {
	activeMapId: string | null;
	blackout: boolean;
}

const SAVE_DELAY_MS = 500;

export class Store {
	private maps = new Map<string, MapRecord>();
	private saveTimers = new Map<string, NodeJS.Timeout>();
	activeMapId: string | null = null;
	blackout = false;

	constructor(readonly dir: string) {}

	private get mapsDir() {
		return path.join(this.dir, 'maps');
	}
	private mapDir(id: string) {
		return path.join(this.mapsDir, id);
	}
	imagePath(id: string) {
		return path.join(this.mapDir(id), 'image');
	}

	async init() {
		await fs.mkdir(this.mapsDir, { recursive: true });
		for (const entry of await fs.readdir(this.mapsDir, { withFileTypes: true })) {
			if (!entry.isDirectory()) continue;
			try {
				const dir = this.mapDir(entry.name);
				const meta = JSON.parse(await fs.readFile(path.join(dir, 'meta.json'), 'utf8')) as MapMeta;
				const fog = await readJson<{ ops: FogOp[]; playerView: View | null }>(
					path.join(dir, 'fog.json'),
					{ ops: [], playerView: null }
				);
				this.maps.set(meta.id, { meta, ops: fog.ops, playerView: fog.playerView });
			} catch (err) {
				console.warn(`[fog] Skipping unreadable map folder ${entry.name}:`, err);
			}
		}
		const state = await readJson<PersistedState>(path.join(this.dir, 'state.json'), {
			activeMapId: null,
			blackout: false
		});
		this.activeMapId =
			state.activeMapId && this.maps.has(state.activeMapId) ? state.activeMapId : null;
		this.blackout = state.blackout;
	}

	listMaps(): MapMeta[] {
		return [...this.maps.values()].map((m) => m.meta).sort((a, b) => b.createdAt - a.createdAt);
	}

	get active(): MapRecord | null {
		return this.activeMapId ? (this.maps.get(this.activeMapId) ?? null) : null;
	}

	snapshot(players: Pick<Snapshot, 'playerScreen' | 'playersConnected'>): Snapshot {
		const active = this.active;
		return {
			maps: this.listMaps(),
			activeMapId: this.activeMapId,
			ops: active?.ops ?? [],
			playerView: active?.playerView ?? null,
			blackout: this.blackout,
			...players
		};
	}

	async addMap(
		info: { name: string; width: number; height: number; mime: string },
		body: Readable
	): Promise<MapMeta> {
		const meta: MapMeta = { id: randomUUID(), createdAt: Date.now(), ...info };
		const dir = this.mapDir(meta.id);
		await fs.mkdir(dir, { recursive: true });
		try {
			await pipeline(body, createWriteStream(this.imagePath(meta.id)));
			await writeJsonAtomic(path.join(dir, 'meta.json'), meta);
			await writeJsonAtomic(path.join(dir, 'fog.json'), { ops: [], playerView: null });
		} catch (err) {
			await fs.rm(dir, { recursive: true, force: true });
			throw err;
		}
		this.maps.set(meta.id, { meta, ops: [], playerView: null });
		return meta;
	}

	getMap(id: string): MapMeta | null {
		return this.maps.get(id)?.meta ?? null;
	}

	async deleteMap(id: string) {
		if (!this.maps.delete(id)) return;
		clearTimeout(this.saveTimers.get(id));
		this.saveTimers.delete(id);
		if (this.activeMapId === id) this.setActive(null);
		await fs.rm(this.mapDir(id), { recursive: true, force: true });
	}

	setActive(id: string | null): boolean {
		if (id !== null && !this.maps.has(id)) return false;
		this.activeMapId = id;
		this.saveState();
		return true;
	}

	setBlackout(value: boolean) {
		this.blackout = value;
		this.saveState();
	}

	/** Each mutation only applies to the active map, so stale messages sent just before a map switch are dropped. */
	private activeRecord(mapId: string): MapRecord | null {
		return mapId === this.activeMapId ? this.active : null;
	}

	pushOp(mapId: string, op: FogOp): boolean {
		const rec = this.activeRecord(mapId);
		if (!rec) return false;
		rec.ops.push(op);
		this.saveFog(mapId);
		return true;
	}

	extendStroke(mapId: string, strokeId: string, points: Point[]): boolean {
		const rec = this.activeRecord(mapId);
		if (!rec) return false;
		// The stroke being drawn is almost always the last op, so search from the end.
		for (let i = rec.ops.length - 1; i >= 0; i--) {
			const op = rec.ops[i];
			if (op.id === strokeId) {
				if (op.type !== 'stroke') return false;
				op.points.push(...points);
				this.saveFog(mapId);
				return true;
			}
		}
		return false;
	}

	undo(mapId: string): FogOp[] | null {
		const rec = this.activeRecord(mapId);
		if (!rec || rec.ops.length === 0) return null;
		rec.ops.pop();
		this.saveFog(mapId);
		return rec.ops;
	}

	setPlayerView(mapId: string, view: View): boolean {
		const rec = this.activeRecord(mapId);
		if (!rec) return false;
		rec.playerView = view;
		this.saveFog(mapId);
		return true;
	}

	private saveFog(id: string) {
		clearTimeout(this.saveTimers.get(id));
		this.saveTimers.set(
			id,
			setTimeout(() => {
				this.saveTimers.delete(id);
				const rec = this.maps.get(id);
				if (!rec) return;
				writeJsonAtomic(path.join(this.mapDir(id), 'fog.json'), {
					ops: rec.ops,
					playerView: rec.playerView
				}).catch((err) => console.error('[fog] Saving fog failed:', err));
			}, SAVE_DELAY_MS)
		);
	}

	/** State writes are chained so an older write can never land after a newer one. */
	private stateWrite: Promise<void> = Promise.resolve();
	private saveState() {
		const state: PersistedState = { activeMapId: this.activeMapId, blackout: this.blackout };
		this.stateWrite = this.stateWrite
			.then(() => writeJsonAtomic(path.join(this.dir, 'state.json'), state))
			.catch((err) => console.error('[fog] Saving state failed:', err));
	}

	/** Writes pending changes right away, e.g. before the process exits. */
	async flush() {
		const pending = [...this.saveTimers.keys()];
		for (const t of this.saveTimers.values()) clearTimeout(t);
		this.saveTimers.clear();
		await this.stateWrite;
		await Promise.all(
			pending.map((id) => {
				const rec = this.maps.get(id);
				return rec
					? writeJsonAtomic(path.join(this.mapDir(id), 'fog.json'), {
							ops: rec.ops,
							playerView: rec.playerView
						})
					: undefined;
			})
		);
	}
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
	try {
		return JSON.parse(await fs.readFile(file, 'utf8')) as T;
	} catch {
		return fallback;
	}
}

let tmpCounter = 0;
async function writeJsonAtomic(file: string, data: unknown) {
	const tmp = `${file}.${process.pid}.${tmpCounter++}.tmp`;
	await fs.writeFile(tmp, JSON.stringify(data));
	await fs.rename(tmp, file);
}
