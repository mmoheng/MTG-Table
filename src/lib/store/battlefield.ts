import { get } from 'svelte/store';
import { persist } from './persist';
import { generateUUID } from '$lib/utils/uuid';

/**
 * Battlefield tracking: each player's creatures with +1/+1 counters, buffs and keyword plates
 * (the digital version of physical chevron P/T counters and keyword name plates).
 */

export const MAX_CREATURES_PER_PLAYER = 40;
export const MAX_MODS_PER_CREATURE = 20;

export const COMMON_KEYWORDS = [
	'Flying',
	'Trample',
	'Lifelink',
	'Deathtouch',
	'Vigilance',
	'Haste',
	'Menace',
	'Reach',
	'First strike',
	'Double strike',
	'Hexproof',
	'Indestructible',
	'Ward',
	'Defender',
	'Infect',
	'Protection'
] as const;

/** A buff/debuff on a creature: P/T change and/or granted keywords, temporary or permanent. */
export type CreatureMod = {
	id: string;
	p: number;
	t: number;
	keywords: string[];
	/** true = "until end of turn" (removed when the turn passes) */
	eot: boolean;
};

export type Creature = {
	id: string;
	name: string;
	power: number;
	toughness: number;
	art: string | null;
	token: boolean;
	/** number of identical copies (e.g. 4 Soldier tokens) */
	qty: number;
	/** net +1/+1 counters; negative means -1/-1 counters */
	counters: number;
	/** printed / permanent keywords */
	keywords: string[];
	mods: CreatureMod[];
};

export type NewCreature = {
	name: string;
	power: number;
	toughness: number;
	art?: string | null;
	token?: boolean;
	qty?: number;
	keywords?: string[];
};

/** playerId (as string) -> creatures, newest last */
export type BattlefieldState = Record<string, Creature[]>;

export const battlefield = persist<BattlefieldState>('battlefield', {});

const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
	const n = Math.round(Number(value));
	if (!Number.isFinite(n)) return fallback;
	return Math.min(max, Math.max(min, n));
};

