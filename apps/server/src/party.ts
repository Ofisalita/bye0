import {
	CONFIRM_CHOICES,
	CONFIRM_MS,
	EMOTE_GAP_MS,
	EMOTES,
	DEFAULT_SETTINGS,
	GOVERNANCES,
	isLocked,
	NICKNAME_MAX,
	ORDERINGS,
	canSwap,
	pickComeback,
	VISUALS,
	type Candidate,
	type ErrorCode,
	type Guest,
	type GuestId,
	type Intent,
	type PlayedSong,
	type PartyContext,
	type PartySettings,
	type PartyState,
	type QueueItem,
	type NowPlaying,
	type Role
} from '@bye0/shared';
import { sameNetwork } from './network';

export interface ResolvedTrack {
	title: string;
	artists: string[];
	durationMs: number;
	candidates: Candidate[];
	/** The matching service wasn't sure; the adder gets to pick. */
	needsConfirmation?: boolean;
	/** A live stream: no duration, and it never ends on its own. */
	isLive?: boolean;
}

/** One song of an album or playlist, before it's been looked up. */
export interface CollectionTrack {
	title: string;
	artists: string[];
	durationMs: number;
	/** A link the matching service resolves to this song. */
	source: string;
}

type Result = ErrorCode | null;

const videoId = (item: QueueItem) => item.candidates[item.candidateIndex]!.videoId;

/**
 * Everything about a party that should survive a server restart, as plain JSON.
 * Connections don't: clients reconnect and resume, and the player claims its role again.
 */
export interface PartySnapshot {
	v: 1;
	id: string;
	createdAt: number;
	code: string;
	previousCode: string | null;
	codeRotatedAt: number;
	lastActivity: number;
	started: boolean;
	settings: PartySettings;
	nowPlaying: NowPlaying | null;
	guests: Guest[];
	tokens: [string, GuestId][];
	banned: string[];
	queue: QueueItem[];
	lastPlayedAt: Record<GuestId, number>;
	hostIps: string[];
	/** Missing from snapshots older than it. */
	played?: [string, PlayedSong][];
}

/**
 * Authoritative state of one party. No I/O in here: the caller passes `now`,
 * and broadcasts `state()` after any call that returns without an error.
 */
export class Party {
	readonly id: string;
	code = '';
	previousCode: string | null = null;
	codeRotatedAt = 0;
	lastActivity: number;
	readonly createdAt: number;

	started = false;
	settings: PartySettings;
	nowPlaying: NowPlaying | null = null;

	private guests = new Map<GuestId, Guest>();
	private tokens = new Map<string, GuestId>();
	private banned = new Set<string>();
	private queue: QueueItem[] = [];
	private nextSlot = 0;
	/** Songs that may come back, by the video that played. */
	private played = new Map<string, PlayedSong>();
	private lastEmoteAt = new Map<GuestId, number>();
	/** connection id → guest; one guest may have several tabs open. */
	private conns = new Map<string, GuestId>();
	private playerConn: string | null = null;
	private lastPlayedAt: Record<GuestId, number> = {};
	/** Every address the host has connected from: the networks "same network" lets in. */
	private hostIps = new Set<string>();

	constructor(now: number, settings: Partial<PartySettings> = {}, id: string = crypto.randomUUID()) {
		this.id = id;
		this.lastActivity = now;
		this.createdAt = now;
		this.settings = { ...DEFAULT_SETTINGS };
		this.patchSettings(settings);
	}

	// --- persistence ---

	snapshot(): PartySnapshot {
		return {
			v: 1,
			id: this.id,
			createdAt: this.createdAt,
			code: this.code,
			previousCode: this.previousCode,
			codeRotatedAt: this.codeRotatedAt,
			lastActivity: this.lastActivity,
			started: this.started,
			settings: this.settings,
			nowPlaying: this.nowPlaying,
			guests: [...this.guests.values()],
			tokens: [...this.tokens],
			banned: [...this.banned],
			queue: this.queue,
			lastPlayedAt: this.lastPlayedAt,
			hostIps: [...this.hostIps],
			played: [...this.played]
		};
	}

