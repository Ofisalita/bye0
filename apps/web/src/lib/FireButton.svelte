<!-- Gives a song fire, or takes it back. `big` is the square one for the song that's playing. -->
<script lang="ts">
	import { fireCount, type QueueItem } from '@bye0/shared';
	import Flame from '#lib/Flame.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { party } from '#lib/party.svelte.ts';

	let { item, big = false }: { item: QueueItem; big?: boolean } = $props();

	const count = $derived(fireCount(item));
	const own = $derived(item.addedBy === party.you);
	const given = $derived(party.you !== null && Object.hasOwn(item.upvotes, party.you));
	const text = $derived((own ? m.fire_count : given ? m.take_fire_back : m.give_fire)({ count }));
</script>

<button
	class:big
	class:small={!big}
	class:own
	class:lit={own && count > 0}
	aria-label={text}
	aria-pressed={own ? undefined : given}
	disabled={own}
	onclick={() => party.send({ t: 'upvote', itemId: item.id })}
>
	<Flame size={big ? 80 : 14} />
	<span class="count">{count}</span>
</button>

<style>
	button {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: center;
		gap: 5px;
		transition: background 0.2s;
	}
	button[aria-pressed='true'] {
		background: var(--accent);
		color: var(--accent-text);
	}
	.big {
		position: relative;
		width: 116px;
		height: 116px;
		padding: 0;
	}
	/* Low and to the left, to leave the corner to the number. */
	.big :global(svg) {
		margin: 12px 12px 0 0;
	}
	.big .count {
		position: absolute;
		top: 10px;
		right: 12px;
		font-size: 1.25rem;
		font-weight: 700;
		line-height: 1;
	}
	/* Your own song: nothing to press, but the fire it got should still shine. */
	.big.own {
		opacity: 1;
		background: none;
		color: var(--text-dim);
	}
	.big.lit {
		color: var(--accent);
	}
</style>
