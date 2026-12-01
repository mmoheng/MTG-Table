//
// MTG Table relay server — zero dependencies, Node 18+.
//
// 1. Shared tables (internet): the host phone creates a table and gets a 5-character code plus a
//    secret key. Only the key holder can update the table; anyone with the code can watch it live
//    (TV view, friends' phones) through Server-Sent Events.
//      POST /api/tables                      -> { code, key }
//      POST /api/tables/CODE  (X-Table-Key)  -> replace the table's game state
//      GET  /api/tables/CODE                 -> latest state (JSON)
//      GET  /api/tables/CODE/stream          -> live updates (SSE)
//
// 2. Legacy single-stream mode (LAN / OBS overlays), unchanged from the original relay:
//      POST /api/stream, GET /api/stream (SSE), GET /health
//
// Tables are saved to DATA_DIR and deleted after TABLE_TTL_DAYS without updates.
//

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const CORS_ALLOW_ORIGIN = process.env.CORS_ALLOW_ORIGIN || '*';
const DATA_DIR =
	process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'tables');
const TABLE_TTL_DAYS = Number(process.env.TABLE_TTL_DAYS || 14);
const MAX_TABLES = Number(process.env.MAX_TABLES || 500);
const MAX_VIEWERS_PER_TABLE = Number(process.env.MAX_VIEWERS_PER_TABLE || 50);
const PING_INTERVAL_MS = 15000;
const MAX_BODY_SIZE = 512 * 1024;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const CODE_LEN = 5;
const CODE_RE = new RegExp(`^[${CODE_CHARS}]{${CODE_LEN}}$`);

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- helpers ----------

const setCorsHeaders = (res) => {
	res.setHeader('Access-Control-Allow-Origin', CORS_ALLOW_ORIGIN);
	res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
	res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Table-Key');
	res.setHeader('Access-Control-Max-Age', '600');
	res.setHeader('X-Content-Type-Options', 'nosniff');
};

const sendJson = (res, status, body) => {
	setCorsHeaders(res);
	res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
	res.end(JSON.stringify(body));
};

const writeSseData = (res, data) => {
	res.write(`data: ${JSON.stringify(data)}\n\n`);
};

const openSse = (req, res, initial, clients) => {
	setCorsHeaders(res);
	res.writeHead(200, {
		'Content-Type': 'text/event-stream; charset=utf-8',
		'Cache-Control': 'no-cache, no-transform',
		Connection: 'keep-alive',
		'X-Accel-Buffering': 'no'
	});
	res.write('retry: 3000\n\n');
	writeSseData(res, initial);
	const client = { res, ping: setInterval(() => safeWrite(client, ': ping\n\n'), PING_INTERVAL_MS) };
	const drop = () => {
		clearInterval(client.ping);
		clients.delete(client);
	};
	client.drop = drop;
	clients.add(client);
	req.on('close', drop);
};

const safeWrite = (client, text) => {
	try {
		client.res.write(text);
	} catch {
		client.drop?.();
	}
};

const broadcast = (clients, data) => {
	const frame = `data: ${JSON.stringify(data)}\n\n`;
	for (const client of clients) safeWrite(client, frame);
};

const readJsonBody = (req) =>
	new Promise((resolve, reject) => {
		let raw = '';
		req.on('data', (chunk) => {
			raw += chunk;
			if (raw.length > MAX_BODY_SIZE) {
				reject(Object.assign(new Error('Payload too large'), { status: 413 }));
				req.destroy();
			}
		});
		req.on('end', () => {
			try {
				const parsed = JSON.parse(raw || '{}');
				if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
				resolve(parsed);
			} catch {
				reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
			}
		});
		req.on('error', () => reject(Object.assign(new Error('Request error'), { status: 500 })));
	});

// Behind Tailscale Funnel / a reverse proxy the socket is local; use the forwarded client address.
const clientIp = (req) => {
	const ra = req.socket.remoteAddress || '';
	const local = ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1';
	const xff = req.headers['x-forwarded-for'];
	return local && xff ? String(xff).split(',')[0].trim() : ra;
};

