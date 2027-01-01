declare module 'butterchurn' {
	interface Engine {
		connectAudio(node: AudioNode): void;
		loadPreset(preset: object, blendSeconds: number): void;
		setRendererSize(width: number, height: number): void;
		/** `audioLevels` stands in for the connected audio: 1024 samples each, silence at 128. */
		render(options?: { audioLevels?: { timeByteArray: Uint8Array; timeByteArrayL: Uint8Array; timeByteArrayR: Uint8Array } }): void;
	}
	const butterchurn: {
		createVisualizer(
			audio: AudioContext | null,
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
