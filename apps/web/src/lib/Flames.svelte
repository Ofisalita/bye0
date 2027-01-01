<!--
	Flames rising behind whatever they're placed in, which needs `position: relative` (or a grid
	area) and `isolation: isolate`. More, bigger and brighter as `heat` goes from 0 to 1.
-->
<script lang="ts">
	import Flame from '#lib/Flame.svelte';

	let { heat, max = 24 }: { heat: number; max?: number } = $props();

	// A fixed scatter rather than a random one, so flames already in the air never jump when the count changes.
	const scatter = (i: number) => ({
		left: 3 + ((i * 37) % 90),
		size: 15 + ((i * 7) % 5) * 4,
		seconds: 2.6 + ((i * 3) % 4) * 0.4,
		delay: ((i * 11) % 30) / 10
	});
	const flames = $derived(Array.from({ length: Math.ceil(heat * max) }, (_, i) => scatter(i)));
</script>

<div class="flames" style:--heat={heat} aria-hidden="true">
	{#each flames as f, i (i)}
		<span style:left="{f.left}%" style:animation-duration="{f.seconds}s" style:animation-delay="{f.delay}s">
			<Flame size={f.size} />
		</span>
	{/each}
</div>

<style>
	.flames {
		position: absolute;
		inset: 0;
		z-index: -1;
		overflow: hidden;
		border-radius: inherit;
		container-type: size;
		pointer-events: none;
		color: var(--accent);
		opacity: calc(0.3 + var(--heat) * 0.3);
		transition: opacity 0.4s;
	}
	span {
		position: absolute;
		top: 100%;
		opacity: 0;
		animation: rise linear infinite;
	}
	span :global(svg) {
		transform: scale(calc(0.8 + var(--heat) * 0.9));
		transition: transform 0.4s;
	}
	@keyframes rise {
		15% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			transform: translateY(-100cqh) rotate(8deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.flames {
			display: none;
		}
	}
</style>
