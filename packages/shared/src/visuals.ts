/** The visualizers a Player can show. `bars` is drawn by the web app; the rest are MilkDrop presets there. */
export const VISUALS = [
	'bars',
	'sunset',
	'storm',
	'fata-morgana',
	'liquid-gold',
	'neon-mandala',
	'rings',
	'hurricane',
	'stained-glass',
	'jelly',
	'fractal',
	'electricity',
	'speed',
	'amber',
	'ghost-city',
	'bubbles',
	'mosaic'
] as const;
export type VisualId = (typeof VISUALS)[number];
