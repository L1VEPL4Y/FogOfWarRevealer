import { describe, expect, it } from 'vitest';
import { gridLines } from './grid';

describe('gridLines', () => {
	it('starts at the offset and steps by the square size', () => {
		expect(gridLines(100, 0, 0, 350)).toEqual([0, 100, 200, 300]);
		expect(gridLines(100, 30, 0, 350)).toEqual([30, 130, 230, 330]);
	});

	it('only returns lines inside the requested range', () => {
		expect(gridLines(50, 10, 120, 260)).toEqual([160, 210, 260]);
	});
});
