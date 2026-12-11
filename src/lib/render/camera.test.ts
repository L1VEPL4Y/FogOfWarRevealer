import { describe, expect, it } from 'vitest';
import {
	fitView,
	imageToScreen,
	panBy,
	screenToImage,
	visibleRect,
	zoomAroundImagePoint,
	zoomAt
} from './camera';

const screen = { width: 800, height: 600 };

describe('camera', () => {
	it('fits the image centred on the screen', () => {
		const v = fitView({ width: 4000, height: 2000 }, screen);
		expect(v).toEqual({ x: 2000, y: 1000, scale: 0.2 });
		expect(visibleRect(v, screen)).toEqual({ x: 0, y: -500, width: 4000, height: 3000 });
	});

	it('converts between screen and image coordinates', () => {
		const v = { x: 100, y: 50, scale: 2 };
		expect(screenToImage(v, screen, 400, 300)).toEqual([100, 50]);
		const [sx, sy] = imageToScreen(v, screen, 130, 70);
		expect(screenToImage(v, screen, sx, sy)).toEqual([130, 70]);
	});

	it('pans so the content follows the pointer', () => {
		const v = { x: 100, y: 100, scale: 2 };
		const before = imageToScreen(v, screen, 120, 120);
		const after = imageToScreen(panBy(v, 30, -10), screen, 120, 120);
		expect(after).toEqual([before[0] + 30, before[1] - 10]);
	});

	it('keeps the point under the cursor fixed when zooming', () => {
		const v = { x: 500, y: 500, scale: 1 };
		const under = screenToImage(v, screen, 100, 50);
		const zoomed = zoomAt(v, screen, 100, 50, 2);
		expect(zoomed.scale).toBe(2);
		const now = screenToImage(zoomed, screen, 100, 50);
		expect(now[0]).toBeCloseTo(under[0]);
		expect(now[1]).toBeCloseTo(under[1]);
	});

	it('keeps an image point fixed when zooming around it', () => {
		const v = { x: 500, y: 500, scale: 1 };
		const before = imageToScreen(v, screen, 300, 700);
		const after = imageToScreen(zoomAroundImagePoint(v, 300, 700, 3), screen, 300, 700);
		expect(after[0]).toBeCloseTo(before[0]);
		expect(after[1]).toBeCloseTo(before[1]);
	});
});
