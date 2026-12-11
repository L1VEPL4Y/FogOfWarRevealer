<!--
	Player screen, shown full-screen on the table display. It follows the camera set by the DM,
	and can also be panned (drag) and zoomed (scroll) directly; those changes go back to the DM.
-->
<script lang="ts">
	import { Connection } from '$lib/client/connection.svelte';
	import MapCanvas from '$lib/components/MapCanvas.svelte';
	import { fitView } from '$lib/render/camera';
	import type { ScreenSize } from '$lib/shared/protocol';
	import { onDestroy } from 'svelte';

	let size = $state<ScreenSize>({ width: 0, height: 0 });

	const conn = new Connection('player', () => {
		if (size.width > 0) conn.reportPlayerScreen(size);
	});
	onDestroy(() => conn.close());

	const map = $derived(conn.activeMap);

	// Tell the DM how big this screen is, so it can show the player area.
	$effect(() => {
		if (size.width > 0 && size.height > 0) conn.reportPlayerScreen($state.snapshot(size));
	});

	// A map nobody has positioned yet starts out fitted to this screen.
	$effect(() => {
		if (map && size.width > 0 && conn.connected && !conn.playerView) {
			conn.setPlayerView(fitView(map, size));
		}
	});

	// Hide the mouse pointer when it is not being used.
	let pointerIdle = $state(true);
	let idleTimer: ReturnType<typeof setTimeout> | undefined;
	function wakePointer() {
		pointerIdle = false;
		clearTimeout(idleTimer);
		idleTimer = setTimeout(() => (pointerIdle = true), 2000);
	}

	let showHint = $state(!document.fullscreenElement);
	setTimeout(() => (showHint = false), 6000);

	function toggleFullscreen() {
		showHint = false;
		if (document.fullscreenElement) document.exitFullscreen();
		else document.documentElement.requestFullscreen().catch(() => {});
	}
</script>

<svelte:head><title>Fog of War · Players</title></svelte:head>
<svelte:window
	onkeydown={(e) => e.key.toLowerCase() === 'f' && toggleFullscreen()}
	onpointermove={wakePointer}
/>

<div
	class="relative h-full overflow-hidden bg-black"
	role="presentation"
	ondblclick={toggleFullscreen}
>
	<MapCanvas
		connection={conn}
		{map}
		bind:view={() => conn.playerView, (v) => v && conn.setPlayerView(v)}
		bind:size
		fogOpacity={1}
		background="black"
		blank={conn.blackout}
		cursor={pointerIdle ? 'none' : 'grab'}
	/>

	{#if showHint}
		<div
			class="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 rounded-md bg-zinc-800/90 px-4 py-2 text-sm text-zinc-200"
		>
			Double-click or press F for full screen
		</div>
	{/if}

	{#if !conn.connected}
		<div
			class="absolute right-3 bottom-3 size-3 rounded-full bg-red-600"
			title="Reconnecting…"
		></div>
	{/if}
</div>
