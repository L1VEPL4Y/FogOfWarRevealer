// Pure camera math. A View says which map-image point is at the centre of the screen
// and how many CSS pixels one image pixel takes up.
import type { Point, ScreenSize, View } from '$lib/shared/protocol';

export const MIN_SCALE = 0.01;
export const MAX_SCALE = 20;

export const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** The view that shows the whole image centred on the screen. */
export function fitView(image: ScreenSize, screen: ScreenSize, margin = 0): View {
	const scale = Math.min(
		(screen.width - margin * 2) / image.width,
		(screen.height - margin * 2) / image.height
	);
	return { x: image.width / 2, y: image.height / 2, scale: clampScale(scale) };
}

export function screenToImage(view: View, screen: ScreenSize, sx: number, sy: number): Point {
	return [
		view.x + (sx - screen.width / 2) / view.scale,
		view.y + (sy - screen.height / 2) / view.scale
	];
}

export function imageToScreen(view: View, screen: ScreenSize, ix: number, iy: number): Point {
	return [
		(ix - view.x) * view.scale + screen.width / 2,
		(iy - view.y) * view.scale + screen.height / 2
	];
}

/** Moves the view so the content follows a drag of (dx, dy) screen pixels. */
export function panBy(view: View, dx: number, dy: number): View {
	return { x: view.x - dx / view.scale, y: view.y - dy / view.scale, scale: view.scale };
}

/** Zooms by `factor`, keeping the image point under screen position (sx, sy) in place. */
export function zoomAt(
	view: View,
	screen: ScreenSize,
	sx: number,
	sy: number,
	factor: number
): View {
	const scale = clampScale(view.scale * factor);
	const [ix, iy] = screenToImage(view, screen, sx, sy);
	return {
		x: ix - (sx - screen.width / 2) / scale,
		y: iy - (sy - screen.height / 2) / scale,
		scale
	};
}

/** The rectangle of the image that a screen of the given size shows, in image pixels. */
export function visibleRect(view: View, screen: ScreenSize) {
	const width = screen.width / view.scale;
	const height = screen.height / view.scale;
	return { x: view.x - width / 2, y: view.y - height / 2, width, height };
}

/** Converts a mouse wheel event to a zoom factor, for both mice and touchpads. */
export function wheelZoomFactor(e: WheelEvent): number {
	const pixels = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
	return Math.exp(-pixels * 0.0015);
}

/** Zooms by `factor`, keeping the given image point at the same place on screen. */
export function zoomAroundImagePoint(view: View, ix: number, iy: number, factor: number): View {
	const scale = clampScale(view.scale * factor);
	const ratio = view.scale / scale;
	return { x: ix - (ix - view.x) * ratio, y: iy - (iy - view.y) * ratio, scale };
}
