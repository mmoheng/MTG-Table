import { browser } from '$app/environment';
import { waitLocale } from 'svelte-i18n';
import '$lib/utils/i18n.js'; // registers the languages and picks the initial locale

// Force to disable SSR, and to enable prerendering
export const ssr = false;
export const prerender = true;

/**
 * Wait for the chosen language's messages before anything renders. Locale files load lazily,
 * and svelte-i18n throws ("Cannot format a message without first setting the initial locale")
 * if a component formats text first, which left the whole app blank on slower loads.
 */
export const load = async () => {
	if (browser) {
		try {
			await waitLocale();
		} catch {
			// a failed locale download must not keep the app from starting
		}
	}
	return {};
};
