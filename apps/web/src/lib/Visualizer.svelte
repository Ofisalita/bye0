<!-- Draws the music it hears in `sound`, or a made-up beat when there is none to hear. -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { VISUALS, type VisualId } from '@bye0/shared';
	import { createPulse } from '#lib/pulse.ts';
	import { startVisualizer, type Visualizer } from '#lib/visualizer.ts';

	/** `chosen`: the one to show; without it, every new `song` brings a different one. */
	let {
		sound,
		playing,
		chosen,
		song,
		onfail
	}: { sound: MediaStream | null; playing: boolean; chosen: VisualId | null; song: string; onfail: () => void } = $props();

	const pulse = createPulse();
	$effect(() => pulse.restart(song));

	let canvas: HTMLCanvasElement;
	let flat: HTMLCanvasElement;
	let visualizer = $state.raw<Visualizer>();
	let gone = false;
	let shown: VisualId | null = null;
	let shownFor: string | null = null;

	onMount(async () => {
		try {
			const started = await startVisualizer(canvas, flat, sound, pulse, () => playing);
			if (gone) started.destroy();
			else visualizer = started;
		} catch (err) {
			console.error('visualizer failed:', err);
			if (!gone) onfail();
		}
	});
	onDestroy(() => {
		gone = true;
		visualizer?.destroy();
	});

	$effect(() => {
		if (!visualizer) return;
		let next = chosen ?? shown;
		if (!chosen && (shownFor !== song || !next)) {
			const others = VISUALS.filter((id) => id !== shown);
			next = others[Math.floor(Math.random() * others.length)]!;
		}
		shownFor = song;
		if (!next || next === shown) return;
		shown = next;
		visualizer.show(next);
	});
</script>

<canvas bind:this={canvas} aria-hidden="true"></canvas>
<canvas bind:this={flat} aria-hidden="true" hidden></canvas>

<style>
	canvas {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
	}
</style>
