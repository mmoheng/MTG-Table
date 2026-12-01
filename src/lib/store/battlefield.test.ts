import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
	getItem: (key: string) => storage.get(key) ?? null,
	setItem: (key: string, value: string) => {
		storage.set(key, value);
	},
	removeItem: (key: string) => {
		storage.delete(key);
	},
	clear: () => storage.clear()
});

const {
	addCreature,
	addCreatureMod,
	changeCreatureCounters,
	changeCreatureQty,
	clearEndOfTurnMods,
	formatPtChange,
	getCreatureStats,
	getCreatures,
	normalizeScryfallKeywords,
	removeCreature,
	removeCreatureMod,
	resetBattlefield,
	toggleCreatureKeyword
} = await import('./battlefield');

describe('battlefield store', () => {
	beforeEach(() => resetBattlefield());

	it('adds creatures per player and computes base stats', () => {
		const angel = addCreature(1, {
			name: 'Serra Angel',
			power: 4,
			toughness: 4,
			keywords: ['Flying', 'Vigilance']
		});
		addCreature(2, { name: 'Grizzly Bears', power: 2, toughness: 2 });
		expect(getCreatures(1)).toHaveLength(1);
		expect(getCreatures(2)).toHaveLength(1);
		const stats = getCreatureStats(getCreatures(1)[0]);
		expect(angel?.name).toBe('Serra Angel');
		expect(stats).toMatchObject({
			power: 4,
			toughness: 4,
			keywords: ['Flying', 'Vigilance'],
			trend: ''
		});
	});

	it('applies +1/+1 counters, temporary and permanent buffs', () => {
		const elf = addCreature(1, { name: 'Llanowar Elves', power: 1, toughness: 1 })!;
		changeCreatureCounters(1, elf.id, 2);
		addCreatureMod(1, elf.id, { p: 3, t: 3, eot: true });
		addCreatureMod(1, elf.id, { p: 0, t: -1, eot: false });
		let stats = getCreatureStats(getCreatures(1)[0]);
		expect(stats.power).toBe(6);
		expect(stats.toughness).toBe(5);
		expect(stats.trend).toBe('up');

		clearEndOfTurnMods();
		stats = getCreatureStats(getCreatures(1)[0]);
		expect(stats.power).toBe(3);
		expect(stats.toughness).toBe(2);
		expect(getCreatures(1)[0].mods).toHaveLength(1);
	});

	it('treats negative counters as -1/-1 counters', () => {
		const bear = addCreature(1, { name: 'Bear', power: 2, toughness: 2 })!;
		changeCreatureCounters(1, bear.id, -1);
		const stats = getCreatureStats(getCreatures(1)[0]);
		expect(stats).toMatchObject({ power: 1, toughness: 1, trend: 'down' });
	});

	it('buffs every creature with "all" (anthem / Overrun)', () => {
		addCreature(1, { name: 'A', power: 1, toughness: 1 });
		addCreature(1, { name: 'B', power: 2, toughness: 2 });
		addCreature(2, { name: 'Opponent', power: 3, toughness: 3 });
		expect(addCreatureMod(1, 'all', { p: 3, t: 3, keywords: ['Trample'], eot: true })).toBe(true);
		const [a, b] = getCreatures(1).map(getCreatureStats);
		expect(a).toMatchObject({ power: 4, toughness: 4, eotKeywords: ['Trample'] });
		expect(b).toMatchObject({ power: 5, toughness: 5, eotKeywords: ['Trample'] });
		expect(getCreatures(2)[0].mods).toHaveLength(0);
	});

	it('ignores empty buffs', () => {
		const c = addCreature(1, { name: 'C', power: 1, toughness: 1 })!;
		expect(addCreatureMod(1, c.id, { p: 0, t: 0 })).toBe(false);
		expect(getCreatures(1)[0].mods).toHaveLength(0);
	});

	it('toggles keywords and removes mods and creatures', () => {
		const c = addCreature(1, { name: 'C', power: 1, toughness: 1 })!;
		toggleCreatureKeyword(1, c.id, 'Lifelink');
		expect(getCreatures(1)[0].keywords).toEqual(['Lifelink']);
		toggleCreatureKeyword(1, c.id, 'lifelink');
		expect(getCreatures(1)[0].keywords).toEqual([]);

		addCreatureMod(1, c.id, { p: 1, t: 1 });
		removeCreatureMod(1, c.id, getCreatures(1)[0].mods[0].id);
		expect(getCreatures(1)[0].mods).toHaveLength(0);

		changeCreatureQty(1, c.id, 3);
		expect(getCreatures(1)[0].qty).toBe(4);
		changeCreatureQty(1, c.id, -10);
		expect(getCreatures(1)[0].qty).toBe(1);

		removeCreature(1, c.id);
		expect(getCreatures(1)).toHaveLength(0);
	});

	it('formats P/T changes like printed plates', () => {
		expect(formatPtChange(2, 2)).toBe('+2/+2');
		expect(formatPtChange(0, 1)).toBe('+0/+1');
		expect(formatPtChange(0, -1)).toBe('−0/−1');
		expect(formatPtChange(-1, 0)).toBe('−1/−0');
	});

	it('keeps only known keywords from Scryfall', () => {
		expect(normalizeScryfallKeywords(['flying', 'Landfall', 'TRAMPLE'])).toEqual([
			'Flying',
			'Trample'
		]);
	});
});
