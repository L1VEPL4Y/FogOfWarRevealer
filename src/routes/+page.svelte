<!-- DM screen: manage maps, edit the fog and steer the player screen. -->
<script lang="ts">
	import { Connection, newId, uploadMap } from '$lib/client/connection.svelte';
	import GridControls from '$lib/components/GridControls.svelte';
	import MapCanvas, { type PointerPhase } from '$lib/components/MapCanvas.svelte';
	import MapLibrary from '$lib/components/MapLibrary.svelte';
	import MasksPanel from '$lib/components/MasksPanel.svelte';
	import ToolButton from '$lib/components/ToolButton.svelte';
	import { FogTools, type DrawTool } from '$lib/dm/fog-tools.svelte';
	import {
		fitView,
		imageToScreen,
		visibleRect,
		wheelZoomFactor,
		zoomAroundImagePoint
	} from '$lib/render/camera';
	import { exportMask } from '$lib/render/fog-layer';
	import type { FogMode, Point, ScreenSize, View } from '$lib/shared/protocol';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Circle from '@lucide/svelte/icons/circle';
	import Crosshair from '@lucide/svelte/icons/crosshair';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import Hand from '@lucide/svelte/icons/hand';
	import Lasso from '@lucide/svelte/icons/lasso';
	import Layers from '@lucide/svelte/icons/layers';
	import MapIcon from '@lucide/svelte/icons/map';
	import Maximize from '@lucide/svelte/icons/maximize';
	import Monitor from '@lucide/svelte/icons/monitor';
	import MonitorOff from '@lucide/svelte/icons/monitor-off';
	import Paintbrush from '@lucide/svelte/icons/paintbrush';
	import Pentagon from '@lucide/svelte/icons/pentagon';
	import Square from '@lucide/svelte/icons/square';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import Upload from '@lucide/svelte/icons/upload';
	import ZoomIn from '@lucide/svelte/icons/zoom-in';
	import ZoomOut from '@lucide/svelte/icons/zoom-out';
	import { onDestroy, type Component } from 'svelte';

	type Tool = 'pan' | 'player' | DrawTool;

	const conn = new Connection('dm');
	onDestroy(() => conn.close());

	const MIN_BRUSH = 5;
	const MAX_BRUSH = 1000;

	let tool = $state<Tool>('brush');
	let mode = $state<FogMode>('reveal');
	let brushSize = $state(80);
	let view = $state<View | null>(null);
	let size = $state<ScreenSize>({ width: 0, height: 0 });
	let cursorPoint = $state<Point | null>(null);
	let spaceHeld = $state(false);
	let libraryOpen = $state(false);
	let masksOpen = $state(false);
	let busy = $state<string | null>(null);

	let mapInput: HTMLInputElement;
	let maskInput: HTMLInputElement;

	const map = $derived(conn.activeMap);
	const isDrawTool = (t: Tool): t is DrawTool => t !== 'pan' && t !== 'player';

	const fogTools = new FogTools(conn, () => ({
		tool: isDrawTool(tool) ? tool : 'brush',
		mode,
		brushSize,
		scale: view?.scale ?? 1
	}));

	const drawTools: { tool: DrawTool; icon: Component; title: string }[] = [
		{ tool: 'brush', icon: Paintbrush, title: 'Brush (B)' },
		{ tool: 'rect', icon: Square, title: 'Rectangle (M) — hold Shift for a square' },
		{ tool: 'ellipse', icon: Circle, title: 'Ellipse (O) — hold Shift for a circle' },
		{ tool: 'lasso', icon: Lasso, title: 'Lasso (L) — drag around an area' },
		{
			tool: 'polygon',
			icon: Pentagon,
			title:
				'Polygon (P) — click the corners; double-click, Enter or click the first corner to finish'
		}
	];

	function setTool(next: Tool) {
		fogTools.cancel();
		tool = next;
	}

	function setMode(next: FogMode) {
		mode = next;
		if (!isDrawTool(tool)) setTool('brush');
	}

	// Fit the DM camera whenever a different map becomes active.
	let fittedMapId: string | null = null;
	$effect(() => {
		if (!map || size.width === 0) return;
		if (fittedMapId !== map.id) {
			fittedMapId = map.id;
			fogTools.cancel();
			view = fitView(map, size, 24);
		}
	});

	// ---- Pointer input ----

	let playerDrag: Point | null = null;

	function onpointer(phase: PointerPhase, e: PointerEvent, p: Point) {
		cursorPoint = phase === 'leave' ? null : p;
		if (isDrawTool(tool)) {
			fogTools.pointer(phase, e, p);
			return;
		}
		if (tool !== 'player') return;
		if (phase === 'down' && e.button === 0) {
			playerDrag = p;
		} else if (phase === 'move' && playerDrag && conn.playerView) {
			const v = conn.playerView;
			conn.setPlayerView({ ...v, x: v.x + p[0] - playerDrag[0], y: v.y + p[1] - playerDrag[1] });
			playerDrag = p;
		} else if (phase === 'up' || phase === 'leave') {
			playerDrag = null;
		}
	}

	const canPan = (e: PointerEvent) =>
		e.button === 1 || e.button === 2 || tool === 'pan' || spaceHeld || !map;

	function onwheel(e: WheelEvent): boolean {
		// With the player-view tool, the wheel zooms the player screen instead of the DM view.
		if (tool !== 'player' || !conn.playerView || !view) return false;
		const p = cursorPoint ?? [conn.playerView.x, conn.playerView.y];
		conn.setPlayerView(zoomAroundImagePoint(conn.playerView, p[0], p[1], wheelZoomFactor(e)));
		return true;
	}

	const cursor = $derived(
		!map || tool === 'pan' || spaceHeld
			? 'grab'
			: tool === 'player'
				? 'move'
				: tool === 'brush'
					? 'none'
					: 'crosshair'
	);

	function overlay(ctx: CanvasRenderingContext2D, v: View, screen: ScreenSize) {
		// The player screen's area.
		const pv = conn.playerView;
		const ps = conn.playerScreen;
		if (pv && ps) {
			const r = visibleRect(pv, ps);
			const [x0, y0] = imageToScreen(v, screen, r.x, r.y);
			const [x1, y1] = imageToScreen(v, screen, r.x + r.width, r.y + r.height);
			ctx.lineWidth = 2;
			ctx.strokeStyle = conn.playersConnected > 0 ? '#f59e0b' : '#a1a1aa';
			ctx.setLineDash([8, 6]);
			ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
			ctx.setLineDash([]);
			ctx.font = '600 13px system-ui, sans-serif';
			ctx.fillStyle = ctx.strokeStyle;
			ctx.fillText(conn.blackout ? 'Players (blacked out)' : 'Players', x0 + 6, y0 - 6);
		}
		if (isDrawTool(tool) && !spaceHeld) {
			fogTools.drawPreview(ctx, v, screen, cursorPoint);
		}
	}

	// ---- Player screen controls ----

	const canSteerPlayers = $derived(map !== null && conn.playerScreen !== null);

	function centerPlayersHere() {
		if (!view || !conn.playerScreen || !map) return;
		const scale = conn.playerView?.scale ?? fitView(map, conn.playerScreen).scale;
		conn.setPlayerView({ x: view.x, y: view.y, scale });
	}
	function fitPlayersToMap() {
		if (map && conn.playerScreen) conn.setPlayerView(fitView(map, conn.playerScreen));
	}
	function zoomPlayers(factor: number) {
		const v = conn.playerView;
		if (v) conn.setPlayerView(zoomAroundImagePoint(v, v.x, v.y, factor));
	}
	function openPlayerWindow() {
		window.open('/player', 'fog-player-screen', 'popup,width=1280,height=720');
	}

	// ---- Files ----

	async function run(label: string, task: () => Promise<unknown>) {
		busy = label;
		try {
			await task();
		} catch (err) {
			console.error(err);
			alert(err instanceof Error ? err.message : String(err));
		} finally {
			busy = null;
		}
	}

	function onMapFile(e: Event & { currentTarget: HTMLInputElement }) {
		const file = e.currentTarget.files?.[0];
		e.currentTarget.value = '';
		if (file) run('Uploading map…', () => uploadMap(file));
	}

	function onMaskFile(e: Event & { currentTarget: HTMLInputElement }) {
		const file = e.currentTarget.files?.[0];
		e.currentTarget.value = '';
		if (!file || !map) return;
		run('Importing mask…', async () => {
			const src = await new Promise<string>((resolve, reject) => {
				const reader = new FileReader();
				reader.onload = () => resolve(reader.result as string);
				reader.onerror = () => reject(new Error('Could not read the mask file.'));
				reader.readAsDataURL(file);
			});
			const img = new Image();
			img.src = src;
			await img.decode().catch(() => {
				throw new Error(`"${file.name}" is not a readable image.`);
			});
			const mapRatio = map.width / map.height;
			const maskRatio = img.naturalWidth / img.naturalHeight;
			if (
				Math.abs(mapRatio - maskRatio) / mapRatio > 0.02 &&
				!confirm(
					`The mask is ${img.naturalWidth} × ${img.naturalHeight} px but the map is ${map.width} × ${map.height} px. It will be stretched to fit. Continue?`
				)
			)
				return;
			conn.addOp({ type: 'image', id: newId(), src });
		});
	}

	function downloadMask() {
		if (!map) return;
		const target = map;
		run('Exporting mask…', async () => {
			const blob = await exportMask(target, conn.ops);
			const a = document.createElement('a');
			a.href = URL.createObjectURL(blob);
			a.download = `${target.name}_mask.png`;
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
		});
	}

	function fill(fillMode: FogMode) {
		conn.addOp({ type: 'fill', id: newId(), mode: fillMode });
	}

	// ---- Keyboard shortcuts ----

	const toolKeys: Record<string, Tool> = {
		h: 'pan',
		b: 'brush',
		m: 'rect',
		o: 'ellipse',
		l: 'lasso',
		p: 'polygon',
		v: 'player'
	};

	function onkeydown(e: KeyboardEvent) {
		const target = e.target as HTMLElement;
		if (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range') return;
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
			e.preventDefault();
			conn.undo();
			return;
		}
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		const key = e.key.toLowerCase();
		if (e.shiftKey) {
			if (key === 'b') conn.setBlackout(!conn.blackout);
			return;
		}
		if (key in toolKeys) {
			setTool(toolKeys[key]);
			return;
		}
		switch (e.key) {
			case ' ':
				e.preventDefault();
				spaceHeld = true;
				break;
			case 'r':
				setMode('reveal');
				break;
			case 'e':
				setMode('hide');
				break;
			case 'x':
				setMode(mode === 'reveal' ? 'hide' : 'reveal');
				break;
			case 'g':
				if (map) conn.setGrid({ ...conn.grid, visible: !conn.grid.visible });
				break;
			case 'Enter':
				fogTools.finish();
				break;
			case 'Escape':
				fogTools.cancel();
				break;
			case 'Backspace':
				if (fogTools.removeLastPoint()) e.preventDefault();
				break;
			case '[':
				brushSize = Math.max(MIN_BRUSH, Math.round(brushSize / 1.2));
				break;
			case ']':
				brushSize = Math.min(MAX_BRUSH, Math.round(brushSize * 1.2));
				break;
		}
	}
