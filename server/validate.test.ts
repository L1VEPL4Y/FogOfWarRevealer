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