const cleanText = (value: unknown, max: number) =>
	String(value ?? '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, max);

/** Deduplicates and trims keyword names (case-insensitive). */
export const cleanKeywords = (list: unknown): string[] => {
	const out: string[] = [];
	(Array.isArray(list) ? list : []).forEach((k) => {
		const text = cleanText(k, 24);
		if (text && !out.some((o) => o.toLowerCase() === text.toLowerCase()) && out.length < 12) {
			out.push(text);
		}
	});
	return out;
};

/** Normalizes Scryfall keyword names onto the casing used by COMMON_KEYWORDS. */
export const normalizeScryfallKeywords = (keywords: unknown): string[] =>
	cleanKeywords(keywords)
		.map((k) => COMMON_KEYWORDS.find((c) => c.toLowerCase() === k.toLowerCase()) ?? null)
		.filter((k): k is (typeof COMMON_KEYWORDS)[number] => k !== null);

/** Formats a P/T change like printed plates do: "+2/+2", "+0/-1", "-0/-1". */
export const formatPtChange = (p: number, t: number) => {
	const sign = (n: number, other: number) =>
		n === 0 ? (other < 0 ? '−0' : '+0') : `${n < 0 ? '−' : '+'}${Math.abs(n)}`;
	return `${sign(p, t)}/${sign(t, p)}`;
};

export const modLabel = (mod: CreatureMod) => {
	const parts: string[] = [];
	if (mod.p || mod.t) parts.push(formatPtChange(mod.p, mod.t));
	if (mod.keywords.length) parts.push(mod.keywords.join(', '));
	return parts.join(' ');
};

export type CreatureStats = {
	power: number;
	toughness: number;
	/** permanent keywords (printed + permanent grants) */
	keywords: string[];
	/** keywords only granted until end of turn */
	eotKeywords: string[];
	/** 'up' | 'down' | 'mixed' | '' compared to printed P/T */
	trend: 'up' | 'down' | 'mixed' | '';
};

/** Final power/toughness and keywords after counters and every buff. */
export const getCreatureStats = (creature: Creature): CreatureStats => {
	let power = creature.power + creature.counters;
	let toughness = creature.toughness + creature.counters;
	const keywords = [...creature.keywords];
	const eotKeywords: string[] = [];
	const has = (k: string) =>
		keywords.some((x) => x.toLowerCase() === k.toLowerCase()) ||
		eotKeywords.some((x) => x.toLowerCase() === k.toLowerCase());

	for (const mod of creature.mods) {
		power += mod.p;
		toughness += mod.t;
		for (const k of mod.keywords) {
			if (!has(k)) (mod.eot ? eotKeywords : keywords).push(k);
		}
	}

	const dp = power - creature.power;
	const dt = toughness - creature.toughness;
	let trend: CreatureStats['trend'] = '';
	if (dp > 0 || dt > 0) trend = dp < 0 || dt < 0 ? 'mixed' : 'up';
	else if (dp < 0 || dt < 0) trend = 'down';

	return { power, toughness, keywords, eotKeywords, trend };
};

const key = (playerId: number) => String(playerId);

const updatePlayer = (playerId: number, fn: (list: Creature[]) => Creature[]) => {
	battlefield.update((state) => ({
		...state,
		[key(playerId)]: fn([...(state[key(playerId)] ?? [])])
	}));
};

const updateCreature = (playerId: number, creatureId: string, fn: (c: Creature) => Creature) => {
	updatePlayer(playerId, (list) => list.map((c) => (c.id === creatureId ? fn({ ...c }) : c)));
};

export const getCreatures = (playerId: number): Creature[] => get(battlefield)[key(playerId)] ?? [];

export const addCreature = (playerId: number, input: NewCreature): Creature | null => {
	if (getCreatures(playerId).length >= MAX_CREATURES_PER_PLAYER) return null;
	const art = typeof input.art === 'string' && /^https:\/\//.test(input.art) ? input.art : null;
	const creature: Creature = {
		id: generateUUID(),
		name: cleanText(input.name, 48) || 'Creature',
		power: clampInt(input.power, -99, 999, 0),
		toughness: clampInt(input.toughness, -99, 999, 0),
		art,
		token: !!input.token,
		qty: clampInt(input.qty, 1, 99, 1),
		counters: 0,
		keywords: cleanKeywords(input.keywords),
		mods: []
	};
	updatePlayer(playerId, (list) => [...list, creature]);
	return creature;
};

export const removeCreature = (playerId: number, creatureId: string) =>
	updatePlayer(playerId, (list) => list.filter((c) => c.id !== creatureId));

export const changeCreatureCounters = (playerId: number, creatureId: string, delta: number) =>
	updateCreature(playerId, creatureId, (c) => ({
		...c,
		counters: clampInt(c.counters + clampInt(delta, -99, 99, 0), -99, 99, c.counters)
	}));

export const changeCreatureQty = (playerId: number, creatureId: string, delta: number) =>
	updateCreature(playerId, creatureId, (c) => ({
		...c,
		qty: clampInt(c.qty + clampInt(delta, -99, 99, 0), 1, 99, c.qty)
	}));

export const editCreature = (
	playerId: number,
	creatureId: string,
	changes: { name?: string; power?: number; toughness?: number }
) =>
	updateCreature(playerId, creatureId, (c) => ({
		...c,
		name: changes.name != null ? cleanText(changes.name, 48) || c.name : c.name,
		power: changes.power != null ? clampInt(changes.power, -99, 999, c.power) : c.power,
		toughness:
			changes.toughness != null ? clampInt(changes.toughness, -99, 999, c.toughness) : c.toughness
	}));

export const toggleCreatureKeyword = (playerId: number, creatureId: string, keyword: string) => {
	const k = cleanText(keyword, 24);
	if (!k) return;
	updateCreature(playerId, creatureId, (c) => {
		const exists = c.keywords.some((x) => x.toLowerCase() === k.toLowerCase());
		return {
			...c,
			keywords: exists
				? c.keywords.filter((x) => x.toLowerCase() !== k.toLowerCase())
				: cleanKeywords([...c.keywords, k])
		};
	});
};

const makeMod = (mod: { p?: number; t?: number; keywords?: string[]; eot?: boolean }) => {
	const m: CreatureMod = {
		id: generateUUID(),
		p: clampInt(mod.p, -99, 99, 0),
		t: clampInt(mod.t, -99, 99, 0),
		keywords: cleanKeywords(mod.keywords).slice(0, 4),
		eot: mod.eot !== false
	};
	return m.p || m.t || m.keywords.length ? m : null;
};

/**
 * Adds a buff to one creature, or to every creature the player controls when creatureId is 'all'
 * (anthems, Overrun-style effects). Returns false when nothing was applied.
 */
export const addCreatureMod = (
	playerId: number,
	creatureId: string | 'all',
	mod: { p?: number; t?: number; keywords?: string[]; eot?: boolean }
): boolean => {
	if (!makeMod(mod)) return false;
	let applied = false;
	updatePlayer(playerId, (list) =>
		list.map((c) => {
			if (creatureId !== 'all' && c.id !== creatureId) return c;
			if (c.mods.length >= MAX_MODS_PER_CREATURE) return c;
			const m = makeMod(mod);
			if (!m) return c;
			applied = true;
			return { ...c, mods: [...c.mods, m] };
		})
	);
	return applied;
};

export const removeCreatureMod = (playerId: number, creatureId: string, modId: string) =>
	updateCreature(playerId, creatureId, (c) => ({
		...c,
		mods: c.mods.filter((m) => m.id !== modId)
	}));

/** Clears every "until end of turn" buff on the table. Called when the turn passes. */
export const clearEndOfTurnMods = () => {
	battlefield.update((state) => {
		let changed = false;
		const next: BattlefieldState = {};
		for (const [pid, list] of Object.entries(state)) {
			next[pid] = list.map((c) => {
				if (!c.mods.some((m) => m.eot)) return c;
				changed = true;
				return { ...c, mods: c.mods.filter((m) => !m.eot) };
			});
		}
		return changed ? next : state;
	});
};

/** Empties every battlefield (new game). */
export const resetBattlefield = () => battlefield.set({});

/** Empties one player's battlefield. */
export const clearPlayerBattlefield = (playerId: number) => updatePlayer(playerId, () => []);
