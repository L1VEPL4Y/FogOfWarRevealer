<!-- Save the current fog under a name and load it again later. Masks belong to the current map. -->
<script lang="ts">
	import type { SavedMaskMeta } from '$lib/shared/protocol';
	import Download from '@lucide/svelte/icons/download';
	import ImageUp from '@lucide/svelte/icons/image-up';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Popover from './Popover.svelte';

	interface Props {
		masks: SavedMaskMeta[];
		onsave: (name: string) => void;
		onload: (id: string) => void;
		ondelete: (id: string) => void;
		onimport: () => void;
		onexport: () => void;
		onclose: () => void;
	}
	let { masks, onsave, onload, ondelete, onimport, onexport, onclose }: Props = $props();

	let name = $state('');

	function save(e: SubmitEvent) {
		e.preventDefault();
		const trimmed = name.trim();
		if (!trimmed) return;
		const existing = masks.find((m) => m.name.toLowerCase() === trimmed.toLowerCase());
		if (existing && !confirm(`Replace the saved mask "${existing.name}"?`)) return;
		onsave(trimmed);
		name = '';
	}
</script>

<Popover {onclose} class="w-80">
	<form class="flex gap-2 p-2" onsubmit={save}>
		<!-- svelte-ignore a11y_autofocus -->
		<input
			bind:value={name}
			autofocus
			maxlength="100"
			placeholder="Name for the current fog"
			aria-label="Mask name"
			class="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1.5 text-sm placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
		/>
		<button
			type="submit"
			disabled={!name.trim()}
			class="rounded-md bg-amber-500 px-3 text-sm font-medium text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
		>
			Save
		</button>
	</form>

	<div class="px-3 pt-1 pb-1 text-xs font-medium tracking-wide text-zinc-500 uppercase">
		Saved for this map
	</div>
	{#if masks.length === 0}
		<p class="px-3 pb-2 text-sm text-zinc-400">Nothing saved yet.</p>
	{/if}
	{#each masks as mask (mask.id)}
		<div class="group flex items-center rounded-md hover:bg-zinc-800">
			<button
				type="button"
				class="min-w-0 flex-1 px-3 py-2 text-left"
				title="Load this mask (can be undone)"
				onclick={() => {
					onload(mask.id);
					onclose();
				}}
			>
				<div class="truncate text-sm">{mask.name}</div>
				<div class="text-xs text-zinc-400">{new Date(mask.createdAt).toLocaleString()}</div>
			</button>
			<button
				type="button"
				class="mr-1 rounded p-2 text-zinc-400 opacity-0 group-hover:opacity-100 hover:bg-red-900/60 hover:text-red-200 focus:opacity-100"
				title="Delete mask"
				aria-label="Delete {mask.name}"
				onclick={() => confirm(`Delete the saved mask "${mask.name}"?`) && ondelete(mask.id)}
			>
				<Trash2 size={16} />
			</button>
		</div>
	{/each}

	<div class="mt-1 flex gap-1 border-t border-zinc-800 p-1 pt-2">
		<button
			type="button"
			class="flex flex-1 items-center justify-center gap-2 rounded-md px-2 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
			onclick={() => {
				onimport();
				onclose();
			}}
		>
			<ImageUp size={16} /> Import PNG
		</button>
		<button
			type="button"
			class="flex flex-1 items-center justify-center gap-2 rounded-md px-2 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
			onclick={() => {
				onexport();
				onclose();
			}}
		>
			<Download size={16} /> Download PNG
		</button>
	</div>
</Popover>