	/** Settings go through validation, so a snapshot from an older version gets today's defaults. */
	static restore(s: PartySnapshot): Party {
		const party = new Party(s.createdAt, s.settings, s.id);
		party.code = s.code;
		party.previousCode = s.previousCode;
		party.codeRotatedAt = s.codeRotatedAt;
		party.lastActivity = s.lastActivity;
		party.started = s.started;
		party.nowPlaying = s.nowPlaying;
		// Nobody is connected until their device reconnects.
		party.guests = new Map(s.guests.map((g) => [g.id, { ...g, connected: false }]));
		party.tokens = new Map(s.tokens);
		party.banned = new Set(s.banned);
		party.queue = s.queue;
		// A snapshot from before songs had slots: add order gives them theirs.
		[...party.queue].sort((a, b) => a.addedAt - b.addedAt).forEach((item, i) => (item.slot ??= i));
		party.nextSlot = Math.max(-1, ...party.queue.map((i) => i.slot)) + 1;
		party.lastPlayedAt = s.lastPlayedAt;
		party.hostIps = new Set(s.hostIps);
		party.played = new Map(s.played);
		return party;
	}

	// --- views ---

	private context(now: number): PartyContext {
		return {
			// Guests still in the lobby aren't part of the party yet, e.g. for skip votes.
			guests: [...this.guests.values()].filter((g) => !g.pending),
			settings: this.settings,
			nowPlaying: this.nowPlaying,
			lastPlayedAt: this.lastPlayedAt,
			now
		};
	}

	private orderedQueue(now: number): QueueItem[] {
		const ordering = ORDERINGS[this.settings.ordering]!;
		const bumped = this.queue
			.filter((i) => i.bumpedAt !== undefined)
			.sort((a, b) => b.bumpedAt! - a.bumpedAt!);
		const rest = this.queue.filter((i) => i.bumpedAt === undefined);
		return [...bumped, ...ordering.order(rest, this.context(now))];
	}

	state(now: number): PartyState {
		const comeback = this.comeback(now);
		return {
			id: this.id,
			code: this.code,
			createdAt: this.createdAt,
			started: this.started,
			guests: [...this.guests.values()],
			queue: this.orderedQueue(now),
			nowPlaying: this.nowPlaying,
			comeback: this.nowPlaying && comeback ? { title: comeback.title, artists: comeback.artists, fires: Object.keys(comeback.upvotes).length } : null,
			settings: this.settings,
			playerId: this.playerConn ? (this.conns.get(this.playerConn) ?? null) : null,
			serverNow: now
		};
	}

	guestByToken(token: string): Guest | undefined {
		const id = this.tokens.get(token);
		return id ? this.guests.get(id) : undefined;
	}

	// --- membership ---

	/** `ip` is the device's public address, for the same-network check. */
	join(token: string, nickname: string, now: number, role: Role = 'guest', ip = ''): Guest | ErrorCode {
		if (this.banned.has(token)) return 'banned';
		const name = nickname.trim().slice(0, NICKNAME_MAX);
		if (!name || !token) return 'bad-request';
		const existing = this.guestByToken(token);
		if (existing) {
			existing.nickname = name;
			return existing;
		}
		if (role !== 'host' && isLocked(this.settings, this.createdAt, now)) return 'locked';
		if (role !== 'host' && this.settings.sameNetwork && ![...this.hostIps].some((h) => sameNetwork(ip, h)))
			return 'other-network';
		const guest: Guest = {
			id: crypto.randomUUID(),
			nickname: name,
			role,
			connected: false,
			joinedAt: now,
			lastAddedAt: null
		};
		if (this.settings.approveJoins && role !== 'host') guest.pending = true;
		this.guests.set(guest.id, guest);
		this.tokens.set(token, guest.id);
		return guest;
	}

	connect(connId: string, guestId: GuestId, now: number, ip = ''): void {
		this.conns.set(connId, guestId);
		const guest = this.guests.get(guestId)!;
		guest.connected = true;
		if (guest.role === 'host' && ip) this.hostIps.add(ip);
		this.lastActivity = now;
	}

