// Checks incoming WebSocket messages. The app runs on a trusted LAN, but a malformed
// message should never corrupt the stored state or crash the server.
import type {
	ClientMessage,
	FogOp,
	Grid,
	Point,
	ScreenSize,
	View
} from '../src/lib/shared/protocol';

const MAX_POINTS_PER_MESSAGE = 10_000;
const MAX_ID_LENGTH = 100;

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is string =>
	typeof v === 'string' && v.length > 0 && v.length <= MAX_ID_LENGTH;
const isMode = (v: unknown) => v === 'reveal' || v === 'hide';

export function isPoints(v: unknown): v is Point[] {
	return (
		Array.isArray(v) &&
		v.length <= MAX_POINTS_PER_MESSAGE &&
		v.every(
			(p) => Array.isArray(p) && p.length === 2 && isFiniteNumber(p[0]) && isFiniteNumber(p[1])
		)
	);
}

export function isView(v: unknown): v is View {
	return (
		isObject(v) &&
		isFiniteNumber(v.x) &&
		isFiniteNumber(v.y) &&
		isFiniteNumber(v.scale) &&
		v.scale > 0
	);
}

function isScreenSize(v: unknown): v is ScreenSize {
	return (
		isObject(v) &&
		isFiniteNumber(v.width) &&
		isFiniteNumber(v.height) &&
		v.width > 0 &&
		v.height > 0
	);
}

export function isFogOp(v: unknown): v is FogOp {
	if (!isObject(v) || !isId(v.id)) return false;
	switch (v.type) {
		case 'stroke':
			return isMode(v.mode) && isFiniteNumber(v.size) && v.size > 0 && isPoints(v.points);
		case 'fill':
			return isMode(v.mode);
		case 'image':
			return typeof v.src === 'string' && v.src.startsWith('data:image/');
		case 'shape':
			return (
				isMode(v.mode) &&
				isPoints(v.points) &&
				(v.shape === 'polygon'
					? v.points.length >= 3
					: (v.shape === 'rect' || v.shape === 'ellipse') && v.points.length === 2)
			);
		// 'restore' ops are only created by the server, when a saved mask is loaded.
		default:
			return false;
	}
}

function isGrid(v: unknown): v is Grid {
	return (
		isObject(v) &&
		typeof v.visible === 'boolean' &&
		isFiniteNumber(v.size) &&
		v.size >= 2 &&
		v.size <= 10_000 &&
		isFiniteNumber(v.offsetX) &&
		isFiniteNumber(v.offsetY)
	);
}

const isMaskName = (v: unknown): v is string =>
	typeof v === 'string' && v.trim().length > 0 && v.length <= 100;

export function parseClientMessage(raw: string): ClientMessage | null {
	let msg: unknown;
	try {
		msg = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!isObject(msg)) return null;
	switch (msg.t) {
		case 'hello':
			return msg.role === 'dm' || msg.role === 'player' ? (msg as ClientMessage) : null;
		case 'op':
			return isId(msg.mapId) && isFogOp(msg.op) ? (msg as ClientMessage) : null;
		case 'points':
			return isId(msg.mapId) && isId(msg.id) && isPoints(msg.points)
				? (msg as ClientMessage)
				: null;
		case 'undo':
			return isId(msg.mapId) ? (msg as ClientMessage) : null;
		case 'select-map':
			return msg.id === null || isId(msg.id) ? (msg as ClientMessage) : null;
		case 'delete-map':
			return isId(msg.id) ? (msg as ClientMessage) : null;
		case 'player-view':
			return isId(msg.mapId) && isView(msg.view) ? (msg as ClientMessage) : null;
		case 'player-screen':
			return isScreenSize(msg.size) ? (msg as ClientMessage) : null;
		case 'blackout':
			return typeof msg.value === 'boolean' ? (msg as ClientMessage) : null;
		case 'grid':
			return isId(msg.mapId) && isGrid(msg.grid) ? (msg as ClientMessage) : null;
		case 'save-mask':
			return isId(msg.mapId) && isMaskName(msg.name) ? (msg as ClientMessage) : null;
		case 'load-mask':
		case 'delete-mask':
			return isId(msg.mapId) && isId(msg.maskId) ? (msg as ClientMessage) : null;
		default:
			return null;
	}
}
