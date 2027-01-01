/**
 * A made-up beat, for browsers that can't hear the tab. It knows when the music plays, pauses and
 * changes, but not how it sounds. It makes numbers only: no Web Audio, so nothing can get in the way
 * of YouTube's sound.
 */
export interface Pulse {
	/** Moves time on. Winds down while nothing is `playing`. */
	advance(seconds: number, playing: boolean): void;
	/** A new song: another tempo, building up from quiet. */
	restart(song: string): void;
	/** How full bar `i` of `count` should be, 0 to 1. Bass first. */
	level(i: number, count: number): number;
	/** The next samples, as an AnalyserNode's `getByteTimeDomainData` would give them. */
	wave(): Uint8Array;
	/** Wound down: nothing moves any more. */
	readonly still: boolean;
}

/** What butterchurn takes. */
const SAMPLES = 1024;
const SAMPLE_RATE = 44_100;
const SLOWEST_BPM = 92;
const FASTEST_BPM = 128;

const fraction = (x: number) => x - Math.floor(x);
/** 1 at `center`, fading to 0 around it. */
const near = (x: number, center: number, width: number) => Math.exp(-(((x - center) / width) ** 2));
const noise = () => Math.random() * 2 - 1;

/** The same song always gets the same tempo. */
function tempo(song: string): number {
	let hash = 0;
	for (const char of song) hash = (hash * 31 + char.codePointAt(0)!) % 9973;
	return SLOWEST_BPM + (hash % (FASTEST_BPM - SLOWEST_BPM + 1));
}

export function createPulse(): Pulse {
	const samples = new Uint8Array(SAMPLES);
	let bpm = tempo('');
	let beat = 0;
	/** How fast time runs, 0 to 1, so a pause slows down instead of freezing. */
	let rate = 0;
	let energy = 0;
	let sinceStart = 0;

	const hits = () => ({
		kick: Math.exp(-6 * fraction(beat)),
		snare: Math.floor(beat) % 2 ? Math.exp(-8 * fraction(beat)) : 0,
		hat: Math.exp(-7 * fraction(beat * 2)),
		bass: 0.45 + 0.35 * Math.exp(-3 * fraction(beat * 2 + 0.5))
	});

	return {
		advance(seconds, playing) {
			sinceStart += seconds;
			rate += ((playing ? 1 : 0) - rate) * Math.min(1, seconds * 5);
			beat += (seconds * bpm * rate) / 60;
			const phrase = 0.8 + 0.2 * Math.sin((beat / 32) * 2 * Math.PI);
			const target = playing ? phrase * Math.min(1, 0.35 + sinceStart / 3) : 0;
			energy += (target - energy) * Math.min(1, seconds * 3);
		},
		restart(song) {
			bpm = tempo(song);
			beat = 0;
			sinceStart = 0;
			energy *= 0.2;
		},
		level(i, count) {
			const at = i / (count - 1);
			const { kick, snare, hat, bass } = hits();
			const wander = 0.3 + 0.16 * Math.sin(beat * 0.8 + i * 0.9) + 0.1 * Math.sin(beat * 1.7 + i * 2.3);
			const sum =
				near(at, 0.05, 0.13) * kick * 0.95 +
				near(at, 0.16, 0.14) * bass * 0.7 +
				near(at, 0.45, 0.3) * (wander + snare * 0.35) +
				near(at, 0.9, 0.25) * (hat * 0.45 + 0.08);
			return energy * Math.min(1, sum);
		},
		wave() {
			const { kick, snare, hat, bass } = hits();
			const start = beat * 0.7;
			for (let i = 0; i < SAMPLES; i++) {
				const t = start + i / SAMPLE_RATE;
				// 55, 110, 440 and 660 Hz, in radians a second.
				const sound =
					kick * 0.55 * Math.sin(t * 345) +
					bass * 0.22 * Math.sin(t * 690) +
					0.13 * Math.sin(t * 2_764 + Math.sin(beat)) +
					0.08 * Math.sin(t * 4_142) +
					(snare * 0.16 + hat * 0.08) * noise();
				samples[i] = 128 + Math.max(-127, Math.min(127, sound * energy * 127));
			}
			return samples;
		},
		get still() {
			return rate < 0.01 && energy < 0.01;
		}
	};
}