	/** Returns true if anything visible changed. */
	disconnect(connId: string): boolean {
		const guestId = this.conns.get(connId);
		if (!guestId) return false;
		this.conns.delete(connId);
		if (this.playerConn === connId) this.playerConn = null;
		const guest = this.guests.get(guestId);
		if (guest) guest.connected = [...this.conns.values()].includes(guestId);
		return true;
	}

	/** Connection ids that belonged to the kicked guest, for the caller to close. */
	kick(by: GuestId, guestId: GuestId): string[] | ErrorCode {
		const target = this.guests.get(guestId);
		if (!this.is(by, 'host') || !target || target.role === 'host') return 'not-allowed';
		for (const [token, id] of this.tokens) {
			if (id === guestId) {
				this.banned.add(token);
				this.tokens.delete(token);
			}
		}
		this.guests.delete(guestId);
		this.queue = this.queue.filter((i) => i.addedBy !== guestId);
		for (const item of [...this.songs(), ...this.played.values()]) delete item.upvotes[guestId];
		this.lastEmoteAt.delete(guestId);
		const conns = [...this.conns].filter(([, id]) => id === guestId).map(([c]) => c);
		for (const c of conns) this.disconnect(c);
		return conns;
	}

	approve(by: GuestId, guestId: GuestId): Result {
		const target = this.guests.get(guestId);
		if (!this.is(by, 'host')) return 'not-allowed';
		if (!target?.pending) return 'bad-request';
		delete target.pending;
		return null;
	}

	isPending(id: GuestId): boolean {
		return this.guests.get(id)?.pending === true;
	}

	setRole(by: GuestId, guestId: GuestId, role: Role): Result {
		const target = this.guests.get(guestId);
		if (!this.is(by, 'host') || !target || target.role === 'host' || role === 'host') return 'not-allowed';
		target.role = role;
		return null;
	}

	patchSettings(patch: Partial<PartySettings>, by?: GuestId): Result {
		if (by !== undefined && !this.is(by, 'host')) return 'not-allowed';
		const next = { ...this.settings, ...patch };
		const posOrNull = (n: number | null) => n === null || (Number.isFinite(n) && n > 0);
		if (
			!ORDERINGS[next.ordering] ||
			!GOVERNANCES[next.governance] ||
			typeof next.skipThreshold !== 'number' ||
			!(next.skipThreshold > 0 && next.skipThreshold <= 1) ||
			typeof next.skipCountsOffline !== 'boolean' ||
			typeof next.showAttribution !== 'boolean' ||
			typeof next.preferAudio !== 'boolean' ||
			typeof next.approveJoins !== 'boolean' ||
			typeof next.locked !== 'boolean' ||
			typeof next.sameNetwork !== 'boolean' ||
			typeof next.allowCollections !== 'boolean' ||
			typeof next.autoPick !== 'boolean' ||
			!(next.visual === null || VISUALS.includes(next.visual)) ||
			!posOrNull(next.autoLockMs) ||
			!posOrNull(next.maxDurationMs) ||
			!posOrNull(next.maxQueuedPerGuest) ||
			!posOrNull(next.addCooldownMs)
		)
			return 'bad-request';
		// Copy field by field so unknown keys in a client's patch are dropped.
		this.settings = {
			ordering: next.ordering,
			governance: next.governance,
			skipThreshold: next.skipThreshold,
			skipCountsOffline: next.skipCountsOffline,
			showAttribution: next.showAttribution,
			maxDurationMs: next.maxDurationMs,
			maxQueuedPerGuest: next.maxQueuedPerGuest,
			addCooldownMs: next.addCooldownMs,
			preferAudio: next.preferAudio,
			approveJoins: next.approveJoins,
			locked: next.locked,
			autoLockMs: next.autoLockMs,
			sameNetwork: next.sameNetwork,
			allowCollections: next.allowCollections,
			autoPick: next.autoPick,
			visual: next.visual
		};
		// Nobody is left waiting for an approval that is no longer asked for.
		if (!this.settings.approveJoins) for (const g of this.guests.values()) delete g.pending;
		return null;
	}

	// --- queue ---

