<script lang="ts">
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import QRCode from 'qrcode';
	import { fireCount, heat } from '@bye0/shared';
	import Emotes from '#lib/Emotes.svelte';
	import Flame from '#lib/Flame.svelte';
	import Flames from '#lib/Flames.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { PartyClient } from '#lib/party.svelte.ts';
	import Visualizer from '#lib/Visualizer.svelte';
	import { canHearTab, hearTab } from '#lib/visualizer.ts';
	import { loadYouTube } from '#lib/youtube.ts';

	const HEARTBEAT_MS = 2_000;
	const LAYOUT_KEY = 'bye0.playerLayout';

	// Own connection: closing this view is what releases the Player role.
	const party = new PartyClient();
	if (!party.resume()) goto(resolve('/'));

	let frame = $state<HTMLDivElement>();
	let player = $state<YT.Player>();
	/** Set by the tap that iOS needs before any audio. */
	let tapped = $state(false);
	let qr = $state('');
	/** `${itemId}:${candidateIndex}` of what the iframe was last told to load. */
	let loaded = '';
	/** `video`: big video with a side rail. `queue`: small video, big queue. Kept per device. */
	let layout = $state<'video' | 'queue'>(localStorage.getItem(LAYOUT_KEY) === 'queue' ? 'queue' : 'video');

	let visual = $state(false);
	/** This tab's own sound, for the visualizer, where the browser lets it be heard. Not kept: it asks again every time. */
	let sound = $state.raw<MediaStream | null>(null);
	let visualError = $state('');
	const hearsTab = canHearTab();
	/** Whether YouTube is playing right now. */
	let playing = $state(false);

	const s = $derived(party.state);
	const np = $derived(s?.nowPlaying ?? null);
	const allowed = $derived(party.me !== undefined && party.me.role !== 'guest');
	// Another device may take over; then this one goes back to the start button.
	const active = $derived(tapped && s?.playerId === party.you);
	const joinUrl = $derived(s ? `${location.origin}/?code=${s.code}` : '');

	$effect(() => {
		if (joinUrl) QRCode.toDataURL(joinUrl, { margin: 1, width: 320 }).then((url) => (qr = url));
	});

	$effect(() => {
		if (!player) return;
		if (!active || !np) {
			loaded = '';
			player.stopVideo();
			return;
		}
		const key = `${np.item.id}:${np.item.candidateIndex}`;
		if (key === loaded) return;
		loaded = key;
		// Non-zero when taking over from a player that dropped mid-song.
		const elapsed = np.paused ? 0 : Date.now() + party.clockOffset - np.positionAt;
		player.loadVideoById({
			videoId: np.item.candidates[np.item.candidateIndex]!.videoId,
			startSeconds: Math.max(0, (np.positionMs + elapsed) / 1000)
		});
	});

	const heartbeat = setInterval(() => {
		const item = party.state?.nowPlaying?.item;
		if (!active || !player || !item || `${item.id}:${item.candidateIndex}` !== loaded) return;
		const state = player.getPlayerState();
		// The song may have ended while the connection was down and the first `player.ended` got lost.
		// The server ignores repeats once it has moved on.
		if (state === YT.PlayerState.ENDED) return party.send({ t: 'player.ended', itemId: item.id });
		if (state !== YT.PlayerState.PLAYING && state !== YT.PlayerState.PAUSED) return;
		party.send({
			t: 'player.heartbeat',
			itemId: item.id,
			positionMs: Math.round(player.getCurrentTime() * 1000),
			paused: state === YT.PlayerState.PAUSED
		});
	}, HEARTBEAT_MS);

	let wakeLock: WakeLockSentinel | undefined;
	async function keepAwake() {
		if (document.visibilityState !== 'visible' || !tapped) return;
		wakeLock = await navigator.wakeLock?.request('screen').catch(() => undefined);
	}
	// The browser drops the lock whenever the tab is hidden.
	document.addEventListener('visibilitychange', keepAwake);

	onDestroy(() => {
		stopVisual();
		clearInterval(heartbeat);
		document.removeEventListener('visibilitychange', keepAwake);
		wakeLock?.release();
		player?.destroy();
		party.close();
	});

	function switchLayout() {
		layout = layout === 'video' ? 'queue' : 'video';
		localStorage.setItem(LAYOUT_KEY, layout);
	}

	async function startVisual() {
		visualError = '';
		if (!hearsTab) return void (visual = true);
		const heard = await hearTab();
		if (!heard) return void (visualError = m.visual_no_sound());
		sound = heard;
		visual = true;
		// From the browser's own "stop sharing".
		heard.getAudioTracks()[0]!.addEventListener('ended', stopVisual);
	}
	function stopVisual() {
		sound?.getTracks().forEach((t) => t.stop());
		sound = null;
		visual = false;
	}

	async function start() {
		tapped = true;
		party.asPlayer = true;
		party.send({ t: 'player.claim' });
		if (party.isHost && !s?.started) party.send({ t: 'start' });
		keepAwake();
		if (player) return;
		const yt = await loadYouTube();
		new yt.Player(frame!, {
			width: '100%',
			height: '100%',
			playerVars: { playsinline: 1, rel: 0 },
			events: {
				onReady: (e) => (player = e.target),
				onStateChange: (e) => {
					playing = e.data === yt.PlayerState.PLAYING;
					const item = party.state?.nowPlaying?.item;
					if (e.data === yt.PlayerState.ENDED && item) party.send({ t: 'player.ended', itemId: item.id });
				},
				onError: (e) => {
					const item = party.state?.nowPlaying?.item;
					if (item) party.send({ t: 'player.error', itemId: item.id, code: e.data });
				}
			}
		});
	}
