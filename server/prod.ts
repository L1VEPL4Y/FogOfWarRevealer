// Production entry point. Bundled to build/server.js by `npm run build`, next to SvelteKit's handler.js.
import http from 'node:http';
import { createFogServer } from './index';

type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void;

const { handler } = (await import(new URL('./handler.js', import.meta.url).href)) as {
	handler: Handler;
};

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);

const fog = await createFogServer();
const server = http.createServer((req, res) => fog.middleware(req, res, () => handler(req, res)));
fog.attach(server);
server.listen(port, host, () => {
	const shown = host === '0.0.0.0' ? 'localhost' : host;
	console.log(`[fog] DM view:     http://${shown}:${port}/`);
	console.log(`[fog] Player view: http://${shown}:${port}/player`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.on(signal, async () => {
		await fog.close();
		server.close();
		process.exit(0);
	});
}
