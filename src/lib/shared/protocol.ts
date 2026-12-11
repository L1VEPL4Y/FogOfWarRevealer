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

export type FogOp = StrokeOp | FillOp | ImageOp;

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
	| { t: 'blackout'; value: boolean };

export type ServerMessage =
	| { t: 'snapshot'; state: Snapshot }
	| { t: 'op'; op: FogOp }
	| { t: 'points'; id: string; points: Point[] }
	| { t: 'ops'; ops: FogOp[] }
	| { t: 'maps'; maps: MapMeta[] }
	| { t: 'player-view'; view: View }
	| { t: 'players'; playerScreen: ScreenSize | null; playersConnected: number }
	| { t: 'blackout'; value: boolean };

export const WS_PATH = '/ws';
