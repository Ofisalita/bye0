declare module 'butterchurn' {
	interface Engine {
		connectAudio(node: AudioNode): void;
		loadPreset(preset: object, blendSeconds: number): void;
		setRendererSize(width: number, height: number): void;
		render(): void;
	}
	const butterchurn: {
		createVisualizer(
			audio: AudioContext,
			canvas: HTMLCanvasElement,
			options: { width: number; height: number; pixelRatio?: number }
		): Engine;
	};
	export default butterchurn;
}

declare module 'butterchurn-presets' {
	const presets: { getPresets(): Record<string, object> };
	export default presets;
}
