<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		onclick: () => void;
		active?: boolean;
		disabled?: boolean;
		children: Snippet;
	}
	let { title, onclick, active = false, disabled = false, children }: Props = $props();
</script>

<button
	type="button"
	{title}
	aria-label={title}
	aria-pressed={active}
	{disabled}
	{onclick}
	class={[
		'flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-md px-2 text-sm transition-colors',
		'disabled:cursor-not-allowed disabled:opacity-40',
		active ? 'bg-amber-500 text-zinc-950' : 'text-zinc-200 enabled:hover:bg-zinc-700'
	]}
>
	{@render children()}
</button>
