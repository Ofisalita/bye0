import type { VisualId } from './visuals';

export type GuestId = string;
export type Role = 'host' | 'cohost' | 'guest';

export interface Guest {
	id: GuestId;
	nickname: string;
	role: Role;
	connected: boolean;
	joinedAt: number;
	/** When one of this guest's songs last made it into the queue; drives the add cooldown. */
	lastAddedAt: number | null;
	/** Waiting in the lobby for the host to let them in. */
	pending?: boolean;
}

/** A playable YouTube video, as returned by the matching service. */
export interface Candidate {
	videoId: string;
	title: string;
	channel: string;
	/** 0 when unknown. */
	durationMs: number;
	kind?: string;
	confidence?: number;
	thumbnailUrl?: string;
}

export interface QueueItem {
	id: string;
	/** Empty for a song that came back on its own (`returned`): it's nobody's. */
	addedBy: GuestId;
	addedAt: number;
	/** Its place in add order: a per-party counter. Two songs that swap places trade these. */
	slot: number;
	title: string;
	artists: string[];
	durationMs: number;
	/** Ranked; the player falls through them on embed errors. */
	candidates: Candidate[];
	candidateIndex: number;
	/** Set when someone with the right to do so moved it to the front. */
	bumpedAt?: number;
	/**
	 * Set on an album/playlist song that hasn't been looked up yet: the link to resolve once it
	 * nears the front. Until then `candidates` is empty and it can't play.
	 */
	source?: string;
	/** Who gave it fire, and when. Guests can under any ordering; only some move songs by it. */
	upvotes: Record<GuestId, number>;
	/**
	 * Set when the matching service wasn't sure of the match: until then (server time) whoever
	 * added it can pick one of the top candidates. Cleared once someone picks.
	 */
	confirmBy?: number;
	/** Nobody added it this time: the queue was empty, and it came back for the fire it got before. */
	returned?: true;
}

export interface NowPlaying {
	item: QueueItem;
	/** Last position reported by the player, and the server time it was reported at. */
	positionMs: number;
	positionAt: number;
	paused: boolean;
	skipVotes: GuestId[];
}

export interface PartySettings {
	ordering: string;
	governance: string;
	/** Democracy: fraction of the guests needed to skip (0–1]. */
	skipThreshold: number;
	/** Democracy: guests who are offline right now still count toward that fraction. */
	skipCountsOffline: boolean;
	showAttribution: boolean;
	maxDurationMs: number | null;
	maxQueuedPerGuest: number | null;
	/** Minimum time between two songs from the same guest. */
	addCooldownMs: number | null;
	/** For pasted YouTube music videos, play the official audio upload instead (nidol D7). */
	preferAudio: boolean;
	/** New guests wait in a lobby until the host lets them in. */
	approveJoins: boolean;
	/** No new guests; anyone already in can still come back. */
	locked: boolean;
	/** Locks the party this long after it was created. */
	autoLockMs: number | null;
	/** New guests must come from the host's network (same public IPv4, or IPv6 /64). */
	sameNetwork: boolean;
	/** Album and playlist links add all their songs (up to the per-guest limit). */
	allowCollections: boolean;
	/** When the queue runs dry, bring back songs that got fire. */
	autoPick: boolean;
	/** The visualizer the Player shows when it has them on; null changes it with every song. */
	visual: VisualId | null;
}

/** What strategies get to look at. */
export interface PartyContext {
	guests: Guest[];
	settings: PartySettings;
	nowPlaying: NowPlaying | null;
	/** When each guest last had one of their songs start playing. */
	lastPlayedAt: Record<GuestId, number>;
	now: number;
}

/** A song found by name; adding it means adding its `url`. */
export interface SearchResult {
	title: string;
	artists: string[];
	/** 0 when unknown. */
	durationMs: number;
	artworkUrl?: string;
	url: string;
}

/** What every client receives. */
export interface PartyState {
	id: string;
	code: string;
	createdAt: number;
	started: boolean;
	guests: Guest[];
	/** Already in play order. */
	queue: QueueItem[];
	nowPlaying: NowPlaying | null;
	/** What comes back after this song if nobody adds another. */
	comeback: { title: string; artists: string[]; fires: number } | null;
	settings: PartySettings;
	/** Guest whose device runs the Player view, if any. */
	playerId: GuestId | null;
	serverNow: number;
}

export const DEFAULT_SETTINGS: PartySettings = {
	ordering: 'round-robin',
	governance: 'full-democracy',
	skipThreshold: 0.5,
	skipCountsOffline: false,
	showAttribution: true,
	maxDurationMs: 10 * 60_000,
	maxQueuedPerGuest: null,
	addCooldownMs: null,
	preferAudio: false,
	approveJoins: false,
	locked: false,
	autoLockMs: null,
	sameNetwork: false,
	allowCollections: false,
	autoPick: true,
	visual: null
};

/** Whether new guests are kept out: locked by hand, or the auto-lock time has come. */
export const isLocked = (settings: PartySettings, createdAt: number, now: number): boolean =>
	settings.locked || (settings.autoLockMs !== null && now - createdAt >= settings.autoLockMs);

export interface Preset {
	id: string;
	settings: Partial<PartySettings>;
}

// Only presets whose strategies exist are listed; SPEC §4 has the full set.
export const PRESETS: Preset[] = [
	{ id: 'chill-dinner', settings: { ordering: 'fifo', governance: 'dictatorship' } },
	{ id: 'house-party', settings: { ordering: 'round-robin', governance: 'full-democracy' } },
	{ id: 'chaos', settings: { ordering: 'shuffle', governance: 'anarchy' } }
];
