import { describe, expect, it, vi } from 'vitest';

// Regression: svelte-i18n throws "Cannot format a message without first setting the initial
// locale" when a message is formatted before a locale is set. player.ts used to translate at
// module load, which crashed the whole app (500 page) in browsers where that ran first.
const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
	getItem: (key: string) => storage.get(key) ?? null,
	setItem: (key: string, value: string) => void storage.set(key, value),
	removeItem: (key: string) => void storage.delete(key),
	clear: () => storage.clear()
});

vi.mock('svelte-i18n', () => {
	const store = <T>(value: T) => ({
		subscribe: (run: (v: T) => void) => {
			run(value);
			return () => undefined;
		},
		set: () => undefined,
		update: () => undefined
	});
	const throwingFormatter = () => {
		throw new Error(
			'[svelte-i18n] Cannot format a message without first setting the initial locale.'
		);
	};
	return {
		_: store(throwingFormatter),
		t: store(throwingFormatter),
		locale: store('en'),
		isLoading: store(true),
		register: () => undefined,
		init: () => undefined,
		getLocaleFromNavigator: () => 'en'
	};
});

describe('player store startup', () => {
	it('loads and creates default players even before a locale is set', async () => {
		const { players } = await import('./player');
		let value: unknown[] = [];
		players.subscribe((v) => (value = v))();
		expect(value.length).toBeGreaterThan(0);
	});
});