	start(by: GuestId, now: number): Result {
		if (!this.is(by, 'host')) return 'not-allowed';
		this.started = true;
		if (!this.nowPlaying) this.advance(now);
		return null;
	}

	/** Cheap check to run before spending a matching-service call. */
	canAdd(by: GuestId, now: number): Result {
		const cooldown = this.settings.addCooldownMs;
		const last = this.guests.get(by)?.lastAddedAt ?? null;
		if (cooldown !== null && last !== null && now - last < cooldown) return 'cooldown';
		const max = this.settings.maxQueuedPerGuest;
		if (max !== null && this.queue.filter((i) => i.addedBy === by).length >= max) return 'queue-limit';
		return null;
	}

	add(by: GuestId, track: ResolvedTrack, now: number): Result {
		const guest = this.guests.get(by);
		if (!guest) return 'not-allowed';
		const limited = this.canAdd(by, now);
		if (limited) return limited;
		if (!track.candidates.length) return 'unresolvable';
		const max = this.settings.maxDurationMs;
		if (max !== null && (track.isLive || track.durationMs > max)) return 'too-long';
		this.queue.push({
			id: crypto.randomUUID(),
			addedBy: by,
			addedAt: now,
			slot: this.nextSlot++,
			title: track.title,
			artists: track.artists,
			durationMs: track.durationMs,
			candidates: track.candidates,
			candidateIndex: 0,
			upvotes: {},
			confirmBy: track.needsConfirmation && track.candidates.length > 1 ? now + CONFIRM_MS : undefined
		});
		guest.lastAddedAt = now;
		this.lastActivity = now;
		if (this.started && !this.nowPlaying) this.advance(now);
		return null;
	}

	/**
	 * Queues an album or playlist as stubs, which are looked up only as they near the front
	 * (nidol D9). Songs over the length limit are left out; the per-guest limit caps how many go in.
	 */
	addCollection(by: GuestId, tracks: CollectionTrack[], now: number): Result {
		const guest = this.guests.get(by);
		if (!guest) return 'not-allowed';
		const limited = this.canAdd(by, now);
		if (limited) return limited;
		const max = this.settings.maxDurationMs;
		const perGuest = this.settings.maxQueuedPerGuest;
		const fitting = tracks.filter((t) => max === null || t.durationMs <= max);
		const room = perGuest === null ? fitting.length : perGuest - this.queue.filter((i) => i.addedBy === by).length;
		const taken = fitting.slice(0, room);
		if (!taken.length) return tracks.length ? 'too-long' : 'unresolvable';
		taken.forEach((t, i) =>
			this.queue.push({
				id: crypto.randomUUID(),
				addedBy: by,
				addedAt: now,
				slot: this.nextSlot++,
				title: t.title,
				artists: t.artists,
				durationMs: t.durationMs,
				candidates: [],
				candidateIndex: 0,
				upvotes: {},
				source: t.source
			})
		);
		guest.lastAddedAt = now;
		this.lastActivity = now;
		return null;
	}

	/** Stubs among the next `n` songs to play: the ones to look up now. */
	stubsAhead(n: number, now: number): QueueItem[] {
		return this.orderedQueue(now)
			.slice(0, n)
			.filter((i) => i.source !== undefined);
	}

	/**
	 * A stub's lookup finished: it becomes a normal song (auto-picked, no confirmation prompt),
	 * or leaves the queue if it can't be played. False if the stub is gone already.
	 */
	fillStub(itemId: string, track: ResolvedTrack | ErrorCode, now: number): boolean {
		const item = this.queue.find((i) => i.id === itemId && i.source !== undefined);
		if (!item) return false;
		const max = this.settings.maxDurationMs;
		const playable =
			typeof track !== 'string' && track.candidates.length > 0 && !(max !== null && (track.isLive || track.durationMs > max));
		if (playable) {
			item.title = track.title;
			item.artists = track.artists;
			item.durationMs = track.durationMs;
			item.candidates = track.candidates;
			delete item.source;
		} else this.queue = this.queue.filter((i) => i !== item);
		if (this.started && !this.nowPlaying) this.advance(now);
		return true;
	}

