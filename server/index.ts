// Wires the store, the WebSocket hub and the HTTP API together.
// Used by the Vite plugin in development and by server/prod.ts in production.
import type { Server } from 'node:http';
import path from 'node:path';
import { createApi, type Middleware } from './api';
import { Hub } from './hub';
import { Store } from './store';

export interface FogServer {
	middleware: Middleware;
	attach(server: Server): void;
	close(): Promise<void>;
}

export async function createFogServer(
	dataDir = process.env.FOG_DATA_DIR ?? path.resolve('data')
): Promise<FogServer> {
	const store = new Store(dataDir);
	await store.init();
	const hub = new Hub(store);
	console.log(`[fog] Data folder: ${dataDir}`);
	return {
		middleware: createApi(store, hub),
		attach: (server) => hub.attach(server),
		async close() {
			hub.close();
			await store.flush();
		}
	};
}
