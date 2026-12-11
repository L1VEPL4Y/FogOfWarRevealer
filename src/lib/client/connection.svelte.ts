// The browser side of the WebSocket: keeps a reactive copy of the shared state
// and reconnects on its own when the server restarts.
import {
	DEFAULT_GRID,
	WS_PATH,
	type ClientMessage,
	type FogOp,
	type Grid,
	type MapMeta,
	type SavedMaskMeta,
	type Point,
	type Role,
	type ScreenSize,
	type ServerMessage,
	type StrokeOp,
	type View
} from '$lib/shared/protocol';

export type FogEvent =
	| { type: 'reset' }
	| { type: 'op'; op: FogOp }
	| { type: 'points'; stroke: StrokeOp; points: Point[]; previous: Point | undefined };

const RECONNECT_DELAY_MS = 1000;

export class Connection {
	connected = $state(false);
	maps = $state<MapMeta[]>([]);
	activeMapId = $state<string | null>(null);
	playerView = $state<View | null>(null);
	playerScreen = $state<ScreenSize | null>(null);
	playersConnected = $state(0);
	blackout = $state(false);
	grid = $state<Grid>({ ...DEFAULT_GRID });
	/** Masks saved on the server for the active map. */
	masks = $state<SavedMaskMeta[]>([]);
	/** Number of fog ops, so the UI can enable "undo". The ops themselves are not reactive (they can be large). */
	opCount = $state(0);

	activeMap = $derived(this.maps.find((m) => m.id === this.activeMapId) ?? null);

	/** Fog operations of the active map, in order. */
	ops: FogOp[] = [];

	private socket: WebSocket | null = null;
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- listeners are not UI state
	private fogListeners = new Set<(e: FogEvent) => void>();
	private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
	private closed = false;
	private pendingView: View | null = null;
	private viewFrame = 0;

	constructor(
		private role: Role,
		private onOpen?: () => void
	) {
		this.connect();
	}

	private connect() {
		const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
		const socket = new WebSocket(`${protocol}//${location.host}${WS_PATH}`);
		this.socket = socket;
		socket.onopen = () => {
			this.connected = true;
			this.send({ t: 'hello', role: this.role });
			this.onOpen?.();
		};
		socket.onmessage = (e) => this.receive(JSON.parse(e.data) as ServerMessage);
		socket.onclose = () => {
			this.connected = false;
			this.socket = null;
			if (!this.closed) this.reconnectTimer = setTimeout(() => this.connect(), RECONNECT_DELAY_MS);
		};
	}

	close() {
		this.closed = true;
		clearTimeout(this.reconnectTimer);
		cancelAnimationFrame(this.viewFrame);
		this.socket?.close();
	}

	/** Subscribes to fog changes. Returns the unsubscribe function. */
	onFog(listener: (e: FogEvent) => void) {
		this.fogListeners.add(listener);
		return () => this.fogListeners.delete(listener);
	}

	private emit(e: FogEvent) {
		for (const l of this.fogListeners) l(e);
	}

