<!--
	Draws the map, the fog and an optional overlay on a canvas, and handles panning and zooming.
	Used by both the DM and the player screen.
-->
<script lang="ts" module>
	export type PointerPhase = 'down' | 'move' | 'up' | 'leave';
</script>

<script lang="ts">
	import { mapImageUrl, type Connection } from '$lib/client/connection.svelte';
	import { panBy, screenToImage, visibleRect, wheelZoomFactor, zoomAt } from '$lib/render/camera';
	import { drawGrid } from '$lib/render/grid';
	import { FogLayer } from '$lib/render/fog-layer';
	import type { MapMeta, Point, ScreenSize, View } from '$lib/shared/protocol';
	import { onMount, untrack } from 'svelte';

	interface Props {
		connection: Connection;
		map: MapMeta | null;
		/** The camera. Null until the parent sets one (usually once `size` is known). */
		view: View | null;
		/** Size of the canvas in CSS pixels; set by this component. */
		size?: ScreenSize;
		/** 1 hides the map completely under the fog, lower values let the DM see through it. */
		fogOpacity: number;
		background: string;
		/** Draw only the background (used for the player blackout). */
		blank?: boolean;
		/** Draws on top of everything, in CSS pixel coordinates. Reactive state it reads triggers a redraw. */
		overlay?: (ctx: CanvasRenderingContext2D, view: View, size: ScreenSize) => void;
		/** Whether a pointer-down starts panning. Other presses go to `onpointer`. */
		canPan?: (e: PointerEvent) => boolean;
		onpointer?: (phase: PointerPhase, e: PointerEvent, imagePoint: Point) => void;
		/** Return true to replace the default wheel zoom. */
		onwheel?: (e: WheelEvent, screenPoint: Point) => boolean;
		cursor?: string;
	}

	let {
		connection,
		map,
		view = $bindable(),
		size = $bindable({ width: 0, height: 0 }),
		fogOpacity,
		background,
		blank = false,
		overlay,
		canPan = () => true,
		onpointer,
		onwheel,
		cursor = 'default'
	}: Props = $props();

	let canvas: HTMLCanvasElement;
	let image = $state<HTMLImageElement | null>(null);
	let fog = $state<FogLayer | null>(null);
	/** Bumped when something non-reactive (the fog canvas) changed and needs a redraw. */
	let fogVersion = $state(0);
	// untrack: `fogVersion++` reads the value too, which would make an effect depend on (and re-run after) its own write.
	const fogChanged = () => untrack(() => fogVersion++);
	let dpr = $state(1);

	// Load the map image whenever the map changes.
	$effect(() => {
		const id = map?.id;
		image = null;
		if (!id) return;
		let cancelled = false;
		const img = new Image();
		img.src = mapImageUrl(id);
		img
			.decode()
			.then(() => !cancelled && (image = img))
			.catch((err) => console.error('Map image failed to load', err));
		return () => (cancelled = true);
	});

	// Keep a fog layer for the current map in sync with the connection's fog ops.
	$effect(() => {
		if (!map) return;
		const layer = new FogLayer({ width: map.width, height: map.height }, fogChanged);
		layer.reset(connection.ops);
		fog = layer;
		fogChanged();
		const unsubscribe = connection.onFog((e) => {
			if (e.type === 'reset') layer.reset(connection.ops);
			else if (e.type === 'op') layer.apply(e.op, connection.ops);
			else layer.extend(e.stroke, e.points, e.previous);
			fogChanged();
		});
		return () => {
			unsubscribe();
			layer.destroy();
		};
	});

	// Redraw whenever anything that is read during drawing changes.
	$effect(() => {
		void fogVersion;
		draw();
	});

	function draw() {
		const { width, height } = size;
		if (!canvas || width === 0 || height === 0) return;
		const pixelWidth = Math.round(width * dpr);
		const pixelHeight = Math.round(height * dpr);
		if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
			canvas.width = pixelWidth;
			canvas.height = pixelHeight;
		}
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.globalAlpha = 1;
		ctx.fillStyle = background;
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		if (blank || !view || !map) return;

		const s = view.scale * dpr;
		ctx.setTransform(
			s,
			0,
			0,
			s,
			dpr * (width / 2 - view.x * view.scale),
			dpr * (height / 2 - view.y * view.scale)
		);
		ctx.imageSmoothingQuality = 'high';
		if (image) ctx.drawImage(image, 0, 0, map.width, map.height);
		// Below the fog, so the players don't see grid lines over hidden areas.
		drawGrid(ctx, connection.grid, map, visibleRect(view, size), view.scale);
		if (fog) {
			ctx.globalAlpha = fogOpacity;
			ctx.drawImage(fog.canvas, 0, 0, map.width, map.height);
			ctx.globalAlpha = 1;
			if (fogOpacity === 1) {
				// The anti-aliased edges of map and fog would otherwise leave a faint line around a fogged map.
				ctx.lineWidth = 2 / view.scale;
				ctx.strokeStyle = background;
				ctx.strokeRect(0, 0, map.width, map.height);
			}
		}

		if (overlay) {
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			overlay(ctx, view, size);
		}
	}

	// ---- Input ----

	let pan: { pointerId: number; x: number; y: number } | null = null;

	function localPoint(e: MouseEvent): Point {
		const r = canvas.getBoundingClientRect();
		return [e.clientX - r.left, e.clientY - r.top];
	}
	function imagePoint(e: MouseEvent): Point {
		const [sx, sy] = localPoint(e);
		return view ? screenToImage(view, size, sx, sy) : [sx, sy];
	}

	function pointerDown(e: PointerEvent) {
		if (!view || pan) return;
		canvas.setPointerCapture(e.pointerId);
		if (canPan(e)) {
			pan = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
		} else {
			onpointer?.('down', e, imagePoint(e));
		}
	}
	function pointerMove(e: PointerEvent) {
		if (pan && e.pointerId === pan.pointerId) {
			if (view) view = panBy(view, e.clientX - pan.x, e.clientY - pan.y);
			pan.x = e.clientX;
			pan.y = e.clientY;
		} else if (!pan) {
			onpointer?.('move', e, imagePoint(e));
		}
	}
	function pointerUp(e: PointerEvent) {
		if (pan && e.pointerId === pan.pointerId) pan = null;
		else if (!pan) onpointer?.('up', e, imagePoint(e));
	}

	onMount(() => {
		const updateSize = () => {
			dpr = window.devicePixelRatio || 1;
			size = { width: canvas.clientWidth, height: canvas.clientHeight };
		};
		const observer = new ResizeObserver(updateSize);
		observer.observe(canvas);
		updateSize();

		// Added by hand because the wheel listener must not be passive to prevent page scrolling.
		const wheel = (e: WheelEvent) => {
			e.preventDefault();
			const point = localPoint(e);
			if (onwheel?.(e, point)) return;
			if (view) view = zoomAt(view, size, point[0], point[1], wheelZoomFactor(e));
		};
		canvas.addEventListener('wheel', wheel, { passive: false });
		return () => {
			observer.disconnect();
			canvas.removeEventListener('wheel', wheel);
		};
	});
</script>

<canvas
	bind:this={canvas}
	class="block h-full w-full touch-none select-none"
	style:cursor
	onpointerdown={pointerDown}
	onpointermove={pointerMove}
	onpointerup={pointerUp}
	onpointercancel={pointerUp}
	onpointerleave={(e) => !pan && onpointer?.('leave', e, imagePoint(e))}
	oncontextmenu={(e) => e.preventDefault()}
></canvas>
