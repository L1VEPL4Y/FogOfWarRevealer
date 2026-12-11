<!-- Grid toggle, square size and alignment. Changes show up on the player screen right away. -->
<script lang="ts">
	import type { Grid } from '$lib/shared/protocol';
	import Grid3x3 from '@lucide/svelte/icons/grid-3x3';
	import Move from '@lucide/svelte/icons/move';
	import Popover from './Popover.svelte';
	import ToolButton from './ToolButton.svelte';

	interface Props {
		grid: Grid;
		disabled: boolean;
		onchange: (grid: Grid) => void;
	}
	let { grid, disabled, onchange }: Props = $props();

	const MIN_SIZE = 10;
	const MAX_SIZE = 400;

	let alignOpen = $state(false);

	const set = (patch: Partial<Grid>) => onchange({ ...grid, ...patch });

	function setSize(value: number) {
		if (!Number.isFinite(value)) return;
		const size = Math.min(10_000, Math.max(2, value));
		// Keep the offsets within one square so the alignment sliders stay usable.
		set({ size, offsetX: grid.offsetX % size, offsetY: grid.offsetY % size });
	}

	const inputClass =
		'w-16 rounded-md border border-zinc-700 bg-zinc-800 px-1.5 py-1 text-sm tabular-nums focus:border-amber-500 focus:outline-none';
</script>

<div class="flex items-center gap-1">
	<ToolButton
		title="Show the grid (G)"
		active={grid.visible}
		{disabled}
		onclick={() => set({ visible: !grid.visible })}
	>
		<Grid3x3 size={18} />
	</ToolButton>
	{#if grid.visible && !disabled}
		<input
			type="range"
			min={MIN_SIZE}
			max={MAX_SIZE}
			step="1"
			value={Math.min(MAX_SIZE, grid.size)}
			oninput={(e) => setSize(e.currentTarget.valueAsNumber)}
			class="w-28 accent-amber-500"
			title="Grid square size in map pixels"
			aria-label="Grid square size"
		/>
		<input
			type="number"
			min="2"
			step="0.1"
			value={grid.size}
			onchange={(e) => setSize(e.currentTarget.valueAsNumber)}
			class={inputClass}
			title="Grid square size in map pixels"
			aria-label="Grid square size (exact)"
		/>
		<div class="relative">
			<ToolButton title="Line the grid up with the map" onclick={() => (alignOpen = !alignOpen)}>
				<Move size={18} />
			</ToolButton>
			{#if alignOpen}
				<Popover onclose={() => (alignOpen = false)} class="w-72">
					<div class="space-y-3 p-3 text-sm">
						<p class="text-zinc-400">
							Shift the grid so its lines match the squares printed on the map.
						</p>
						{#each [['offsetX', 'Horizontal'], ['offsetY', 'Vertical']] as const as [key, label] (key)}
							<label class="block">
								<span class="mb-1 flex justify-between text-zinc-300">
									{label}
									<span class="tabular-nums">{grid[key].toFixed(1)} px</span>
								</span>
								<input
									type="range"
									min="0"
									max={grid.size}
									step="0.5"
									value={grid[key]}
									oninput={(e) => set({ [key]: e.currentTarget.valueAsNumber })}
									class="w-full accent-amber-500"
								/>
							</label>
						{/each}
						<button
							type="button"
							class="rounded-md px-2 py-1 text-zinc-300 hover:bg-zinc-800"
							onclick={() => set({ offsetX: 0, offsetY: 0 })}
						>
							Reset
						</button>
					</div>
				</Popover>
			{/if}
		</div>
	{/if}
</div>
