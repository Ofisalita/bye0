import type { Candidate, GuestId } from './types';

/** A song that played and got fire, so it may come back when the queue runs dry. */
export interface PlayedSong {
	title: string;
	artists: string[];
	durationMs: number;
	/** From the one that played on. */
	candidates: Candidate[];
	/** Each guest's latest fire, over every time it played. */
	upvotes: Record<GuestId, number>;
	endedAt: number;
}

/** A fire is worth half as much every time this long passes. */
export const COMEBACK_HALF_LIFE_MS = 45 * 60_000;
/** How long a song rests before it can come back. */
export const COMEBACK_REST_MS = 60 * 60_000;

/** The rested song with the most fire, recent fire counting more. */
export function pickComeback(played: Iterable<PlayedSong>, maxDurationMs: number | null, now: number): PlayedSong | null {
	let best: PlayedSong | null = null;
	let most = 0;
	for (const song of played) {
		if (now - song.endedAt < COMEBACK_REST_MS) continue;
		if (maxDurationMs !== null && song.durationMs > maxDurationMs) continue;
		const fire = Object.values(song.upvotes).reduce((sum, at) => sum + 0.5 ** ((now - at) / COMEBACK_HALF_LIFE_MS), 0);
		if (fire > most) [best, most] = [song, fire];
	}
	return best;
}
