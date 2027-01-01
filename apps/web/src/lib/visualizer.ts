import type { VisualId } from '@bye0/shared';
import { createBars, hearBars, pulseBars } from '#lib/bars.ts';
import type { Pulse } from '#lib/pulse.ts';

/** The MilkDrop preset behind each visualizer, by its author's name for it. */
const PRESETS: Record<Exclude<VisualId, 'bars'>, string> = {
	sunset: 'martin - extreme heat',
	storm: 'martin - stormy sea (2010 update)',
	'fata-morgana': 'martin [shadow harlequins shape code] - fata morgana',
	'liquid-gold': 'Martin - liquid arrows',
	'neon-mandala': '_Mig_049',
	rings: 'martin - another kind of groove',
	hurricane: 'Aderrasi - Storm of the Eye (Thunder) - mash0000 - quasi pseudo meta concentrics',
	'stained-glass': 'Eo.S. + Zylot - skylight (Stained Glass Majesty mix)',
	jelly: 'flexi + fishbrain - neon mindblob grafitti',
	fractal: 'Rovastar + Loadus + Geiss - FractalDrop (Triple Mix)',
	electricity: 'martin, flexi, fishbrain + sto - enterstate [random mashup]',
	speed: 'Martin - charisma',
	amber: 'martin - angel flight',
	'ghost-city': 'martin - ghost city',
	bubbles: '$$$ Royal - Mashup (431)',
	mosaic: 'An AdamFX n Martin Infusion 2 flexi - Why The Sky Looks Diffrent Today - AdamFx n Martin Infusion - Tack Tile Disfunction B'
};
const BLEND_SECONDS = 2.7;
/** Sharp enough for a TV, and a laptop can still keep up. */
const MAX_WIDTH = 1280;

/**
 * Whether this browser can let a page hear its own tab, YouTube's frame included. Only Chrome and
 * its relatives on a computer do, and they're also the only ones with `userAgentData`.
 */
export const canHearTab = (): boolean => {
	const ua = (navigator as Navigator & { userAgentData?: { mobile: boolean } }).userAgentData;
	return ua?.mobile === false && 'getDisplayMedia' in (navigator.mediaDevices ?? {});
};

/** Asks to share this tab, and keeps only its sound. Needs a click. Null if refused, or shared without sound. */
export async function hearTab(): Promise<MediaStream | null> {
	const options = {
		video: true,
		audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
		preferCurrentTab: true,
		selfBrowserSurface: 'include'
	};
	const stream = await navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions).catch(() => null);
	if (!stream) return null;
	for (const track of stream.getVideoTracks()) track.stop();
	const audio = stream.getAudioTracks();
	return audio.length ? new MediaStream(audio) : null;
}

/** Both packages are old UMD builds, which bundlers wrap in one `default` or two. */
const unwrap = (module: { default: object }): object =>
	'default' in module.default ? (module.default.default as object) : module.default;

export interface Visualizer {
	show(id: VisualId): void;
	destroy(): void;
}

/**
 * Draws the music in `sound`, or else the made-up beat in `pulse`, at whatever size the canvases
 * have: presets on `canvas`, bars on `flat`, since a canvas can't switch between 3D and 2D.
 * `playing` only matters to the pulse. Throws without WebGL 2.
 */
export async function startVisualizer(
	canvas: HTMLCanvasElement,
	flat: HTMLCanvasElement,
	sound: MediaStream | null,
	pulse: Pulse,
	playing: () => boolean
): Promise<Visualizer> {
	// Close to a megabyte, so only for the screens that use it.
	const [butterchurn, presets] = (await Promise.all([import('butterchurn'), import('butterchurn-presets')])).map(unwrap) as [
		typeof import('butterchurn').default,
		typeof import('butterchurn-presets').default
	];
	const all = presets.getPresets();
	const audio = sound && new AudioContext();
	const size = () => {
		const scale = Math.min(1, MAX_WIDTH / (canvas.clientWidth || 1));
		return [Math.max(1, Math.round(canvas.clientWidth * scale)), Math.max(1, Math.round(canvas.clientHeight * scale))] as const;
	};
	const resize = () => {
		const [width, height] = size();
		for (const c of [canvas, flat]) {
			c.width = width;
			c.height = height;
		}
		engine?.setRendererSize(width, height);
	};
	let engine: ReturnType<typeof butterchurn.createVisualizer> | undefined;
	resize();
	try {
		engine = butterchurn.createVisualizer(audio, canvas, { width: canvas.width, height: canvas.height, pixelRatio: 1 });
	} catch (err) {
		audio?.close();
		throw err;
	}
	const running = engine;
	let targets = pulseBars(pulse);
	if (audio) {
		const source = audio.createMediaStreamSource(sound);
		running.connectAudio(source);
		targets = hearBars(source);
	}
	const drawBars = createBars(flat, targets);
	const observer = new ResizeObserver(resize);
	observer.observe(canvas);
	let first = true;
	let barsOn = false;
	let last = performance.now();
	/** A preset picked during a pause still has to blend in. */
	let blendedAt = 0;
	let frame = 0;
	const draw = () => {
		const now = performance.now();
		const seconds = (now - last) / 1000;
		// Capped, so a tab that was hidden doesn't jump ahead.
		if (!audio) pulse.advance(Math.min(0.05, seconds), playing());
		if (barsOn) drawBars(seconds);
		else if (!first && audio) running.render();
		else if (!first && (!pulse.still || now < blendedAt)) {
			const wave = pulse.wave();
			running.render({ audioLevels: { timeByteArray: wave, timeByteArrayL: wave, timeByteArrayR: wave } });
		}
		last = now;
		frame = requestAnimationFrame(draw);
	};
	draw();
	return {
		show(id) {
			barsOn = id === 'bars';
			flat.hidden = !barsOn;
			if (id === 'bars') return;
			running.loadPreset(all[PRESETS[id]]!, first ? 0 : BLEND_SECONDS);
			blendedAt = performance.now() + BLEND_SECONDS * 1000 + 500;
			first = false;
		},
		destroy() {
			cancelAnimationFrame(frame);
			observer.disconnect();
			audio?.close();
		}
	};
}
