import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Store } from './store';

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