</script>

{#if party.status === 'ended'}
	<main class="page">
		<p>{m.party_ended()}</p>
		<a href={resolve('/')}>{m.back_home()}</a>
	</main>
{:else if !s}
	<main class="page"><p class="dim">{m.connecting()}</p></main>
{:else}
	<main class="stage" class:queue={!visual && layout === 'queue'} class:visual>
		<!-- Nothing may be drawn over the video (YouTube's Required Minimum Functionality). -->
		<div class="video">
			<div class="frame" class:hidden={!active}><div bind:this={frame}></div></div>
			{#if !active}
				<div class="start">
					{#if allowed}
						<button class="primary" onclick={start}>{m.player_start()}</button>
						<p class="dim">{m.player_start_hint()}</p>
					{:else}
						<p>{m.player_not_allowed()}</p>
					{/if}
					<a href={resolve('/party')}>{m.back_to_party()}</a>
				</div>
			{/if}
		</div>

		<!-- Beside the video, never over it. -->
		<div class="fire"><Flames heat={np ? heat(np.item, s.guests) : 0} max={36} /></div>
		<div class="air"><Emotes {party} /></div>
		{#if visual}
			<div class="visualizer">
				<Visualizer
					{sound}
					{playing}
					chosen={s.settings.visual}
					song={np?.item.id ?? ''}
					onfail={() => {
						stopVisual();
						visualError = m.visual_failed();
					}}
				/>
			</div>
		{/if}

		<section class="now">
			{#if party.status === 'connecting'}
				<p class="dim" role="status">{m.reconnecting()}</p>
			{/if}
			<h2>{m.now_playing()}</h2>
			{#if np}
				<p><strong>{np.item.title}</strong></p>
				<p class="dim">{[np.item.returned ? m.came_back() : '', np.item.artists.join(', ')].filter(Boolean).join(' · ')}</p>
				{#if fireCount(np.item)}
					<p class="count" aria-label={m.fire_count({ count: fireCount(np.item) })}><Flame size="1em" />{fireCount(np.item)}</p>
				{/if}
			{:else}
				<p class="dim">{m.nothing_playing()}</p>
			{/if}
		</section>

		<section class="next">
			<h2>{m.up_next()}</h2>
			{#each s.queue as item (item.id)}
				<div class="song">
					<p class="ellipsis">
						{item.title}
						<span class="dim">{item.artists.join(', ')}</span>
					</p>
					{#if fireCount(item)}
						<p class="count" aria-label={m.fire_count({ count: fireCount(item) })}><Flame size="0.8em" />{fireCount(item)}</p>
					{/if}
				</div>
			{:else}
				{#if s.comeback}
					<p class="dim">{m.comeback_hint()}</p>
					<div class="song comeback">
						<p class="ellipsis">
							{s.comeback.title}
							<span class="dim">{s.comeback.artists.join(', ')}</span>
						</p>
						<p class="count" aria-label={m.fire_count({ count: s.comeback.fires })}><Flame size="0.8em" />{s.comeback.fires}</p>
					</div>
				{:else}
					<p class="dim">{m.queue_empty()}</p>
				{/if}
			{/each}
		</section>

		<section class="join">
			{#if qr}<img src={qr} alt={joinUrl} />{/if}
			<div>
				<p class="dim">{m.player_join({ host: location.host })}</p>
				<p class="code">{s.code}</p>
			</div>
			<div class="layout">
				{#if visual}
					<button class="small" onclick={stopVisual}>{m.visual_stop()}</button>
				{:else}
					<button class="small switch" onclick={switchLayout}>
						{layout === 'video' ? m.player_layout_queue() : m.player_layout_video()}
					</button>
					{#if active}
						<button class="small" onclick={startVisual}>{m.visual_start()}</button>
					{/if}
				{/if}
				{#if visual && !sound}<p class="dim">{m.visual_own_beat()}</p>{/if}
				{#if visualError}<p class="dim" role="status">{visualError}</p>{/if}
			</div>
		</section>
	</main>
{/if}

<style>
	.stage {
		display: grid;
		grid-template:
			'video now' auto
			'video next' minmax(0, 1fr)
			'video join' auto / minmax(0, 1fr) 340px;
		height: 100dvh;
		background: var(--surface);
		isolation: isolate;
	}
	.video {
		grid-area: video;
		position: relative;
		background: #000;
		min-height: 200px;
	}
	.frame {
		position: absolute;
		inset: 0;
	}
	.frame.hidden {
		visibility: hidden;
	}
	.frame :global(iframe) {
		display: block;
		width: 100%;
		height: 100%;
		border: 0;
	}
	.start {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: var(--gap);
		padding: 16px;
		text-align: center;
	}
	section {
		display: grid;
		gap: 6px;
		min-width: 0;
		padding: 12px 20px;
	}
	.fire {
		position: relative;
		grid-area: now-start / now-start / next-end / next-end;
	}
	/* Over the songs, never the video. */
	.air {
		position: relative;
		grid-area: now-start / now-start / next-end / next-end;
		pointer-events: none;
		z-index: 1;
	}
	.visualizer {
		grid-area: visual;
		position: relative;
		background: #000;
	}
	.comeback {
		padding: 8px 10px;
		border: 1.5px dashed color-mix(in srgb, var(--text-dim) 60%, transparent);
		border-radius: 10px;
	}
	.count {
		display: flex;
		align-items: center;
		gap: 4px;
		font-weight: 700;
		color: var(--accent);
	}
	.now {
		grid-area: now;
		padding-top: 20px;
	}
	.now .count {
		gap: 8px;
		font-size: 2.1rem;
		line-height: 1;
	}
	.song {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--gap);
	}
	.next {
		grid-area: next;
		align-content: start;
		overflow-y: auto;
	}
	.join {
		grid-area: join;
		grid-template-columns: 120px 1fr;
		align-items: center;
		gap: var(--gap);
		padding-bottom: 20px;
	}
	.join img {
		width: 120px;
		border-radius: 8px;
	}
	.code {
		font-size: 2rem;
		font-weight: 700;
		letter-spacing: 0.2em;
	}
	.layout {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		grid-column: 1 / -1;
	}
	.layout button {
		flex: 1;
	}
	.layout p {
		flex-basis: 100%;
	}

	/* Small video, big queue. */
	@media (orientation: landscape) {
		.stage.queue {
			/* 360px keeps a 16:9 video above the 200px YouTube asks for. */
			grid-template:
				'video next' auto
				'now next' auto
				'join next' minmax(0, 1fr) / minmax(360px, 30%) minmax(0, 1fr);
		}
		.queue .video {
			aspect-ratio: 16 / 9;
		}
		.queue .next {
			gap: 20px;
			padding: 32px 40px;
			font-size: 2rem;
			line-height: 1.2;
		}
		/* Paints the big list's background, so the flames can rise between it and the songs. */
		.queue .fire {
			grid-area: next;
			z-index: -2;
			background: var(--bg);
		}
		.queue .air {
			grid-area: next;
		}
		.queue .next .dim {
			display: block;
			font-size: 1.2rem;
		}
		.queue .join {
			align-self: end;
		}
		/* Small video, and the rest of the screen for the visualizer. */
		.stage.visual {
			grid-template:
				'video visual' auto
				'now visual' auto
				'next visual' minmax(0, 1fr)
				'join visual' auto / minmax(360px, 32.8%) minmax(0, 1fr);
		}
		.visual .video {
			aspect-ratio: 16 / 9;
		}
	}

	/* One stacked layout, whichever is picked. */
	@media (orientation: portrait) {
		.stage {
			grid-template:
				'video' auto
				'now' auto
				'next' minmax(0, 1fr)
				'join' auto / minmax(0, 1fr);
		}
		.video {
			aspect-ratio: 16 / 9;
			/* Or the 200px minimum would make it wider than a small phone. */
			width: 100%;
		}
		.switch {
			display: none;
		}
		/* The visualizer takes the queue's place, down to the next song, and the join code's. */
		.stage.visual {
			grid-template:
				'video' auto
				'now' auto
				'visual' minmax(0, 1fr)
				'next' auto
				'join' auto / minmax(0, 1fr);
		}
		.visual .song ~ .song,
		.visual .join > :not(.layout) {
			display: none;
		}
	}

	/* A phone on its side, or a small one: no room for the queue next to the visualizer. */
	@media (orientation: landscape) and (max-height: 500px), (orientation: portrait) and (max-height: 600px) {
		.visual .next,
		.visual .join > :not(.layout) {
			display: none;
		}
	}
</style>
