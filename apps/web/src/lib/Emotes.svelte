<!-- Emotes floating up from the bottom of whatever this is placed in, with who sent them. -->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import type { PartyClient } from '#lib/party.svelte.ts';

	let { party }: { party: PartyClient } = $props();

	const SHOWN_MS = 3_200;
	/** A whole room tapping at once shouldn't bury the screen. */
	const MAX = 30;

	let shown = $state<{ id: number; emote: string; name: string; left: number }[]>([]);
	let next = 0;
	const timers = new Set<ReturnType<typeof setTimeout>>();

	$effect(() =>
		party.onEmote((emote, from) => {
			const id = next++;
			const s = party.state;
			const name = s?.settings.showAttribution ? (s.guests.find((g) => g.id === from)?.nickname ?? '') : '';
			shown = [...shown.slice(1 - MAX), { id, emote, name, left: Math.random() * 100 }];
			const timer = setTimeout(() => {
				timers.delete(timer);
				shown = shown.filter((e) => e.id !== id);
			}, SHOWN_MS);
			timers.add(timer);
		})
	);
	onDestroy(() => timers.forEach(clearTimeout));
</script>

<div class="air" aria-hidden="true">
	{#each shown as e (e.id)}
		<div class="lane" style:left="{e.left}%" style:transform="translateX(-{e.left}%)">
			<div class="emote">
				{e.emote}
				{#if e.name}<small class="ellipsis">{e.name}</small>{/if}
			</div>
		</div>
	{/each}
</div>

<style>
	.air {
		position: absolute;
		inset: 0 12px;
		z-index: 1;
		overflow: hidden;
		container-type: size;
		pointer-events: none;
	}
	.lane {
		position: absolute;
		bottom: 0;
	}
	.emote {
		display: grid;
		justify-items: center;
		font-size: 3.4rem;
		line-height: 1.15;
		animation: float 3.2s ease-out both;
	}
	small {
		max-width: 130px;
		padding: 2px 10px;
		border-radius: 12px;
		background: var(--surface-2);
		font-size: 0.95rem;
	}
	@keyframes float {
		0% {
			opacity: 0;
			transform: scale(0.3);
		}
		10% {
			opacity: 1;
			transform: scale(1.15);
		}
		16% {
			transform: none;
		}
		70% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			transform: translateY(-70cqh);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.emote {
			animation: none;
		}
	}
</style>
