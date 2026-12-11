import { describe, expect, it } from 'vitest';
import { parseClientMessage } from './validate';

const parse = (v: unknown) => parseClientMessage(JSON.stringify(v));

describe('parseClientMessage', () => {
	it('accepts well-formed messages', () => {
		expect(parse({ t: 'hello', role: 'dm' })).not.toBeNull();
		expect(
			parse({
				t: 'op',
				mapId: 'm1',
				op: { type: 'stroke', id: 's1', mode: 'reveal', size: 40, points: [[1, 2]] }
			})
		).not.toBeNull();
		expect(
			parse({ t: 'player-view', mapId: 'm1', view: { x: 1, y: 2, scale: 0.5 } })
		).not.toBeNull();
		expect(parse({ t: 'select-map', id: null })).not.toBeNull();
	});

	it('accepts shapes, grid and mask messages', () => {
		const shape = (shape: string, points: number[][]) =>
			parse({ t: 'op', mapId: 'm', op: { type: 'shape', id: 's', mode: 'hide', shape, points } });
		expect(
			shape('rect', [
				[0, 0],
				[10, 10]
			])
		).not.toBeNull();
		expect(
			shape('ellipse', [
				[0, 0],
				[10, 5]
			])
		).not.toBeNull();
		expect(
			shape('polygon', [
				[0, 0],
				[10, 0],
				[5, 5]
			])
		).not.toBeNull();
		expect(
			parse({ t: 'grid', mapId: 'm', grid: { visible: true, size: 70, offsetX: 3, offsetY: 0 } })
		).not.toBeNull();
		expect(parse({ t: 'save-mask', mapId: 'm', name: 'Room 1' })).not.toBeNull();
		expect(parse({ t: 'load-mask', mapId: 'm', maskId: 'k' })).not.toBeNull();
	});

	it('rejects broken shapes, grids and masks', () => {
		const shape = (shape: string, points: number[][]) =>
			parse({ t: 'op', mapId: 'm', op: { type: 'shape', id: 's', mode: 'hide', shape, points } });
		expect(shape('rect', [[0, 0]])).toBeNull();
		expect(
			shape('polygon', [
				[0, 0],
				[1, 1]
			])
		).toBeNull();
		expect(
			shape('star', [
				[0, 0],
				[1, 1]
			])
		).toBeNull();
		// Saved masks are only loaded through the server, never sent as ops.
		expect(
			parse({ t: 'op', mapId: 'm', op: { type: 'restore', id: 'r', name: 'x', ops: [] } })
		).toBeNull();
		expect(
			parse({ t: 'grid', mapId: 'm', grid: { visible: true, size: 0, offsetX: 0, offsetY: 0 } })
		).toBeNull();
		expect(parse({ t: 'save-mask', mapId: 'm', name: '   ' })).toBeNull();
	});

	it('rejects malformed messages', () => {
		expect(parseClientMessage('not json')).toBeNull();
		expect(parse({ t: 'hello', role: 'admin' })).toBeNull();
		expect(
			parse({
				t: 'op',
				mapId: 'm1',
				op: { type: 'stroke', id: 's1', mode: 'reveal', size: 40, points: [[1]] }
			})
		).toBeNull();
		expect(
			parse({ t: 'op', mapId: 'm1', op: { type: 'image', id: 'i1', src: 'javascript:alert(1)' } })
		).toBeNull();
		expect(parse({ t: 'player-view', mapId: 'm1', view: { x: 1, y: 2, scale: 0 } })).toBeNull();
		expect(parse({ t: 'nope' })).toBeNull();
	});
});
