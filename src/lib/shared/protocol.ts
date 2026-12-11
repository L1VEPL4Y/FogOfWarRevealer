// Types shared between the browser and the Node server.
// Everything here must stay free of browser- or Node-only imports.

/** A point in map-image pixel coordinates. */
export type Point = [x: number, y: number];

export type FogMode = 'reveal' | 'hide';

/** A brush stroke. `size` is the brush diameter in map-image pixels. */
export interface StrokeOp {
	type: 'stroke';
	id: string;
	mode: FogMode;
	size: number;
	points: Point[];
}

/** Reveals or hides the whole map. */
export interface FillOp {
	type: 'fill';
	id: string;
	mode: FogMode;
}

/**
 * Replaces the whole fog with an imported mask image (a PNG data URL).
 * Opaque pixels are fog, transparent pixels are revealed.
 */
export interface ImageOp {
	type: 'image';
	id: string;
	src: string;
}

/**
 * A filled shape. Rectangles and ellipses are given by two opposite corners of their
 * bounding box; polygons (lasso and click-by-click) by their outline.
 */
export interface ShapeOp {
	type: 'shape';
	id: string;
	mode: FogMode;
	shape: 'rect' | 'ellipse' | 'polygon';
	points: Point[];
}

/** Replaces the whole fog with a saved mask, which is itself a list of operations. */
export interface RestoreOp {
	type: 'restore';
	id: string;
	name: string;
	ops: FogOp[];
}

export type FogOp = StrokeOp | FillOp | ImageOp | ShapeOp | RestoreOp;

/** Ops that redraw the whole fog, so everything before them no longer matters for the picture. */
export const replacesWholeFog = (op: FogOp) =>
	op.type === 'fill' || op.type === 'image' || op.type === 'restore';

/** Index of the last op that replaces the whole fog, or 0. Replaying from there gives the same result. */
export function replayStart(ops: readonly FogOp[]): number {
	for (let i = ops.length - 1; i >= 0; i--) if (replacesWholeFog(ops[i])) return i;
	return 0;
}

/** Grid overlay settings, in map-image pixels. */
export interface Grid {
	visible: boolean;
	/** Width of one square. */
	size: number;
	/** Where the lines start, so the grid can be lined up with one printed on the map. */
	offsetX: number;
	offsetY: number;
}

export const DEFAULT_GRID: Grid = { visible: false, size: 100, offsetX: 0, offsetY: 0 };

export interface SavedMaskMeta {
	id: string;
	name: string;
	createdAt: number;
}

export interface MapMeta {
	id: string;
	name: string;
	width: number;
	height: number;
	mime: string;
	createdAt: number;
}

/**
 * A camera: the map-image point shown at the centre of the screen,
 * and how many CSS pixels one map-image pixel takes up.
 */
export interface View {
	x: number;
	y: number;
	scale: number;
}

export interface ScreenSize {
	width: number;
	height: number;
}

export type Role = 'dm' | 'player';

export interface Snapshot {
	maps: MapMeta[];
	activeMapId: string | null;
	ops: FogOp[];
	playerView: View | null;
	grid: Grid;
	masks: SavedMaskMeta[];
	playerScreen: ScreenSize | null;
	playersConnected: number;
	blackout: boolean;
}

export type ClientMessage =
	| { t: 'hello'; role: Role }
	| { t: 'op'; mapId: string; op: FogOp }
	| { t: 'points'; mapId: string; id: string; points: Point[] }
	| { t: 'undo'; mapId: string }
	| { t: 'select-map'; id: string | null }
	| { t: 'delete-map'; id: string }
	| { t: 'player-view'; mapId: string; view: View }
	| { t: 'player-screen'; size: ScreenSize }
	| { t: 'blackout'; value: boolean }
	| { t: 'grid'; mapId: string; grid: Grid }
	| { t: 'save-mask'; mapId: string; name: string }
	| { t: 'load-mask'; mapId: string; maskId: string }
	| { t: 'delete-mask'; mapId: string; maskId: string };

export type ServerMessage =
	| { t: 'snapshot'; state: Snapshot }
	| { t: 'op'; op: FogOp }
	| { t: 'points'; id: string; points: Point[] }
	| { t: 'ops'; ops: FogOp[] }
	| { t: 'maps'; maps: MapMeta[] }
	| { t: 'player-view'; view: View }
	| { t: 'players'; playerScreen: ScreenSize | null; playersConnected: number }
	| { t: 'blackout'; value: boolean }
	| { t: 'grid'; grid: Grid }
	| { t: 'masks'; masks: SavedMaskMeta[] };

export const WS_PATH = '/ws';
