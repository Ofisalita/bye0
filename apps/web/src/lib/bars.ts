import type { Pulse } from '#lib/pulse.ts';

const BANDS = 36;
const LOWEST_HZ = 45;
const HIGHEST_HZ = 9_000;
/** Everything is laid out on a canvas this tall, and scaled to the real one. */
const HEIGHT = 1080;
const FLOOR = HEIGHT * 0.74;
const MARGIN = 40;
const BLOCK = 17;
const PITCH = BLOCK + 5;
const ROWS = Math.floor((FLOOR - 70) / PITCH);
const REFLECTED = 9;
/** What counts as an empty bar, in dB, and how far above it a full one is. */
const QUIET_DB = -67;
const RANGE_DB = 50;
/** Music has less energy the higher it goes; this evens the bars out. */
const TILT_DB = 0.35;

/** Pink at the bottom, orange at the top. */
const color = (height: number) =>
	height < 0.55
		? `hsl(${342 + height * 20} 100% ${52 + height * 24}%)`
		: `hsl(${353 + (height - 0.55) * 100} 100% ${65 + (height - 0.55) * 16}%)`;
const COLORS = Array.from({ length: ROWS }, (_, row) => color(row / ROWS));

/** Returns how full each bar should be right now, 0 to 1, from the sound in `source`. */
export function hearBars(source: AudioNode): () => number[] {
	const analyser = new AnalyserNode(source.context, { fftSize: 4096, smoothingTimeConstant: 0 });
	source.connect(analyser);
	const bins = new Float32Array(analyser.frequencyBinCount);
	const hzPerBin = source.context.sampleRate / analyser.fftSize;
	const edge = (i: number) => (LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ) ** ((i - 0.5) / (BANDS - 1))) / hzPerBin;
	const bars = Array.from({ length: BANDS }, (_, i) => {
		const from = Math.round(edge(i));
		return { from, to: Math.max(from + 1, Math.round(edge(i + 1))) };
	});
	return () => {
		analyser.getFloatFrequencyData(bins);
		return bars.map((bar, i) => {
			const db = Math.max(...bins.subarray(bar.from, bar.to));
			return Math.max(0, Math.min(1, (db - QUIET_DB + i * TILT_DB) / RANGE_DB));
		});
	};
}

/** The same, from a made-up beat. */
export const pulseBars = (pulse: Pulse) => (): number[] => Array.from({ length: BANDS }, (_, i) => pulse.level(i, BANDS));

/** The classic spectrum bars: blocks, caps that hang before they drop, and a floor that reflects them. */
export function createBars(canvas: HTMLCanvasElement, targets: () => number[]): (seconds: number) => void {
	const ctx = canvas.getContext('2d')!;
	const bars = Array.from({ length: BANDS }, () => ({ level: 0, cap: 0, fall: 0 }));
	let bass = 0;

	return (seconds) => {
		const dt = Math.min(0.05, seconds);
		const now = targets();
		bars.forEach((bar, i) => {
			const target = now[i]!;
			bar.level = target > bar.level ? bar.level + (target - bar.level) * Math.min(1, dt * 32) : Math.max(target, bar.level - dt * 1.5);
			if (bar.level >= bar.cap) {
				bar.cap = bar.level;
				bar.fall = -0.25;
			} else {
				bar.fall += dt * 1.7;
				bar.cap = Math.max(bar.level, bar.cap - Math.max(0, bar.fall) * dt);
			}
		});
		const low = bars.slice(0, 4).reduce((sum, bar) => sum + bar.level, 0) / 4;
		bass += (low - bass) * Math.min(1, dt * 14);

		const scale = canvas.height / HEIGHT;
		const width = canvas.width / scale;
		ctx.setTransform(scale, 0, 0, scale, 0, 0);
		ctx.globalAlpha = 1;
		ctx.fillStyle = '#0b0c11';
		ctx.fillRect(0, 0, width, HEIGHT);
		const glow = ctx.createRadialGradient(width / 2, FLOOR, 0, width / 2, FLOOR, width * 0.7);
		glow.addColorStop(0, `rgb(255 92 138 / ${0.08 + bass * 0.3})`);
		glow.addColorStop(1, 'rgb(255 92 138 / 0)');
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, width, HEIGHT);

		const step = (width - MARGIN * 2) / BANDS;
		const block = (x: number, y: number, height: number, radius: number) => {
			ctx.beginPath();
			ctx.roundRect(x, y, step * 0.74, height, radius);
			ctx.fill();
		};
		bars.forEach((bar, i) => {
			const x = MARGIN + i * step;
			const lit = Math.round(bar.level * ROWS);
			for (let row = 0; row < ROWS; row++) {
				ctx.globalAlpha = row < lit ? 1 : 0.05;
				ctx.fillStyle = row < lit ? COLORS[row]! : '#fff';
				block(x, FLOOR - (row + 1) * PITCH, BLOCK, 4);
				if (row < lit && row < REFLECTED) {
					ctx.globalAlpha = 0.34 * (1 - row / REFLECTED);
					block(x, FLOOR + 12 + row * PITCH, BLOCK, 4);
				}
			}
			const cap = Math.round(bar.cap * ROWS);
			if (!cap) return;
			ctx.globalAlpha = 1;
			ctx.fillStyle = '#fff';
			block(x, FLOOR - cap * PITCH - 8, 7, 3);
		});
	};
}
