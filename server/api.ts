// Plain Node HTTP handlers for the map files. Used as middleware by both the Vite dev
// server and the production server, so they share one Store with the WebSocket hub.
import { createReadStream } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Transform } from 'node:stream';
import type { Hub } from './hub';
import type { Store } from './store';

export type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
const MAX_DIMENSION = 50_000;

export function createApi(store: Store, hub: Hub): Middleware {
	return (req, res, next) => {
		const url = new URL(req.url ?? '/', 'http://localhost');
		if (!url.pathname.startsWith('/api/')) return next();

		if (url.pathname === '/api/maps' && req.method === 'POST') {
			uploadMap(store, hub, req, res, url).catch((err) => {
				console.error('[fog] Upload failed:', err);
				if (!res.headersSent) sendJson(res, 500, { error: 'Upload failed' });
			});
			return;
		}

		const image = /^\/api\/maps\/([\w-]+)\/image$/.exec(url.pathname);
		if (image && (req.method === 'GET' || req.method === 'HEAD')) {
			const meta = store.getMap(image[1]);
			if (!meta) return sendJson(res, 404, { error: 'Unknown map' });
			res.writeHead(200, {
				'Content-Type': meta.mime,
				// Map ids are never reused, so the image never changes.
				'Cache-Control': 'public, max-age=31536000, immutable'
			});
			if (req.method === 'HEAD') return void res.end();
			createReadStream(store.imagePath(meta.id))
				.on('error', () => res.destroy())
				.pipe(res);
			return;
		}

		sendJson(res, 404, { error: 'Not found' });
	};
}

/**
 * POST /api/maps?name=…&width=…&height=…  with the raw image as the body.
 * The browser already decoded the image, so it sends its size along.
 */
async function uploadMap(
	store: Store,
	hub: Hub,
	req: IncomingMessage,
	res: ServerResponse,
	url: URL
) {
	const name = (url.searchParams.get('name') ?? 'Map').slice(0, 200);
	const width = Number(url.searchParams.get('width'));
	const height = Number(url.searchParams.get('height'));
	const mime = req.headers['content-type'] ?? '';
	const validSize = (n: number) => Number.isInteger(n) && n > 0 && n <= MAX_DIMENSION;
	if (!mime.startsWith('image/') || !validSize(width) || !validSize(height)) {
		req.resume();
		return sendJson(res, 400, { error: 'Expected an image body with name, width and height' });
	}

	let received = 0;
	const limit = new Transform({
		transform(chunk: Buffer, _enc, cb) {
			received += chunk.length;
			cb(received > MAX_UPLOAD_BYTES ? new Error('Map image too large') : null, chunk);
		}
	});
	const meta = await store.addMap({ name, width, height, mime }, req.pipe(limit));
	store.setActive(meta.id);
	hub.broadcastSnapshot();
	sendJson(res, 201, meta);
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
	res.writeHead(status, { 'Content-Type': 'application/json' });
	res.end(JSON.stringify(body));
}
