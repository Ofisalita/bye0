<!-- Tells whoever added a song that it just got fire. -->
<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import type { GuestId, QueueItem } from '@bye0/shared';
	import Flame from '#lib/Flame.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { party } from '#lib/party.svelte.ts';

	const SHOWN_MS = 5_000;

	let news = $state<{ item: QueueItem; from: GuestId[] } | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** Fire already told about, or given before this page opened. Taking it back and giving it again isn't news. */
	let seen: Set<string> | null = null;

	$effect(() => {
		const s = party.state;
		if (!s) return;
		const mine = [...(s.nowPlaying ? [s.nowPlaying.item] : []), ...s.queue].filter((i) => i.addedBy === party.you);
		const known = seen;
		seen = new Set(known);
		for (const item of mine) {
			const fresh = Object.keys(item.upvotes).filter((id) => !known?.has(`${item.id}:${id}`));
			for (const id of fresh) seen.add(`${item.id}:${id}`);
			if (known && fresh.length) untrack(() => show(item, fresh));
		}
	});

	/** Several at once become one banner. */
	function show(item: QueueItem, fresh: GuestId[]) {
		news = { item, from: news?.item.id === item.id ? [...news.from, ...fresh] : fresh };
		clearTimeout(timer);
		timer = setTimeout(() => (news = null), SHOWN_MS);
	}
	onDestroy(() => clearTimeout(timer));

	const text = $derived.by(() => {
		if (!news) return '';
		const { title } = news.item;
		const names = news.from.flatMap((id) => party.state?.guests.find((g) => g.id === id)?.nickname ?? []);
		const [name, other] = names;
		if (!party.state?.settings.showAttribution || !name) return m.got_fire_anonymous({ title });
		if (!other) return m.got_fire({ name, title });
		if (names.length === 2) return m.got_fire_two({ name, other, title });
		return m.got_fire_many({ name, n: names.length - 1, title });
	});
</script>

{#if news}
	<p class="toast fire" role="status"><Flame size={24} /><span>{text}</span></p>
{/if}

<style>
	.fire {
		top: 16px;
		bottom: auto;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: var(--gap);
		background: var(--accent);
		overflow-wrap: anywhere;
	}
	@media (prefers-reduced-motion: no-preference) {
		.fire {
			animation: drop 0.25s ease-out;
		}
	}
	@keyframes drop {
		from {
			opacity: 0;
			transform: translateY(-100%);
		}
	}
</style>
