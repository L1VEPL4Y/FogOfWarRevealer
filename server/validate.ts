// Checks incoming WebSocket messages. The app runs on a trusted LAN, but a malformed
// message should never corrupt the stored state or crash the server.
import type { ClientMessage, FogOp, Point, ScreenSize, View } from '../src/lib/shared/protocol';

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
		default:
			return false;
	}
}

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
		default:
			return null;
	}
}
