<!-- Sends emotes to the Player's screen. Fire is for the song; these are just for fun. -->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import { EMOTE_GAP_MS, EMOTES, type Emote } from '@bye0/shared';
	import { m } from '#lib/paraglide/messages.js';
	import { party } from '#lib/party.svelte.ts';

	const SAID_MS = 1_500;

	let open = $state(false);
	let resting = $state(false);
	let sent = $state<Emote | null>(null);
	let rest: ReturnType<typeof setTimeout> | undefined;
	let said: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => {
		clearTimeout(rest);
		clearTimeout(said);
	});

	const watched = $derived(!!party.state?.playerId);
	const text = $derived(
		!watched ? m.no_player() : sent ? m.emote_sent({ emote: sent }) : party.state?.settings.showAttribution ? m.emote_hint() : m.emote_hint_anonymous()
	);

	function tap(emote: Emote) {
		if (resting || !party.send({ t: 'emote', emote })) return;
		resting = true;
		sent = emote;
		clearTimeout(said);
		// A little over the server's gap, so the network can't squeeze two taps too close together.
		rest = setTimeout(() => (resting = false), EMOTE_GAP_MS + 50);
		said = setTimeout(() => (sent = null), SAID_MS);
	}
</script>

<div class="dock">
	{#if open}
		<div class="tray" id="emotes">
			<p role="status">{text}</p>
			<div class="emotes">
				{#each EMOTES as emote (emote)}
					<button aria-label={m.emote_send({ emote })} disabled={!watched} onclick={() => tap(emote)}>{emote}</button>
				{/each}
			</div>
		</div>
	{/if}
	<button class="toggle" aria-expanded={open} aria-controls="emotes" onclick={() => (open = !open)}>
		{open ? m.close() : `${m.react()} 😂`}
	</button>
</div>

<style>
	.dock {
		position: fixed;
		left: 16px;
		right: 16px;
		bottom: calc(16px + env(safe-area-inset-bottom));
		display: grid;
		justify-items: end;
		gap: 8px;
		max-width: 528px;
		margin: 0 auto;
		/* The gaps around the buttons stay usable. */
		pointer-events: none;
	}
	.dock > * {
		pointer-events: auto;
	}
	.tray {
		display: grid;
		gap: 10px;
		width: 100%;
		max-width: 360px;
		padding: 12px;
		border-radius: 18px;
		background: var(--surface-2);
		box-shadow: 0 8px 40px #000;
		text-align: center;
	}
	.emotes {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 6px;
	}
	.emotes button {
		min-height: 56px;
		padding: 0;
		background: var(--surface);
		font-size: 1.75rem;
		touch-action: manipulation;
		transition: transform 0.1s;
	}
	.emotes button:active:enabled {
		transform: scale(0.88);
	}
	.toggle {
		min-height: 48px;
		border-radius: 24px;
		background: var(--text);
		color: var(--bg);
		font-weight: 600;
		box-shadow: 0 4px 20px #000a;
	}
</style>
