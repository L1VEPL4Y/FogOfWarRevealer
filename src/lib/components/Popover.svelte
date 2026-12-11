<!-- A panel that drops down below its (relatively positioned) parent. Closes on outside click or Escape. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		onclose: () => void;
		align?: 'left' | 'right';
		class?: string;
		children: Snippet;
	}
	let { onclose, align = 'left', class: className = 'w-80', children }: Props = $props();
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<button
	type="button"
	class="fixed inset-0 z-10 cursor-default"
	aria-label="Close"
	tabindex="-1"
	onclick={onclose}
></button>

<div
	class={[
		'absolute top-full z-20 mt-2 max-h-[75vh] overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 p-1 text-zinc-100 shadow-xl',
		align === 'left' ? 'left-0' : 'right-0',
		className
	]}
>
	{@render children()}
</div>