	skip(by: GuestId, now: number): Result {
		const np = this.nowPlaying;
		if (!np) return 'nothing-playing';
		const res = this.resolve({ type: 'skip', by }, now);
		if (res.kind === 'deny') return res.reason;
		if (res.kind === 'vote' && res.have < res.needed) np.skipVotes.push(by);
		else {
			this.advance(now);
			// Skipped songs had their chance.
			this.played.delete(videoId(np.item));
		}
		return null;
	}

	remove(by: GuestId, itemId: string, now: number): Result {
		const item = this.queue.find((i) => i.id === itemId);
		if (!item) return 'bad-request';
		const res = this.resolve({ type: 'remove', by, item }, now);
		if (res.kind !== 'apply') return 'not-allowed';
		this.queue = this.queue.filter((i) => i !== item);
		return null;
	}

	bump(by: GuestId, itemId: string, now: number): Result {
		const item = this.queue.find((i) => i.id === itemId);
		if (!item) return 'bad-request';
		const res = this.resolve({ type: 'bump', by, item }, now);
		if (res.kind !== 'apply') return 'not-allowed';
		item.bumpedAt = now;
		return null;
	}

	/** Two queued songs trade places, if the ordering has places to trade and the rules let `by`. */
	swap(by: GuestId, itemId: string, otherId: string, now: number): Result {
		const item = this.queue.find((i) => i.id === itemId);
		const other = this.queue.find((i) => i.id === otherId);
		if (!item || !other) return 'bad-request';
		if (!canSwap(ORDERINGS[this.settings.ordering]!, item, other)) return 'not-allowed';
		const res = this.resolve({ type: 'swap', by, item, other }, now);
		if (res.kind !== 'apply') return 'not-allowed';
		[item.slot, other.slot] = [other.slot, item.slot];
		return null;
	}

	/** Gives a song, queued or playing, `by`'s fire, or takes it back. Nobody fires their own. */
	upvote(by: GuestId, itemId: string, now: number): Result {
		const item = this.songs().find((i) => i.id === itemId);
		if (!item) return 'bad-request';
		if (!this.guests.has(by) || item.addedBy === by) return 'not-allowed';
		if (Object.hasOwn(item.upvotes, by)) delete item.upvotes[by];
		else item.upvotes[by] = now;
		this.lastActivity = now;
		return null;
	}

	/** Whether `by` may show this emote now. */
	emote(by: GuestId, emote: unknown, now: number): boolean {
		if (!this.guests.has(by) || !(EMOTES as readonly unknown[]).includes(emote)) return false;
		if (now - (this.lastEmoteAt.get(by) ?? -Infinity) < EMOTE_GAP_MS) return false;
		this.lastEmoteAt.set(by, now);
		return true;
	}

	/** The connection that runs the Player view. */
	get player(): string | null {
		return this.playerConn;
	}

	/** Picks which of an item's top candidates plays, queued or already playing. */
	pick(by: GuestId, itemId: string, candidateIndex: number, now: number): Result {
		const playing = this.nowPlaying?.item.id === itemId ? this.nowPlaying : null;
		const item = playing?.item ?? this.queue.find((i) => i.id === itemId);
		if (!item) return 'bad-request';
		const choices = Math.min(CONFIRM_CHOICES, item.candidates.length);
		if (!Number.isInteger(candidateIndex) || candidateIndex < 0 || candidateIndex >= choices) return 'bad-request';
		const adderMayPick = item.addedBy === by && item.confirmBy !== undefined && now <= item.confirmBy;
		if (!adderMayPick && !this.is(by, 'host')) return 'not-allowed';
		delete item.confirmBy;
		if (item.candidateIndex !== candidateIndex) {
			item.candidateIndex = candidateIndex;
			// The player loads the new video from the start.
			if (playing) {
				playing.positionMs = 0;
				playing.positionAt = now;
			}
		}
		this.lastActivity = now;
		return null;
	}

	// --- player ---