const hits = new Map();
const limited = (ip, bucket, max, windowMs) => {
	const k = `${bucket}|${ip}`;
	const now = Date.now();
	let e = hits.get(k);
	if (!e || now > e.reset) {
		e = { n: 0, reset: now + windowMs };
		hits.set(k, e);
	}
	e.n += 1;
	return e.n > max;
};

const hashKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');
const sameHash = (a, b) => {
	const x = Buffer.from(a, 'hex');
	const y = Buffer.from(b, 'hex');
	return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// ---------- shared tables ----------

/** code -> { code, keyHash, state, updatedAt, clients:Set, saveTimer } */
const tables = new Map();
const tableFile = (code) => path.join(DATA_DIR, `${code}.json`);

const getTable = (code) => {
	if (!CODE_RE.test(code)) return null;
	if (tables.has(code)) return tables.get(code);
	try {
		const saved = JSON.parse(fs.readFileSync(tableFile(code), 'utf8'));
		if (!saved?.keyHash) return null;
		const table = { code, keyHash: saved.keyHash, state: saved.state ?? null, updatedAt: saved.updatedAt ?? 0, clients: new Set(), saveTimer: null };
		tables.set(code, table);
		return table;
	} catch {
		return null;
	}
};

const saveTable = (table) => {
	clearTimeout(table.saveTimer);
	table.saveTimer = setTimeout(() => {
		table.saveTimer = null;
		const file = tableFile(table.code);
		const tmp = `${file}.tmp`;
		const body = JSON.stringify({ keyHash: table.keyHash, state: table.state, updatedAt: table.updatedAt });
		fs.writeFile(tmp, body, (err) => {
			if (err) return console.error('[relay] save failed:', err.message);
			fs.rename(tmp, file, (e) => e && console.error('[relay] save failed:', e.message));
		});
	}, 500);
};

const tableCount = () => {
	try {
		return fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json')).length;
	} catch {
		return tables.size;
	}
};

const createTable = () => {
	if (tableCount() >= MAX_TABLES) return null;
	for (let tries = 0; tries < 50; tries++) {
		let code = '';
		for (let i = 0; i < CODE_LEN; i++) code += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
		if (tables.has(code) || fs.existsSync(tableFile(code))) continue;
		const key = crypto.randomBytes(24).toString('base64url');
		const table = { code, keyHash: hashKey(key), state: null, updatedAt: Date.now(), clients: new Set(), saveTimer: null };
		tables.set(code, table);
		saveTable(table);
		return { table, key };
	}
	return null;
};

const viewState = (table) => ({ ...(table.state ?? {}), tableCode: table.code, serverReceivedAt: table.updatedAt });

// Hourly cleanup: drop idle tables from memory, delete tables unused for TABLE_TTL_DAYS.
setInterval(() => {
	const now = Date.now();
	for (const [code, t] of tables) {
		if (!t.clients.size && !t.saveTimer && now - t.updatedAt > 3600e3) tables.delete(code);
	}
	try {
		for (const f of fs.readdirSync(DATA_DIR)) {
			const code = f.replace(/\.json$/, '');
			if (tables.has(code)) continue;
			const full = path.join(DATA_DIR, f);
			if (now - fs.statSync(full).mtimeMs > TABLE_TTL_DAYS * 86400e3) fs.unlinkSync(full);
		}
	} catch (e) {
		console.error('[relay] cleanup failed:', e.message);
	}
	for (const [k, e] of hits) if (now > e.reset) hits.delete(k);
}, 3600e3).unref();

// ---------- legacy single stream (LAN) ----------

let latestState = { playerCount: 0, currentTurn: -1, names: [], lifeTotals: [], updatedAt: Date.now(), serverReceivedAt: Date.now() };
const legacyClients = new Set();

// ---------- HTTP ----------

const handle = async (req, res) => {
	const { method } = req;
	let pathname;
	try {
		pathname = new URL(req.url || '/', 'http://relay').pathname;
	} catch {
		return sendJson(res, 400, { error: 'Bad URL' });
	}
	const ip = clientIp(req);

	if (method === 'OPTIONS') {
		setCorsHeaders(res);
		res.writeHead(204);
		return res.end();
	}

	if (method === 'GET' && pathname === '/health') {
		let viewers = 0;
		for (const t of tables.values()) viewers += t.clients.size;
		return sendJson(res, 200, { ok: true, connectedClients: legacyClients.size + viewers, tables: tableCount(), updatedAt: latestState.updatedAt });
	}

	// --- create a table
	if (method === 'POST' && pathname === '/api/tables') {
		if (limited(ip, 'create', 20, 3600e3)) return sendJson(res, 429, { error: 'Too many new tables, try again later' });
		const created = createTable();
		if (!created) return sendJson(res, 503, { error: 'Server is full, try again later' });
		return sendJson(res, 200, { ok: true, code: created.table.code, key: created.key });
	}

	// --- table endpoints
	const m = pathname.match(/^\/api\/tables\/([A-Za-z0-9]{1,12})(\/stream)?\/?$/);
	if (m) {
		const code = m[1].toUpperCase();
		const table = getTable(code);
		if (!table) {
			if (limited(ip, 'miss', 30, 10 * 60e3)) return sendJson(res, 429, { error: 'Too many tries, wait a few minutes' });
			return sendJson(res, 404, { error: 'No table with that code' });
		}

		if (method === 'GET' && m[2]) {
			if (table.clients.size >= MAX_VIEWERS_PER_TABLE) return sendJson(res, 429, { error: 'Too many viewers' });
			return openSse(req, res, viewState(table), table.clients);
		}
		if (method === 'GET') return sendJson(res, 200, viewState(table));

		if (method === 'POST' && !m[2]) {
			if (limited(ip, 'update', 600, 60e3)) return sendJson(res, 429, { error: 'Slow down' });
			const key = req.headers['x-table-key'];
			if (!key || !sameHash(hashKey(key), table.keyHash)) return sendJson(res, 403, { error: 'Wrong table key' });
			try {
				table.state = await readJsonBody(req);
			} catch (e) {
				return sendJson(res, e.status || 400, { error: e.message });
			}
			table.updatedAt = Date.now();
			broadcast(table.clients, viewState(table));
			saveTable(table);
			return sendJson(res, 200, { ok: true, viewers: table.clients.size });
		}

		if (method === 'DELETE' && !m[2]) {
			const key = req.headers['x-table-key'];
			if (!key || !sameHash(hashKey(key), table.keyHash)) return sendJson(res, 403, { error: 'Wrong table key' });
			broadcast(table.clients, { ...viewState(table), ended: true });
			for (const c of table.clients) c.res.end();
			tables.delete(code);
			fs.rm(tableFile(code), { force: true }, () => {});
			return sendJson(res, 200, { ok: true });
		}
		return sendJson(res, 405, { error: 'Method not allowed' });
	}

	// --- legacy LAN stream
	if (method === 'GET' && pathname === '/api/stream') return openSse(req, res, latestState, legacyClients);
	if (method === 'POST' && pathname === '/api/stream') {
		try {
			latestState = { ...(await readJsonBody(req)), serverReceivedAt: Date.now() };
		} catch (e) {
			return sendJson(res, e.status || 400, { error: e.message });
		}
		broadcast(legacyClients, latestState);
		return sendJson(res, 200, { ok: true, connectedClients: legacyClients.size });
	}

	return sendJson(res, 404, { error: 'Not found' });
};

const server = http.createServer((req, res) => {
	handle(req, res).catch((e) => {
		console.error('[relay] error:', e);
		if (!res.headersSent) sendJson(res, 500, { error: 'Server error' });
	});
});

server.listen(PORT, HOST, () => {
	console.log(`[relay] listening on http://${HOST}:${PORT} (tables saved in ${DATA_DIR})`);
});
