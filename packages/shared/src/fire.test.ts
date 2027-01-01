import { describe, expect, test } from 'bun:test';
import { heat } from './fire';
import type { Guest, QueueItem } from './types';

const guest = (id: string, extra: Partial<Guest> = {}): Guest => ({
	id,
	nickname: id,
	role: 'guest',
	connected: true,
	joinedAt: 0,
	lastAddedAt: null,
	...extra
});
const song = (...firedBy: string[]) =>
	({ id: 's', addedBy: 'ana', upvotes: Object.fromEntries(firedBy.map((id) => [id, 1])) }) as unknown as QueueItem;
const room = (n: number) => ['ana', ...Array.from({ length: n }, (_, i) => `g${i}`)].map((id) => guest(id));

describe('heat', () => {
	test('is relative to the room, leaving out whoever added the song', () => {
		expect(heat(song(), room(5))).toBe(0);
		expect(heat(song('g0', 'g1'), room(5))).toBe(0.5);
		expect(heat(song('g0', 'g1'), room(10))).toBe(0.25);
	});

	test('tops out at 1 once most of the room gave fire, or when they have since left', () => {
		expect(heat(song('g0', 'g1', 'g2', 'g3'), room(5))).toBe(1);
		expect(heat(song('g0', 'g1'), room(0))).toBe(1);
	});

	test('only counts guests who are in and online as the room', () => {
		const away = [guest('off', { connected: false }), guest('lobby', { pending: true })];
		expect(heat(song('g0', 'g1'), [...room(5), ...away])).toBe(0.5);
	});
});
