/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, type Plugin } from 'vite';
import { createFogServer } from './server';

/** Runs the map API and the WebSocket hub inside the Vite dev and preview servers. */
function fogServer(): Plugin {
	return {
		name: 'fog-server',
		async configureServer(server) {
			if (!server.httpServer) return;
			const fog = await createFogServer();
			server.middlewares.use(fog.middleware);
			fog.attach(server.httpServer as import('node:http').Server);
			server.httpServer.on('close', () => void fog.close());
		},
		async configurePreviewServer(server) {
			const fog = await createFogServer();
			server.middlewares.use(fog.middleware);
			fog.attach(server.httpServer as import('node:http').Server);
		}
	};
}

export default defineConfig({
	plugins: [tailwindcss(), sveltekit(), fogServer()],
	server: {
		// Restarting the dev server whenever fog data is saved would be annoying.
		watch: { ignored: ['**/data/**'] }
	},
	test: {
		include: ['src/**/*.test.ts', 'server/**/*.test.ts']
	}
});
