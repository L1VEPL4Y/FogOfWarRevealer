// The fog of war as a canvas: opaque black where the map is hidden, transparent where revealed.
// It is rebuilt by replaying the list of fog operations, so every screen ends up identical.
import type { FogOp, Point, ScreenSize, StrokeOp } from '$lib/shared/protocol';

/** Longest side of the fog canvas. Larger maps get a scaled-down fog, which also softens its edges. */
const MAX_FOG_SIDE = 4096;

const imageCache = new Map<string, HTMLImageElement>();

export class FogLayer {
	readonly canvas: HTMLCanvasElement;
	private ctx: CanvasRenderingContext2D;
	private destroyed = false;

	/**
	 * @param mapSize size of the map image in pixels; fog ops use these coordinates
	 * @param onAsyncChange called when the fog changed outside of a method call (an imported mask finished loading)
	 */
	constructor(
		readonly mapSize: ScreenSize,
		private onAsyncChange: () => void = () => {},
		maxSide = MAX_FOG_SIDE
	) {
		const ratio = Math.min(1, maxSide / Math.max(mapSize.width, mapSize.height));
		this.canvas = document.createElement('canvas');
		this.canvas.width = Math.max(1, Math.round(mapSize.width * ratio));
		this.canvas.height = Math.max(1, Math.round(mapSize.height * ratio));
		const ctx = this.canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas 2D is not supported');
		this.ctx = ctx;
		this.ctx.scale(this.canvas.width / mapSize.width, this.canvas.height / mapSize.height);
		this.fill('hide');
	}

	/** Redraws the fog from scratch. */
	reset(ops: readonly FogOp[]) {
		// A fill or an imported mask covers everything before it, so start there.
		let start = 0;
		for (let i = ops.length - 1; i >= 0; i--) {
			if (ops[i].type !== 'stroke') {
				start = i;
				break;
			}
		}
		this.fill('hide');
		for (let i = start; i < ops.length; i++) this.apply(ops[i], ops);
	}

	/** Draws one new operation on top of the current fog. `allOps` is needed to redraw once a mask image loads. */
	apply(op: FogOp, allOps: readonly FogOp[]) {
		switch (op.type) {
			case 'fill':
				this.fill(op.mode);
				break;
			case 'stroke':
				this.drawSegment(op, op.points);
				break;
			case 'image':
				this.drawImage(op.src, allOps);
				break;
		}
	}

	/**
	 * Draws points that were just appended to a stroke. `previous` is the stroke's last
	 * point before them, so the line connects.
	 */
	extend(stroke: StrokeOp, newPoints: readonly Point[], previous: Point | undefined) {
		this.drawSegment(stroke, previous ? [previous, ...newPoints] : newPoints);
	}

	destroy() {
		this.destroyed = true;
		// Release the canvas memory right away; big maps use a lot.
		this.canvas.width = this.canvas.height = 0;
	}

	private fill(mode: StrokeOp['mode']) {
		const { width, height } = this.mapSize;
		this.ctx.globalCompositeOperation = 'source-over';
		this.ctx.clearRect(0, 0, width, height);
		if (mode === 'hide') {
			this.ctx.fillStyle = 'black';
			this.ctx.fillRect(0, 0, width, height);
		}
	}

	private drawSegment(stroke: Pick<StrokeOp, 'mode' | 'size'>, points: readonly Point[]) {
		if (points.length === 0) return;
		const ctx = this.ctx;
		ctx.globalCompositeOperation = stroke.mode === 'reveal' ? 'destination-out' : 'source-over';
		ctx.fillStyle = ctx.strokeStyle = 'black';
		if (points.length === 1) {
			ctx.beginPath();
			ctx.arc(points[0][0], points[0][1], stroke.size / 2, 0, Math.PI * 2);
			ctx.fill();
			return;
		}
		ctx.lineWidth = stroke.size;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		ctx.beginPath();
		ctx.moveTo(points[0][0], points[0][1]);
		for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
		ctx.stroke();
	}

	private drawImage(src: string, allOps: readonly FogOp[]) {
		const img = imageCache.get(src);
		if (img?.complete && img.naturalWidth > 0) {
			this.ctx.globalCompositeOperation = 'copy';
			this.ctx.drawImage(img, 0, 0, this.mapSize.width, this.mapSize.height);
			this.ctx.globalCompositeOperation = 'source-over';
			return;
		}
		// Until the mask has loaded, keep everything hidden: never reveal by accident.
		this.fill('hide');
		if (img) return; // already loading
		const loading = new Image();
		imageCache.set(src, loading);
		loading.onload = () => {
			if (this.destroyed) return;
			this.reset(allOps);
			this.onAsyncChange();
		};
		loading.onerror = () => imageCache.delete(src);
		loading.src = src;
	}
}

/** Renders the fog at full map resolution as a PNG, compatible with masks saved by older versions. */
export async function exportMask(mapSize: ScreenSize, ops: readonly FogOp[]): Promise<Blob> {
	const images = ops.filter((op) => op.type === 'image').map((op) => loadImage(op.src));
	await Promise.all(images);
	const layer = new FogLayer(mapSize, undefined, Infinity);
	layer.reset(ops);
	try {
		return await new Promise<Blob>((resolve, reject) =>
			layer.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Export failed'))), 'image/png')
		);
	} finally {
		layer.destroy();
	}
}

function loadImage(src: string): Promise<void> {
	const cached = imageCache.get(src);
	if (cached?.complete && cached.naturalWidth > 0) return Promise.resolve();
	const img = new Image();
	imageCache.set(src, img);
	img.src = src;
	return img.decode();
}