	/** `takeOver: false` only claims a free Player role: a player coming back after a dropped connection. */
	claimPlayer(connId: string, takeOver = true): Result {
		const guestId = this.conns.get(connId);
		if (!guestId || this.is(guestId, 'guest')) return 'not-allowed';
		// The role may still be on this guest's previous connection: a phone that changed networks
		// reconnects long before the server notices the old socket died. That isn't someone else.
		if (!takeOver && this.playerConn && this.conns.get(this.playerConn) !== guestId) return 'not-allowed';
		this.playerConn = connId;
		return null;
	}

	/** Returns true when the change is worth broadcasting. */
	heartbeat(connId: string, itemId: string, positionMs: number, paused: boolean, now: number): boolean {
		const np = this.currentFor(connId, itemId);
		if (!np || !Number.isFinite(positionMs) || positionMs < 0) return false;
		const changed = np.paused !== paused;
		np.positionMs = positionMs;
		np.positionAt = now;
		np.paused = paused;
		this.lastActivity = now;
		return changed;
	}

	ended(connId: string, itemId: string, now: number): boolean {
		if (!this.currentFor(connId, itemId)) return false;
		this.advance(now);
		return true;
	}

	/** YouTube `onError`: try the next candidate, or move on when there is none left. */
	playerError(connId: string, itemId: string, now: number): boolean {
		const np = this.currentFor(connId, itemId);
		if (!np) return false;
		if (np.item.candidateIndex + 1 < np.item.candidates.length) {
			np.item.candidateIndex++;
			np.positionMs = 0;
			np.positionAt = now;
		} else {
			this.advance(now);
			this.played.delete(videoId(np.item));
		}
		return true;
	}

	// --- internals ---

	/** Everything guests can react to: the queue and whatever is playing. */
	private songs(): QueueItem[] {
		return this.nowPlaying ? [this.nowPlaying.item, ...this.queue] : this.queue;
	}

	/** What plays once the queue is empty. Album songs still being looked up count as queued. */
	private comeback(now: number): PlayedSong | null {
		if (!this.started || !this.settings.autoPick || this.queue.length) return null;
		// Not the one that's on, which may itself be back.
		const on = this.nowPlaying && videoId(this.nowPlaying.item);
		const others = [...this.played].filter(([id]) => id !== on).map(([, song]) => song);
		return pickComeback(others, this.settings.maxDurationMs, now);
	}

	/** Keeps a song that got fire, now or an earlier time it played. */
	private remember(item: QueueItem, now: number): void {
		const key = videoId(item);
		const upvotes = { ...this.played.get(key)?.upvotes, ...item.upvotes };
		if (!Object.keys(upvotes).length) return;
		this.played.set(key, {
			title: item.title,
			artists: item.artists,
			durationMs: item.durationMs,
			candidates: item.candidates.slice(item.candidateIndex, item.candidateIndex + CONFIRM_CHOICES),
			upvotes,
			endedAt: now
		});
	}

	is(id: GuestId, role: Role): boolean {
		return this.guests.get(id)?.role === role;
	}

	private resolve(intent: Intent, now: number) {
		return GOVERNANCES[this.settings.governance]!.handle(intent, this.context(now));
	}

	private currentFor(connId: string, itemId: string): NowPlaying | null {
		if (this.playerConn !== connId || this.nowPlaying?.item.id !== itemId) return null;
		return this.nowPlaying;
	}

	private advance(now: number): void {
		// Stubs wait until they're looked up; the next playable song goes first.
		if (this.nowPlaying) this.remember(this.nowPlaying.item, now);
		const back = this.comeback(now);
		const next: QueueItem | undefined = back
			? {
					id: crypto.randomUUID(),
					addedBy: '',
					addedAt: now,
					slot: this.nextSlot++,
					title: back.title,
					artists: back.artists,
					durationMs: back.durationMs,
					candidates: back.candidates,
					candidateIndex: 0,
					upvotes: {},
					returned: true
				}
			: this.orderedQueue(now).find((i) => i.source === undefined);
		this.queue = this.queue.filter((i) => i !== next);
		if (next && !next.returned) this.lastPlayedAt[next.addedBy] = now;
		this.nowPlaying = next
			? { item: next, positionMs: 0, positionAt: now, paused: false, skipVotes: [] }
			: null;
	}
}
