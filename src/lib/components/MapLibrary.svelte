<!-- Drop-down list of uploaded maps: switch between them or delete them. Each map keeps its own fog. -->
<script lang="ts">
	import type { MapMeta } from '$lib/shared/protocol';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	interface Props {
		maps: MapMeta[];
		activeMapId: string | null;
		onselect: (id: string) => void;
		ondelete: (id: string) => void;
		onclose: () => void;
	}
	let { maps, activeMapId, onselect, ondelete, onclose }: Props = $props();

	function remove(map: MapMeta) {
		if (confirm(`Delete "${map.name}" and its fog? This cannot be undone.`)) ondelete(map.id);
	}
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<!-- Click outside closes the list. -->
<button
	type="button"
	class="fixed inset-0 z-10 cursor-default"
	aria-label="Close map list"
	onclick={onclose}
></button>

<div
	class="absolute top-full left-0 z-20 mt-2 max-h-[70vh] w-80 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 p-1 shadow-xl"
>
	{#if maps.length === 0}
		<p class="p-3 text-sm text-zinc-400">No maps yet. Upload one to get started.</p>
	{/if}
	{#each maps as map (map.id)}
		<div
			class={[
				'group flex items-center gap-2 rounded-md',
				map.id === activeMapId ? 'bg-zinc-700' : 'hover:bg-zinc-800'
			]}
		>
			<button
				type="button"
				class="min-w-0 flex-1 px-3 py-2 text-left"
				onclick={() => {
					onselect(map.id);
					onclose();
				}}
			>
				<div class="truncate text-sm text-zinc-100">{map.name}</div>
				<div class="text-xs text-zinc-400">
					{map.width} × {map.height} px · {new Date(map.createdAt).toLocaleDateString()}
				</div>
			</button>
			<button
				type="button"
				class="mr-1 rounded p-2 text-zinc-400 opacity-0 group-hover:opacity-100 hover:bg-red-900/60 hover:text-red-200 focus:opacity-100"
				title="Delete map"
				aria-label="Delete {map.name}"
				onclick={() => remove(map)}
			>
				<Trash2 size={16} />
			</button>
		</div>
	{/each}
</div>
