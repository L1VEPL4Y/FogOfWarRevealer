// Holds the authoritative state and persists it to disk.
//
// Layout of the data directory:
//   state.json             { activeMapId, blackout }
//   maps/<id>/meta.json    MapMeta
//   maps/<id>/image        the uploaded map image
//   maps/<id>/fog.json     { ops, playerView, grid }
//   maps/<id>/masks.json   SavedMask[]  (fog states saved by name)
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
	DEFAULT_GRID,
	replayStart,
	type FogOp,
	type Grid,
	type MapMeta,
	type Point,
	type RestoreOp,
	type SavedMaskMeta,
	type Snapshot,
	type View
} from '../src/lib/shared/protocol';

interface SavedMask extends SavedMaskMeta {
	ops: FogOp[];
}

interface MapRecord {
	meta: MapMeta;
	ops: FogOp[];
	playerView: View | null;
	grid: Grid;
	masks: SavedMask[];
}

interface FogFile {
	ops: FogOp[];
	playerView: View | null;
	grid?: Grid;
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
				const fog = await readJson<FogFile>(path.join(dir, 'fog.json'), {
					ops: [],
					playerView: null
				});
				const masks = await readJson<SavedMask[]>(path.join(dir, 'masks.json'), []);
				this.maps.set(meta.id, {
					meta,
					ops: fog.ops,
					playerView: fog.playerView,
					grid: { ...DEFAULT_GRID, ...fog.grid },
					masks
				});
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
			grid: active?.grid ?? DEFAULT_GRID,
			masks: active ? listMasks(active) : [],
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
			// (grid and masks start out at their defaults)
		} catch (err) {
			await fs.rm(dir, { recursive: true, force: true });
			throw err;
		}
		this.maps.set(meta.id, {
			meta,
			ops: [],
			playerView: null,
			grid: { ...DEFAULT_GRID },
			masks: []
		});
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
		await this.maskWrites.get(id);
		this.maskWrites.delete(id);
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

	setGrid(mapId: string, grid: Grid): boolean {
		const rec = this.activeRecord(mapId);
		if (!rec) return false;
		rec.grid = { ...grid };
		this.saveFog(mapId);
		return true;
	}

	/** Saves the current fog under a name; a mask with the same name is overwritten. */
	saveMask(mapId: string, name: string): SavedMaskMeta[] | null {
		const rec = this.activeRecord(mapId);
		if (!rec) return null;
		name = name.trim();
		const ops = structuredClone(flattenForSave(rec.ops));
		const existing = rec.masks.find((m) => m.name.toLowerCase() === name.toLowerCase());
		if (existing) Object.assign(existing, { name, ops, createdAt: Date.now() });
		else rec.masks.push({ id: randomUUID(), name, createdAt: Date.now(), ops });
		this.saveMasks(mapId);
		return listMasks(rec);
	}

	/** Turns a saved mask into an op that replaces the fog. Being an op, loading can be undone. */
	loadMask(mapId: string, maskId: string): RestoreOp | null {
		const rec = this.activeRecord(mapId);
		const mask = rec?.masks.find((m) => m.id === maskId);
		if (!rec || !mask) return null;
		const op: RestoreOp = {
			type: 'restore',
			id: randomUUID(),
			name: mask.name,
			ops: structuredClone(mask.ops)
		};
		rec.ops.push(op);
		this.saveFog(mapId);
		return op;
	}

	deleteMask(mapId: string, maskId: string): SavedMaskMeta[] | null {
		const rec = this.activeRecord(mapId);
		if (!rec) return null;
		rec.masks = rec.masks.filter((m) => m.id !== maskId);
		this.saveMasks(mapId);
		return listMasks(rec);
	}

	private maskWrites = new Map<string, Promise<void>>();
	private saveMasks(id: string) {
		const rec = this.maps.get(id);
		if (!rec) return;
		const masks = structuredClone(rec.masks);
		const write = (this.maskWrites.get(id) ?? Promise.resolve())
			.then(() => writeJsonAtomic(path.join(this.mapDir(id), 'masks.json'), masks))
			.catch((err) => console.error('[fog] Saving masks failed:', err));
		this.maskWrites.set(id, write);
	}

	private saveFog(id: string) {
		clearTimeout(this.saveTimers.get(id));
		this.saveTimers.set(
			id,
			setTimeout(() => {
				this.saveTimers.delete(id);
				const rec = this.maps.get(id);
				if (!rec) return;
				writeJsonAtomic(path.join(this.mapDir(id), 'fog.json'), fogFile(rec)).catch((err) =>
					console.error('[fog] Saving fog failed:', err)
				);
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
		await Promise.all(this.maskWrites.values());
		await Promise.all(
			pending.map((id) => {
				const rec = this.maps.get(id);
				return rec
					? writeJsonAtomic(path.join(this.mapDir(id), 'fog.json'), fogFile(rec))
					: undefined;
			})
		);
	}
}

const fogFile = (rec: MapRecord): FogFile => ({
	ops: rec.ops,
	playerView: rec.playerView,
	grid: rec.grid
});

const listMasks = (rec: MapRecord): SavedMaskMeta[] =>
	rec.masks
		.map(({ id, name, createdAt }) => ({ id, name, createdAt }))
		.sort((a, b) => a.name.localeCompare(b.name));

/**
 * The ops needed to redraw the current fog: everything from the last whole-fog op on.
 * A loaded mask at the start is unpacked, so saving and loading repeatedly does not nest.
 */
export function flattenForSave(ops: readonly FogOp[]): FogOp[] {
	const result: FogOp[] = [];
	for (const op of ops.slice(replayStart(ops))) {
		if (op.type === 'restore') result.push(...flattenForSave(op.ops));
		else result.push(op);
	}
	return result;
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
