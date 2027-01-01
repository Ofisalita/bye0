import type { Guest, QueueItem } from './types';

/** How many guests gave a song fire. */
export const fireCount = (item: QueueItem): number => Object.keys(item.upvotes).length;

/** Share of the room whose fire makes a song as hot as it gets; not quite everyone ever taps. */
const FULL_HEAT = 0.8;

/**
 * How hot a song looks, 0 to 1: its fire against how many people are here to give it. So four
 * fires blaze at a dinner for five and glow at a party of thirty.
 */
export function heat(item: QueueItem, guests: Guest[]): number {
	const room = guests.filter((g) => g.connected && !g.pending && g.id !== item.addedBy).length;
	return Math.min(1, fireCount(item) / Math.max(1, room * FULL_HEAT));
}
