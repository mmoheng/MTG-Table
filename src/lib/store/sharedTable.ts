import { get } from 'svelte/store';
import { appSettings } from './appSettings';

/**
 * Shared online tables: this phone creates a table on the relay and keeps the secret key, then
 * streams every game change to it. Friends and TVs open the viewer link (read-only).
 */

export const sanitizeRelayUrl = (raw: string | undefined | null): string => {
	const trimmed = (raw ?? '').trim();
	if (!trimmed) return '';
	try {
		const url = new URL(trimmed);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
		return trimmed.replace(/\/+$/, '');
	} catch {
		return '';
	}
};

export const isSharingTable = () => {
	const s = get(appSettings);
	return !!(s.isStreamMode && s.tableCode && s.tableKey);
};

/** Where game updates are POSTed: the shared table when one is active, the legacy LAN stream otherwise. */
export const getStreamTarget = (): { url: string; headers: Record<string, string> } | null => {
	const s = get(appSettings);
	const base = sanitizeRelayUrl(s.remoteServerUrl);
	if (!base) return null;
	if (s.tableCode && s.tableKey) {
		return {
			url: `${base}/api/tables/${encodeURIComponent(s.tableCode)}`,
			headers: { 'Content-Type': 'application/json', 'X-Table-Key': s.tableKey }
		};
	}
	return { url: `${base}/api/stream`, headers: { 'Content-Type': 'application/json' } };
};

export type StartResult = { ok: true; code: string } | { ok: false; error: string };

/** Creates a new table on the relay and turns on streaming to it. */
export const startSharedTable = async (): Promise<StartResult> => {
	const base = sanitizeRelayUrl(get(appSettings).remoteServerUrl);
	if (!base) return { ok: false, error: 'Set a valid server address first' };
	if (
		typeof window !== 'undefined' &&
		window.location.protocol === 'https:' &&
		base.startsWith('http:')
	) {
		return {
			ok: false,
			error: 'The server address must start with https:// (browsers block http from this app)'
		};
	}
	try {
		const res = await fetch(`${base}/api/tables`, { method: 'POST' });
		const body = await res.json().catch(() => ({}));
		if (!res.ok || !body?.code || !body?.key) {
			return { ok: false, error: body?.error || `Server error (${res.status})` };
		}
		appSettings.update((s) => ({
			...s,
			isStreamMode: true,
			tableCode: body.code,
			tableKey: body.key
		}));
		return { ok: true, code: body.code };
	} catch {
		return { ok: false, error: 'Can’t reach the server' };
	}
};

/** Stops sharing and asks the relay to delete the table (best effort). */
export const stopSharedTable = async () => {
	const s = get(appSettings);
	const base = sanitizeRelayUrl(s.remoteServerUrl);
	const { tableCode, tableKey } = s;
	appSettings.update((x) => ({ ...x, tableCode: '', tableKey: '' }));
	if (base && tableCode && tableKey) {
		try {
			await fetch(`${base}/api/tables/${encodeURIComponent(tableCode)}`, {
				method: 'DELETE',
				headers: { 'X-Table-Key': tableKey }
			});
		} catch {
			// the table expires on its own anyway
		}
	}
};

/** Link friends / the TV open to watch the table live (this app's /stream page). */
export const getViewerUrl = (
	code = get(appSettings).tableCode,
	relay = get(appSettings).remoteServerUrl
) => {
	if (typeof window === 'undefined' || !code) return '';
	const url = new URL('stream', document.baseURI);
	url.searchParams.set('table', code);
	const base = sanitizeRelayUrl(relay);
	if (base) url.searchParams.set('server', base);
	return url.toString();
};
