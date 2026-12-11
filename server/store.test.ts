import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flattenForSave, Store } from './store';

let dir: string;
beforeEach(async () => {
	dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fog-store-'));
});
afterEach(async () => {
	await fs.rm(dir, { recursive: true, force: true });
});

const addMap = (store: Store) =>
	store.addMap(
		{ name: 'Cave', width: 100, height: 50, mime: 'image/png' },
		Readable.from([Buffer.from('fake image')])
	);

describe('Store', () => {
	it('records fog ops and stroke points for the active map only', async () => {
		const store = new Store(dir);
		await store.init();
		const map = await addMap(store);
		expect(store.pushOp(map.id, { type: 'fill', id: 'f', mode: 'reveal' })).toBe(false);

		store.setActive(map.id);
		store.pushOp(map.id, { type: 'stroke', id: 's', mode: 'reveal', size: 10, points: [[1, 1]] });
		store.extendStroke(map.id, 's', [
			[2, 2],
			[3, 3]
		]);
		expect(store.pushOp('other', { type: 'fill', id: 'x', mode: 'hide' })).toBe(false);

		const snap = store.snapshot({ playerScreen: null, playersConnected: 0 });
		expect(snap.ops).toEqual([
			{
				type: 'stroke',
				id: 's',
				mode: 'reveal',
				size: 10,
				points: [
					[1, 1],
					[2, 2],
					[3, 3]
				]
			}
		]);
		expect(store.undo(map.id)).toEqual([]);
	});

	it('persists maps, fog and the active map across restarts', async () => {
		const store = new Store(dir);
		await store.init();
		const map = await addMap(store);
		store.setActive(map.id);
		store.pushOp(map.id, { type: 'fill', id: 'f', mode: 'reveal' });
		store.setPlayerView(map.id, { x: 1, y: 2, scale: 3 });
		await store.flush();

		const reloaded = new Store(dir);
		await reloaded.init();
		const snap = reloaded.snapshot({ playerScreen: null, playersConnected: 0 });
		expect(snap.activeMapId).toBe(map.id);
		expect(snap.maps.map((m) => m.name)).toEqual(['Cave']);
		expect(snap.ops).toEqual([{ type: 'fill', id: 'f', mode: 'reveal' }]);
		expect(snap.playerView).toEqual({ x: 1, y: 2, scale: 3 });
		expect(await fs.readFile(reloaded.imagePath(map.id), 'utf8')).toBe('fake image');
	});

	it('deletes a map and clears it as active', async () => {
		const store = new Store(dir);
		await store.init();
		const map = await addMap(store);
		store.setActive(map.id);
		await store.deleteMap(map.id);
		expect(store.activeMapId).toBeNull();
		expect(store.listMaps()).toEqual([]);
	});
});

describe('saved masks', () => {
	it('saves, loads (as an undoable op) and deletes masks', async () => {
		const store = new Store(dir);
		await store.init();
		const map = await addMap(store);
		store.setActive(map.id);
		store.pushOp(map.id, { type: 'stroke', id: 'a', mode: 'reveal', size: 5, points: [[1, 1]] });
		store.pushOp(map.id, { type: 'fill', id: 'b', mode: 'hide' });
		store.pushOp(map.id, {
			type: 'shape',
			id: 'c',
			mode: 'reveal',
			shape: 'rect',
			points: [
				[0, 0],
				[5, 5]
			]
		});

		const [meta] = store.saveMask(map.id, ' Room 1 ')!;
		expect(meta.name).toBe('Room 1');
		// Saving again under the same name replaces the mask instead of adding one.
		expect(store.saveMask(map.id, 'room 1')).toHaveLength(1);

		store.pushOp(map.id, { type: 'fill', id: 'd', mode: 'reveal' });
		const op = store.loadMask(map.id, meta.id)!;
		expect(op.type).toBe('restore');
		// Only what is needed to redraw the fog was saved: from the last "hide all" on.
		expect(op.ops.map((o) => o.id)).toEqual(['b', 'c']);
		expect(store.snapshot({ playerScreen: null, playersConnected: 0 }).ops.at(-1)).toEqual(op);
		expect(store.undo(map.id)!.at(-1)?.id).toBe('d');

		await store.flush();
		const reloaded = new Store(dir);
		await reloaded.init();
		expect(reloaded.snapshot({ playerScreen: null, playersConnected: 0 }).masks).toHaveLength(1);
		expect(reloaded.deleteMask(map.id, meta.id)).toEqual([]);
	});

	it('does not nest loaded masks when saving again', () => {
		const inner = [{ type: 'fill' as const, id: 'f', mode: 'hide' as const }];
		const flat = flattenForSave([
			{ type: 'stroke', id: 'old', mode: 'reveal', size: 1, points: [[0, 0]] },
			{ type: 'restore', id: 'r', name: 'x', ops: inner },
			{ type: 'stroke', id: 'new', mode: 'reveal', size: 1, points: [[0, 0]] }
		]);
		expect(flat.map((o) => o.id)).toEqual(['f', 'new']);
	});

	it('persists the grid', async () => {
		const store = new Store(dir);
		await store.init();
		const map = await addMap(store);
		store.setActive(map.id);
		store.setGrid(map.id, { visible: true, size: 70, offsetX: 5, offsetY: 10 });
		await store.flush();
		const reloaded = new Store(dir);
		await reloaded.init();
		expect(reloaded.snapshot({ playerScreen: null, playersConnected: 0 }).grid).toEqual({
			visible: true,
			size: 70,
			offsetX: 5,
			offsetY: 10
		});
	});
});
