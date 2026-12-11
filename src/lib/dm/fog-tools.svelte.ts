// The DM's fog tools: brush, rectangle, ellipse, lasso and polygon.
// Turns pointer input into fog operations and draws a preview of the shape being drawn.
import { newId, type Connection } from '$lib/client/connection.svelte';
import type { PointerPhase } from '$lib/components/MapCanvas.svelte';
import { imageToScreen } from '$lib/render/camera';
import { traceShape } from '$lib/render/fog-layer';
import type { FogMode, Point, ScreenSize, ShapeOp, View } from '$lib/shared/protocol';

export type DrawTool = 'brush' | 'rect' | 'ellipse' | 'lasso' | 'polygon';

export const DRAW_TOOLS: readonly string[] = ['brush', 'rect', 'ellipse', 'lasso', 'polygon'];

export interface ToolSettings {
	tool: DrawTool;
	mode: FogMode;
	/** Brush diameter in map-image pixels. */
	brushSize: number;
	/** Current DM zoom (screen pixels per image pixel), for distances that should feel the same at any zoom. */
	scale: number;
}

/** Polygon: clicking within this many screen pixels of the first corner closes the shape. */
const CLOSE_DISTANCE_PX = 10;
/** Polygon: a second click this soon and this close to the last one counts as a double-click. */
const DOUBLE_CLICK_MS = 350;
const DOUBLE_CLICK_PX = 6;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class FogTools {
	/** The shape being drawn, not yet sent. Polygons also carry the point under the pointer. */
	draft = $state<{ shape: ShapeOp['shape']; points: Point[]; hover?: Point } | null>(null);

	private stroke: { id: string; last: Point } | null = null;
	private lastClick: { time: number; point: Point } | null = null;

	constructor(
		private conn: Connection,
		private settings: () => ToolSettings
	) {}

	/** Handles input on the map. `shift` keeps rectangles and ellipses square/circular. */
	pointer(phase: PointerPhase, e: PointerEvent, p: Point) {
		const { tool } = this.settings();
		if (phase === 'leave') return;
		if (phase === 'down' && e.button !== 0) return;
		switch (tool) {
			case 'brush':
				return this.brush(phase, p);
			case 'rect':
			case 'ellipse':
				return this.box(tool, phase, p, e.shiftKey);
			case 'lasso':
				return this.lasso(phase, p);
			case 'polygon':
				return this.polygon(phase, p);
		}
	}

	/** Finishes a polygon (Enter). */
	finish() {
		if (this.draft?.shape === 'polygon') this.commit(this.draft.points);
	}

	/** Drops the shape being drawn (Escape, or switching tools). */
	cancel() {
		this.draft = null;
		this.lastClick = null;
	}

	/** Removes the last polygon corner (Backspace). Returns false if there was nothing to remove. */
	removeLastPoint(): boolean {
		if (this.draft?.shape !== 'polygon') return false;
		const points = this.draft.points.slice(0, -1);
		this.draft = points.length > 0 ? { ...this.draft, points } : null;
		return true;
	}

	get drawing() {
		return this.draft !== null || this.stroke !== null;
	}

	private brush(phase: PointerPhase, p: Point) {
		const { mode, brushSize } = this.settings();
		if (phase === 'down') {
			this.stroke = { id: newId(), last: p };
			this.conn.addOp({ type: 'stroke', id: this.stroke.id, mode, size: brushSize, points: [p] });
		} else if (this.stroke) {
			// Skip points closer than a fraction of the brush: they add data but no visible change.
			const moved = distance(p, this.stroke.last);
			if (moved >= Math.max(1, brushSize / 8) || (phase === 'up' && moved > 0)) {
				this.conn.addPoints(this.stroke.id, [p]);
				this.stroke.last = p;
			}
			if (phase === 'up') this.stroke = null;
		}
	}

	private box(shape: 'rect' | 'ellipse', phase: PointerPhase, p: Point, square: boolean) {
		if (phase === 'down') {
			this.draft = { shape, points: [p, p] };
			return;
		}
		if (!this.draft) return;
		const [start] = this.draft.points;
		let end = p;
		if (square) {
			const side = Math.max(Math.abs(p[0] - start[0]), Math.abs(p[1] - start[1]));
			end = [
				start[0] + Math.sign(p[0] - start[0]) * side,
				start[1] + Math.sign(p[1] - start[1]) * side
			];
		}
		this.draft = { shape, points: [start, end] };
		if (phase === 'up') {
			// A click without dragging is almost certainly not meant to create a shape.
			const { scale } = this.settings();
			if (Math.min(Math.abs(end[0] - start[0]), Math.abs(end[1] - start[1])) * scale >= 3) {
				this.commit([start, end]);
			} else {
				this.draft = null;
			}
		}
	}

	private lasso(phase: PointerPhase, p: Point) {
		if (phase === 'down') {
			this.draft = { shape: 'polygon', points: [p] };
			return;
		}
		if (!this.draft) return;
		const points = this.draft.points;
		if (distance(p, points[points.length - 1]) * this.settings().scale >= 3) {
			this.draft = { shape: 'polygon', points: [...points, p] };
		}
		if (phase === 'up') {
			if (this.draft.points.length >= 3) this.commit(this.draft.points);
			else this.draft = null;
		}
	}

	private polygon(phase: PointerPhase, p: Point) {
		const { scale } = this.settings();
		if (phase === 'move') {
			if (this.draft) this.draft = { ...this.draft, hover: p };
			return;
		}
		if (phase !== 'down') return;

		const now = performance.now();
		const isDoubleClick =
			this.lastClick &&
			now - this.lastClick.time < DOUBLE_CLICK_MS &&
			distance(p, this.lastClick.point) * scale < DOUBLE_CLICK_PX;
		this.lastClick = { time: now, point: p };

		const points = this.draft?.points ?? [];
		const closesShape = points.length >= 3 && distance(p, points[0]) * scale <= CLOSE_DISTANCE_PX;
		if (isDoubleClick || closesShape) {
			this.finish();
			return;
		}
		this.draft = { shape: 'polygon', points: [...points, p], hover: p };
	}

	private commit(points: Point[]) {
		const draft = this.draft;
		this.cancel();
		if (!draft || (draft.shape === 'polygon' && points.length < 3)) return;
		const { mode } = this.settings();
		this.conn.addOp({ type: 'shape', id: newId(), mode, shape: draft.shape, points });
	}

	/** Draws the outline of the brush or of the shape being drawn, in CSS pixels. */
	drawPreview(ctx: CanvasRenderingContext2D, view: View, screen: ScreenSize, cursor: Point | null) {
		const { tool, mode, brushSize } = this.settings();
		const color = mode === 'reveal' ? '#fde68a' : '#93c5fd';
		const fill = mode === 'reveal' ? 'rgba(253, 230, 138, 0.18)' : 'rgba(147, 197, 253, 0.22)';

		if (this.draft) {
			const { shape, hover } = this.draft;
			const points = hover ? [...this.draft.points, hover] : this.draft.points;
			ctx.save();
			ctx.translate(
				screen.width / 2 - view.x * view.scale,
				screen.height / 2 - view.y * view.scale
			);
			ctx.scale(view.scale, view.scale);
			ctx.beginPath();
			if (shape !== 'polygon' || points.length >= 2) traceShape(ctx, { shape, points });
			ctx.restore(); // the path stays; restoring keeps the line width in screen pixels
			ctx.fillStyle = fill;
			ctx.fill();
			ctx.setLineDash([6, 4]);
			ctx.lineWidth = 3;
			ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
			ctx.stroke();
			ctx.lineWidth = 1.5;
			ctx.strokeStyle = color;
			ctx.stroke();
			ctx.setLineDash([]);
			// Mark the polygon's first corner, which closes the shape when clicked.
			if (shape === 'polygon' && hover) {
				const [fx, fy] = imageToScreen(view, screen, ...this.draft.points[0]);
				ctx.beginPath();
				ctx.arc(fx, fy, CLOSE_DISTANCE_PX / 2, 0, Math.PI * 2);
				ctx.fillStyle = color;
				ctx.fill();
			}
			return;
		}

		if (tool === 'brush' && cursor) {
			const [cx, cy] = imageToScreen(view, screen, cursor[0], cursor[1]);
			ctx.beginPath();
			ctx.arc(cx, cy, Math.max(2, (brushSize / 2) * view.scale), 0, Math.PI * 2);
			ctx.lineWidth = 3;
			ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
			ctx.stroke();
			ctx.lineWidth = 1.5;
			ctx.strokeStyle = color;
			ctx.stroke();
		}
	}
}
