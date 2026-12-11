// WebSocket hub: applies client messages to the store and relays them to the other clients.
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import {
	WS_PATH,
	type ClientMessage,
	type Role,
	type ScreenSize,
	type ServerMessage
} from '../src/lib/shared/protocol';
import type { Store } from './store';
import { parseClientMessage } from './validate';

interface Client {
	socket: WebSocket;
	role: Role | null;
}

export class Hub {
	private wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 });
	private clients = new Set<Client>();
	/** Size of the most recently connected player window, in CSS pixels. Kept after it disconnects. */
	private playerScreen: ScreenSize | null = null;

	constructor(private store: Store) {
		this.wss.on('connection', (socket) => this.onConnection(socket));
	}

	attach(server: Server) {
		server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
			// Leave other upgrade requests (like Vite's HMR socket) alone.
			if (new URL(req.url ?? '/', 'http://localhost').pathname !== WS_PATH) return;
			this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req));
		});
	}

	private get playersConnected() {
		let n = 0;
		for (const c of this.clients) if (c.role === 'player') n++;
		return n;
	}

	private onConnection(socket: WebSocket) {
		const client: Client = { socket, role: null };
		this.clients.add(client);
		socket.on('message', (data) => {
			const msg = parseClientMessage(data.toString());
			if (!msg) {
				console.warn('[fog] Ignoring malformed message');
				return;
			}
			try {
				this.handle(client, msg);
			} catch (err) {
				console.error('[fog] Error handling message', msg.t, err);
			}
		});
		socket.on('close', () => {
			this.clients.delete(client);
			if (client.role === 'player') this.broadcastPlayers();
		});
	}

	private handle(client: Client, msg: ClientMessage) {
		const store = this.store;
		switch (msg.t) {
			case 'hello':
				client.role = msg.role;
				this.send(client, { t: 'snapshot', state: this.snapshot() });
				if (msg.role === 'player') this.broadcastPlayers();
				break;
			case 'op':
				if (store.pushOp(msg.mapId, msg.op)) this.broadcast({ t: 'op', op: msg.op }, client);
				break;
			case 'points':
				if (store.extendStroke(msg.mapId, msg.id, msg.points))
					this.broadcast({ t: 'points', id: msg.id, points: msg.points }, client);
				break;
			case 'undo': {
				const ops = store.undo(msg.mapId);
				if (ops) this.broadcast({ t: 'ops', ops });
				break;
			}
			case 'select-map':
				if (store.setActive(msg.id)) this.broadcastSnapshot();
				break;
			case 'delete-map':
				void store.deleteMap(msg.id).then(() => this.broadcastSnapshot());
				break;
			case 'player-view':
				if (store.setPlayerView(msg.mapId, msg.view))
					this.broadcast({ t: 'player-view', view: msg.view }, client);
				break;
			case 'player-screen':
				this.playerScreen = msg.size;
				this.broadcastPlayers();
				break;
			case 'blackout':
				store.setBlackout(msg.value);
				this.broadcast({ t: 'blackout', value: msg.value });
				break;
			case 'grid':
				if (store.setGrid(msg.mapId, msg.grid))
					this.broadcast({ t: 'grid', grid: msg.grid }, client);
				break;
			case 'save-mask':
			case 'delete-mask': {
				const masks =
					msg.t === 'save-mask'
						? store.saveMask(msg.mapId, msg.name)
						: store.deleteMask(msg.mapId, msg.maskId);
				if (masks) this.broadcast({ t: 'masks', masks });
				break;
			}
			case 'load-mask': {
				// Created here, so it goes to everyone, the sender included.
				const op = store.loadMask(msg.mapId, msg.maskId);
				if (op) this.broadcast({ t: 'op', op });
				break;
			}
		}
	}

	private snapshot() {
		return this.store.snapshot({
			playerScreen: this.playerScreen,
			playersConnected: this.playersConnected
		});
	}

	broadcastSnapshot() {
		this.broadcast({ t: 'snapshot', state: this.snapshot() });
	}

	private broadcastPlayers() {
		this.broadcast({
			t: 'players',
			playerScreen: this.playerScreen,
			playersConnected: this.playersConnected
		});
	}

	private send(client: Client, msg: ServerMessage) {
		if (client.socket.readyState === WebSocket.OPEN) client.socket.send(JSON.stringify(msg));
	}

	/** Sends to every client that said hello, except `exclude` (the sender, who already applied the change). */
	private broadcast(msg: ServerMessage, exclude?: Client) {
		const data = JSON.stringify(msg);
		for (const c of this.clients) {
			if (c === exclude || !c.role || c.socket.readyState !== WebSocket.OPEN) continue;
			c.socket.send(data);
		}
	}

	close() {
		for (const c of this.clients) c.socket.close();
		this.wss.close();
	}
}
