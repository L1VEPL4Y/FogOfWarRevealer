// The square grid overlay, drawn in map-image coordinates between the map and the fog.
import type { Grid, ScreenSize } from '$lib/shared/protocol';

/** Squares smaller than this many screen pixels are not drawn: they would just grey out the map. */
const MIN_SQUARE_PX = 4;

/** Positions of the grid lines between `from` and `to` (inclusive), for one axis. */
export function gridLines(size: number, offset: number, from: number, to: number): number[] {
	const first = offset + Math.ceil((from - offset) / size) * size;
	const lines: number[] = [];
	for (let v = first; v <= to; v += size) lines.push(v);
	return lines;
}

/**
 * Draws the grid over the part of the map that is visible.
 * `visible` is the visible area in image pixels, `scale` the screen pixels per image pixel.
 */
export function drawGrid(
	ctx: CanvasRenderingContext2D,
	grid: Grid,
	map: ScreenSize,
	visible: { x: number; y: number; width: number; height: number },
	scale: number
) {
	if (!grid.visible || grid.size * scale < MIN_SQUARE_PX) return;
	const x0 = Math.max(0, visible.x);
	const y0 = Math.max(0, visible.y);
	const x1 = Math.min(map.width, visible.x + visible.width);
	const y1 = Math.min(map.height, visible.y + visible.height);
	if (x1 <= x0 || y1 <= y0) return;

	// Clip to the map: the lines are wider than a pixel, and on the map's border they would stick out from under the fog.
	ctx.save();
	ctx.beginPath();
	ctx.rect(0, 0, map.width, map.height);
	ctx.clip();
	ctx.beginPath();
	for (const x of gridLines(grid.size, grid.offsetX, x0, x1)) {
		ctx.moveTo(x, y0);
		ctx.lineTo(x, y1);
	}
	for (const y of gridLines(grid.size, grid.offsetY, y0, y1)) {
		ctx.moveTo(x0, y);
		ctx.lineTo(x1, y);
	}
	// A light and a dark line on top of each other stay visible on both dark and bright maps.
	ctx.lineWidth = 3 / scale;
	ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
	ctx.stroke();
	ctx.lineWidth = 1.25 / scale;
	ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
	ctx.stroke();
	ctx.restore();
}