	private send(msg: ClientMessage) {
		if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(msg));
	}

	private setOps(ops: FogOp[]) {
		this.ops = ops;
		this.opCount = ops.length;
		this.emit({ type: 'reset' });
	}

	private receive(msg: ServerMessage) {
		switch (msg.t) {
			case 'snapshot': {
				const s = msg.state;
				this.maps = s.maps;
				this.activeMapId = s.activeMapId;
				this.playerView = s.playerView;
				this.playerScreen = s.playerScreen;
				this.playersConnected = s.playersConnected;
				this.blackout = s.blackout;
				this.grid = s.grid;
				this.masks = s.masks;
				this.setOps(s.ops);
				break;
			}
			case 'op':
				this.pushOp(msg.op);
				break;
			case 'points':
				this.extendStroke(msg.id, msg.points);
				break;
			case 'ops':
				this.setOps(msg.ops);
				break;
			case 'maps':
				this.maps = msg.maps;
				break;
			case 'player-view':
				this.playerView = msg.view;
				break;
			case 'players':
				this.playerScreen = msg.playerScreen;
				this.playersConnected = msg.playersConnected;
				break;
			case 'blackout':
				this.blackout = msg.value;
				break;
			case 'grid':
				this.grid = msg.grid;
				break;
			case 'masks':
				this.masks = msg.masks;
				break;
		}
	}

	private pushOp(op: FogOp) {
		this.ops.push(op);
		this.opCount = this.ops.length;
		this.emit({ type: 'op', op });
	}

	private extendStroke(id: string, points: Point[]) {
		const stroke = this.ops.findLast((op) => op.id === id);
		if (stroke?.type !== 'stroke') return;
		const previous = stroke.points.at(-1);
		stroke.points.push(...points);
		this.emit({ type: 'points', stroke, points, previous });
	}

	// ---- Actions (applied locally right away, then sent to the server) ----

	addOp(op: FogOp) {
		if (!this.activeMapId) return;
		this.pushOp(op);
		this.send({ t: 'op', mapId: this.activeMapId, op });
	}

	addPoints(strokeId: string, points: Point[]) {
		if (!this.activeMapId || points.length === 0) return;
		this.extendStroke(strokeId, points);
		this.send({ t: 'points', mapId: this.activeMapId, id: strokeId, points });
	}

	undo() {
		if (!this.activeMapId || this.ops.length === 0) return;
		this.setOps(this.ops.slice(0, -1));
		this.send({ t: 'undo', mapId: this.activeMapId });
	}

	selectMap(id: string | null) {
		this.send({ t: 'select-map', id });
	}

	deleteMap(id: string) {
		this.send({ t: 'delete-map', id });
	}

	setBlackout(value: boolean) {
		this.blackout = value;
		this.send({ t: 'blackout', value });
	}

	setGrid(grid: Grid) {
		this.grid = grid;
		if (this.activeMapId) this.send({ t: 'grid', mapId: this.activeMapId, grid });
	}

	saveMask(name: string) {
		if (this.activeMapId) this.send({ t: 'save-mask', mapId: this.activeMapId, name });
	}

	/** The server answers with the op that applies the mask. */
	loadMask(maskId: string) {
		if (this.activeMapId) this.send({ t: 'load-mask', mapId: this.activeMapId, maskId });
	}

	deleteMask(maskId: string) {
		if (this.activeMapId) this.send({ t: 'delete-mask', mapId: this.activeMapId, maskId });
	}

	reportPlayerScreen(size: ScreenSize) {
		this.send({ t: 'player-screen', size });
	}

	/** Updates the player screen's camera. Sending is limited to once per frame. */
	setPlayerView(view: View) {
		this.playerView = view;
		this.pendingView = view;
		if (this.viewFrame) return;
		this.viewFrame = requestAnimationFrame(() => {
			this.viewFrame = 0;
			if (this.pendingView && this.activeMapId)
				this.send({ t: 'player-view', mapId: this.activeMapId, view: this.pendingView });
			this.pendingView = null;
		});
	}
}

/** Uploads a map image; the server makes it the active map. */
export async function uploadMap(file: File): Promise<MapMeta> {
	const url = URL.createObjectURL(file);
	let width: number, height: number;
	try {
		const img = new Image();
		img.src = url;
		await img.decode();
		width = img.naturalWidth;
		height = img.naturalHeight;
	} catch {
		throw new Error(`"${file.name}" could not be read as an image.`);
	} finally {
		URL.revokeObjectURL(url);
	}
	const name = file.name.replace(/\.[^.]+$/, '');
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a one-off, not UI state
	const params = new URLSearchParams({ name, width: String(width), height: String(height) });
	const res = await fetch(`/api/maps?${params}`, {
		method: 'POST',
		headers: { 'Content-Type': file.type || 'image/png' },
		body: file
	});
	if (!res.ok) throw new Error(`Upload failed (${res.status})`);
	return res.json();
}

export const mapImageUrl = (id: string) => `/api/maps/${id}/image`;

/** Unique enough for fog op ids. (crypto.randomUUID only exists on https or localhost.) */
export const newId = () =>
	globalThis.crypto?.randomUUID?.() ??
	`${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