</script>

<svelte:head><title>Fog of War · DM</title></svelte:head>
<svelte:window
	{onkeydown}
	onkeyup={(e) => e.key === ' ' && (spaceHeld = false)}
	onblur={() => (spaceHeld = false)}
/>

<input bind:this={mapInput} type="file" accept="image/*" hidden onchange={onMapFile} />
<input bind:this={maskInput} type="file" accept="image/png" hidden onchange={onMaskFile} />

<div class="flex h-full flex-col bg-zinc-950 text-zinc-100">
	<header
		class="flex flex-wrap items-center gap-1 border-b border-zinc-800 bg-zinc-900 px-2 py-1.5"
	>
		<!-- Maps -->
		<div class="relative">
			<button
				type="button"
				class="flex h-9 max-w-64 items-center gap-2 rounded-md px-2 text-sm hover:bg-zinc-700"
				onclick={() => (libraryOpen = !libraryOpen)}
				aria-expanded={libraryOpen}
			>
				<MapIcon size={18} />
				<span class="truncate">{map?.name ?? 'No map'}</span>
				<ChevronDown size={14} />
			</button>
			{#if libraryOpen}
				<MapLibrary
					maps={conn.maps}
					activeMapId={conn.activeMapId}
					onselect={(id) => conn.selectMap(id)}
					ondelete={(id) => conn.deleteMap(id)}
					onclose={() => (libraryOpen = false)}
				/>
			{/if}
		</div>
		<ToolButton title="Upload a new map" onclick={() => mapInput.click()}>
			<Upload size={18} />
		</ToolButton>

		<div class="mx-1 h-6 w-px bg-zinc-700"></div>

		<label
			class={['flex items-center gap-2 text-sm text-zinc-300', tool !== 'brush' && 'opacity-40']}
			title="Brush size in map pixels ([ and ])"
		>
			Brush
			<input
				type="range"
				min={MIN_BRUSH}
				max={MAX_BRUSH}
				bind:value={brushSize}
				class="w-28 accent-amber-500"
			/>
			<span class="w-9 tabular-nums">{brushSize}</span>
		</label>

		<div class="mx-1 h-6 w-px bg-zinc-700"></div>

		<GridControls grid={conn.grid} disabled={!map} onchange={(grid) => conn.setGrid(grid)} />

		<div class="mx-1 h-6 w-px bg-zinc-700"></div>

		<!-- Fog -->
		<ToolButton title="Undo (Ctrl+Z)" disabled={conn.opCount === 0} onclick={() => conn.undo()}>
			<Undo2 size={18} />
		</ToolButton>
		<ToolButton title="Reveal the whole map" disabled={!map} onclick={() => fill('reveal')}>
			Reveal all
		</ToolButton>
		<ToolButton title="Cover the whole map in fog" disabled={!map} onclick={() => fill('hide')}>
			Hide all
		</ToolButton>
		<div class="relative">
			<ToolButton
				title="Saved masks"
				active={masksOpen}
				disabled={!map}
				onclick={() => (masksOpen = !masksOpen)}
			>
				<Layers size={18} /> Masks
			</ToolButton>
			{#if masksOpen && map}
				<MasksPanel
					masks={conn.masks}
					onsave={(name) => conn.saveMask(name)}
					onload={(id) => conn.loadMask(id)}
					ondelete={(id) => conn.deleteMask(id)}
					onimport={() => maskInput.click()}
					onexport={downloadMask}
					onclose={() => (masksOpen = false)}
				/>
			{/if}
		</div>

		<!-- Player screen -->
		<div class="ml-auto flex items-center gap-1">
			<span
				class="mr-1 flex items-center gap-1.5 text-xs text-zinc-400"
				title={conn.connected ? 'Connected to the server' : 'Not connected to the server'}
			>
				<span
					class={[
						'size-2 rounded-full',
						!conn.connected
							? 'bg-red-500'
							: conn.playersConnected > 0
								? 'bg-green-500'
								: 'bg-zinc-500'
					]}
				></span>
				{!conn.connected
					? 'Offline'
					: conn.playersConnected > 0
						? 'Player screen connected'
						: 'No player screen'}
			</span>
			<ToolButton
				title="Center the player screen on my view"
				disabled={!canSteerPlayers}
				onclick={centerPlayersHere}
			>
				<Crosshair size={18} />
			</ToolButton>
			<ToolButton
				title="Fit the whole map on the player screen"
				disabled={!canSteerPlayers}
				onclick={fitPlayersToMap}
			>
				<Maximize size={18} />
			</ToolButton>
			<ToolButton
				title="Zoom the player screen out"
				disabled={!conn.playerView}
				onclick={() => zoomPlayers(1 / 1.25)}
			>
				<ZoomOut size={18} />
			</ToolButton>
			<ToolButton
				title="Zoom the player screen in"
				disabled={!conn.playerView}
				onclick={() => zoomPlayers(1.25)}
			>
				<ZoomIn size={18} />
			</ToolButton>
			<ToolButton
				title="Black out the player screen (Shift+B)"
				active={conn.blackout}
				onclick={() => conn.setBlackout(!conn.blackout)}
			>
				<MonitorOff size={18} />
			</ToolButton>
			<ToolButton title="Open the player screen in a new window" onclick={openPlayerWindow}>
				<ExternalLink size={18} />
			</ToolButton>
		</div>
	</header>

	<div class="flex min-h-0 flex-1">
		<!-- Tools -->
		<nav
			class="flex flex-col items-center gap-1 border-r border-zinc-800 bg-zinc-900 p-1.5"
			aria-label="Tools"
		>
			<ToolButton
				title="Pan (H) — or drag with the right mouse button, or hold Space"
				active={tool === 'pan'}
				onclick={() => setTool('pan')}
			>
				<Hand size={18} />
			</ToolButton>
			<div class="my-1 h-px w-6 bg-zinc-700"></div>
			{#each drawTools as t (t.tool)}
				<ToolButton title={t.title} active={tool === t.tool} onclick={() => setTool(t.tool)}>
					<t.icon size={18} />
				</ToolButton>
			{/each}
			<div class="my-1 h-px w-6 bg-zinc-700"></div>
			<!-- What the drawing tools do -->
			<ToolButton
				title="Tools reveal the map (R) — X switches"
				active={mode === 'reveal'}
				onclick={() => setMode('reveal')}
			>
				<Eye size={18} />
			</ToolButton>
			<ToolButton
				title="Tools hide the map again (E) — X switches"
				active={mode === 'hide'}
				onclick={() => setMode('hide')}
			>
				<EyeOff size={18} />
			</ToolButton>
			<div class="my-1 h-px w-6 bg-zinc-700"></div>
			<ToolButton
				title="Move the player screen (V) — drag to move, scroll to zoom"
				active={tool === 'player'}
				onclick={() => setTool('player')}
			>
				<Monitor size={18} />
			</ToolButton>
		</nav>

		<main class="relative min-w-0 flex-1">
			<MapCanvas
				connection={conn}
				{map}
				bind:view
				bind:size
				fogOpacity={0.55}
				background="#18181b"
				{overlay}
				{canPan}
				{onpointer}
				{onwheel}
				{cursor}
			/>

			{#if !map}
				<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
					<div class="pointer-events-auto text-center">
						<p class="mb-3 text-zinc-400">
							{conn.maps.length > 0
								? 'Pick a map from the list, or upload a new one.'
								: 'Upload a map to get started.'}
						</p>
						<button
							type="button"
							class="rounded-md bg-amber-500 px-4 py-2 font-medium text-zinc-950 hover:bg-amber-400"
							onclick={() => mapInput.click()}
						>
							Upload map
						</button>
					</div>
				</div>
			{/if}

			{#if tool === 'polygon' && fogTools.draft}
				<div
					class="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-md bg-zinc-800/90 px-3 py-1.5 text-sm text-zinc-200 shadow"
				>
					Click to add corners · double-click or Enter to finish · Esc cancels
				</div>
			{/if}

			{#if busy}
				<div
					class="absolute top-3 left-1/2 -translate-x-1/2 rounded-md bg-zinc-800 px-3 py-1.5 text-sm shadow"
				>
					{busy}
				</div>
			{/if}
		</main>
	</div>
</div>
