<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { StreamGameState, StreamPlayer } from '$lib/store/appState';
	import { getCreatureStats, modLabel, type Creature } from '$lib/store/battlefield';
	import { _ } from 'svelte-i18n';
	import '$lib/utils/i18n.js';

	const MAX_STREAM_PLAYERS = 8;

	const initialState: StreamGameState = {
		playerCount: 2,
		currentTurn: 0,
		updatedAt: Date.now(),
		names: [
			'Player 1',
			'Player 2',
			'Player 3',
			'Player 4',
			'Player 5',
			'Player 6',
			'Player 7',
			'Player 8'
		],
		lifeTotals: [20, 20, 0, 0, 0, 0, 0, 0],
		// Flat properties for backward compatibility with older payload formats.
		// Some external overlays still read these keys directly.
		namePlayer1: 'Player 1',
		namePlayer2: 'Player 2',
		namePlayer3: 'Player 3',
		namePlayer4: 'Player 4',
		namePlayer5: 'Player 5',
		namePlayer6: 'Player 6',
		namePlayer7: 'Player 7',
		namePlayer8: 'Player 8',
		lifePlayer1: 20,
		lifePlayer2: 20,
		lifePlayer3: 0,
		lifePlayer4: 0,
		lifePlayer5: 0,
		lifePlayer6: 0,
		lifePlayer7: 0,
		lifePlayer8: 0
	};

	let state: StreamGameState = initialState;
	let status: 'connecting' | 'connected' | 'error' = 'connecting';
	let source: EventSource | null = null;
	let endpoint = '';
	let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	let errorDetail = '';
	let isDarkTheme = false;
	let tableCode = '';
	let tableEnded = false;
	let tableMissing = false;
	let previousBodyBackground = '';
	let previousBodyColor = '';
	let previousHtmlBackground = '';
	let previousHtmlColor = '';
	let previousLayoutBackground = '';
	let previousLayoutForeground = '';

	/**
	 * Applies light/dark theme colors to the document and stream layout CSS variables.
	 * Keeps the overlay visually coherent even when it is opened in a dedicated tab/window.
	 * @returns {void}
	 */
	const applyDocumentTheme = () => {
		if (typeof document === 'undefined') return;
		const background = isDarkTheme ? 'rgb(0 0 0)' : 'rgb(241 245 249)';
		const color = isDarkTheme ? 'rgb(255 255 255)' : 'rgb(15 23 42)';
		document.body.style.backgroundColor = background;
		document.body.style.color = color;
		document.documentElement.style.backgroundColor = background;
		document.documentElement.style.color = color;
		document.documentElement.style.setProperty('--stream-layout-bg', background);
		document.documentElement.style.setProperty('--stream-layout-fg', color);
	};

	/**
	 * Resolves the relay base URL from query string first, then local storage settings.
	 * Supports both modern (`appSettings`) and legacy (`streamSettings`) persistence keys.
	 * @returns {string} Normalized relay base URL without trailing slash, or empty string.
	 */
	const getConfiguredServerBaseUrl = () => {
		if (typeof window === 'undefined') return '';

		const params = new URLSearchParams(window.location.search);
		const serverFromQuery = params.get('server')?.trim();
		if (serverFromQuery) return serverFromQuery.replace(/\/$/, '');
		const endpointFromQuery = params.get('endpoint')?.trim();
		if (endpointFromQuery) {
			try {
				const endpointUrl = new URL(endpointFromQuery);
				return `${endpointUrl.origin}${endpointUrl.pathname.replace(/\/api\/stream\/?$/, '')}`.replace(
					/\/$/,
					''
				);
			} catch {
				// ignore
			}
		}

		try {
			const rawSettings = localStorage.getItem('appSettings');
			if (rawSettings) {
				const parsed = JSON.parse(rawSettings) as { remoteServerUrl?: string };
				const remoteServerUrl = parsed?.remoteServerUrl?.trim();
				if (remoteServerUrl) return remoteServerUrl.replace(/\/$/, '');
			}

			const legacyRawSettings = localStorage.getItem('streamSettings');
			if (legacyRawSettings) {
				const legacyParsed = JSON.parse(legacyRawSettings) as { remoteServerUrl?: string };
				const legacyRemoteUrl = legacyParsed?.remoteServerUrl?.trim();
				if (legacyRemoteUrl) return legacyRemoteUrl.replace(/\/$/, '');
			}

			return '';
		} catch {
			return '';
		}
	};

	/**
	 * Normalizes relay payload formats into the internal `StreamGameState` shape.
	 * Accepts both array-based fields and legacy flat `namePlayerX`/`lifePlayerX` keys.
	 * @param {unknown} payload Raw SSE payload parsed from JSON.
	 * @returns {StreamGameState | null} Normalized state, or `null` when payload is invalid.
	 */
	const normalizePayload = (payload: unknown): StreamGameState | null => {
		if (!payload || typeof payload !== 'object') {
			// console.warn('Invalid payload format: not an object', payload);
			return null;
		}

		const candidate = payload as Partial<StreamGameState> & Record<string, unknown>;
		const playerCount = Math.max(
			2,
			Math.min(8, Number(candidate.playerCount ?? state.playerCount ?? 2))
		);

		const namesFromArray = Array.isArray(candidate.names)
			? candidate.names.map((name) => String(name ?? ''))
			: [];
		const livesFromArray = Array.isArray(candidate.lifeTotals)
			? candidate.lifeTotals.map((life) => Number(life ?? 0))
			: [];

		const names = Array.from({ length: MAX_STREAM_PLAYERS }, (_, index) => {
			return (
				namesFromArray[index] ||
				String(candidate[`namePlayer${index + 1}`] ?? '') ||
				`Player ${index + 1}`
			);
		});

		const lifeTotals = Array.from({ length: MAX_STREAM_PLAYERS }, (_, index) => {
			const fromArray = livesFromArray[index];
			if (Number.isFinite(fromArray)) return fromArray;
			const fromFlat = Number(candidate[`lifePlayer${index + 1}`] ?? 0);
			return Number.isFinite(fromFlat) ? fromFlat : 0;
		});

		// console.warn('Normalized payload', { candidate, normalized: { playerCount, names, lifeTotals } });

		return {
			playerCount,
			currentTurn: Number(candidate.currentTurn ?? -1),
			updatedAt: Number(candidate.updatedAt ?? Date.now()),
			names,
			lifeTotals,
			namePlayer1: names[0],
			namePlayer2: names[1],
			namePlayer3: names[2],
			namePlayer4: names[3],
			namePlayer5: names[4],
			namePlayer6: names[5],
			namePlayer7: names[6],
			namePlayer8: names[7],
			lifePlayer1: lifeTotals[0],
			lifePlayer2: lifeTotals[1],
			lifePlayer3: lifeTotals[2],
			lifePlayer4: lifeTotals[3],
			lifePlayer5: lifeTotals[4],
			lifePlayer6: lifeTotals[5],
			lifePlayer7: lifeTotals[6],
			lifePlayer8: lifeTotals[7],
			players: Array.isArray(candidate.players)
				? (candidate.players as StreamPlayer[]).slice(0, MAX_STREAM_PLAYERS)
				: undefined,
			monarch: Number(candidate.monarch ?? -1),
			initiative: Number(candidate.initiative ?? -1)
		};
	};

	/**
	 * Clears the pending reconnect timeout after stream failure.
	 * @returns {void}
	 */
	const clearReconnectTimer = () => {
		if (reconnectTimer) {
			clearTimeout(reconnectTimer);
			reconnectTimer = null;
		}
	};

	/**
	 * Detects HTTPS page -> HTTP relay combinations that browsers block as mixed content.
	 * @param {string} baseUrl Relay base URL configured by the user.
	 * @returns {boolean} `true` when the connection would be blocked by browser security policy.
	 */
	const isMixedContentBlocked = (baseUrl: string) => {
		if (typeof window === 'undefined') return false;
		try {
			const relayUrl = new URL(baseUrl);
			return window.location.protocol === 'https:' && relayUrl.protocol === 'http:';
		} catch {
			return false;
		}
	};

	/**
	 * Opens the SSE connection to the relay and keeps local UI state in sync.
	 * Handles initial connect, payload validation, disconnections and automatic retry.
	 * @returns {void}
	 */
	const connectToStream = () => {
		clearReconnectTimer();
		source?.close();
		source = null;
		errorDetail = '';

		const baseUrl = getConfiguredServerBaseUrl();
		if (!baseUrl) {
			status = 'error';
			errorDetail = 'Aucune URL de relais configurée.';
			return;
		}

		if (isMixedContentBlocked(baseUrl)) {
			status = 'error';
			errorDetail =
				"Connexion bloquée : page HTTPS vers relais HTTP (mixed content). Ouvre l'overlay en HTTP local ou expose le relais en HTTPS.";
			return;
		}

		endpoint = tableCode
			? `${baseUrl}/api/tables/${encodeURIComponent(tableCode)}/stream`
			: `${baseUrl}/api/stream`;
		status = 'connecting';
		source = new EventSource(endpoint);

		source.onopen = () => {
			status = 'connected';
			errorDetail = '';
		};

		source.onmessage = (event) => {
			let normalized: StreamGameState | null = null;
			try {
				const raw = JSON.parse(event.data);
				if (raw && raw.ended === true) {
					tableEnded = true;
					source?.close();
					source = null;
					return;
				}
				normalized = normalizePayload(raw);
			} catch {
				normalized = null;
			}
			if (!normalized) {
				status = 'error';
				errorDetail = 'Payload SSE invalide reçu depuis le relais.';
				return;
			}
			state = normalized;
			status = 'connected';
			errorDetail = '';
		};

		source.onerror = () => {
			status = 'error';
			errorDetail = 'Connexion SSE interrompue, reconnexion en cours…';
			source?.close();
			source = null;
			clearReconnectTimer();
			// Fixed retry interval keeps behavior predictable for stream overlays used in OBS.
			// For shared tables, first check the table still exists so we can stop retrying.
			if (tableCode && !tableEnded) {
				fetch(`${baseUrl}/api/tables/${encodeURIComponent(tableCode)}`)
					.then((r) => {
						if (r.status === 404) tableMissing = true;
					})
					.catch(() => undefined);
			}
			reconnectTimer = setTimeout(() => {
				if (!tableMissing && !tableEnded) connectToStream();
			}, 2000);
		};
	};

	$: visiblePlayers = () => {
		const count = Math.max(2, Math.min(8, state.playerCount || 2));
		return Array.from({ length: count }, (_, index) => {
			const d = state.players?.[index];
			return {
				index,
				name: d?.name ?? state.names[index] ?? `Player ${index + 1}`,
				life: d?.life ?? state.lifeTotals[index] ?? 0,
				isCurrent: state.currentTurn === index,
				color: d?.color ?? '',
				art: typeof d?.art === 'string' && /^https:\/\/[^\s"'()]+$/.test(d.art) ? d.art : null,
				poison: d?.poison ?? 0,
				commanderDamage: Array.isArray(d?.commanderDamage) ? d!.commanderDamage : [],
				commandTax: d?.commandTax ?? 0,
				energy: d?.energy ?? 0,
				experience: d?.experience ?? 0,
				isDead: !!d?.isDead,
				isMonarch: state.monarch === index,
				hasInitiative: state.initiative === index,
				creatures: (Array.isArray(d?.creatures) ? d!.creatures : []) as Creature[]
			};
		});
	};

	$: maxCreatureRows = (() => {
		const n = Math.max(2, Math.min(8, state.playerCount || 2));
		return n <= 2 ? 8 : n <= 3 ? 7 : n <= 4 ? 4 : 3;
	})();

	const gridColumns = (n: number) => (n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : 4);

	onMount(() => {
		if (typeof document !== 'undefined') {
			previousBodyBackground = document.body.style.backgroundColor;
			previousBodyColor = document.body.style.color;
			previousHtmlBackground = document.documentElement.style.backgroundColor;
			previousHtmlColor = document.documentElement.style.color;
			previousLayoutBackground =
				document.documentElement.style.getPropertyValue('--stream-layout-bg');
			previousLayoutForeground =
				document.documentElement.style.getPropertyValue('--stream-layout-fg');
		}
		const params = new URLSearchParams(window.location.search);
		tableCode = (params.get('table') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
		if (tableCode || params.get('theme') === 'dark') isDarkTheme = true;
		applyDocumentTheme();
		connectToStream();
	});

	$: applyDocumentTheme();

	onDestroy(() => {
		clearReconnectTimer();
		source?.close();
		// Restore the previous shell theme so leaving /stream does not leak styling
		// into the main interactive application route.
		if (typeof document !== 'undefined') {
			document.body.style.backgroundColor = previousBodyBackground;
			document.body.style.color = previousBodyColor;
			document.documentElement.style.backgroundColor = previousHtmlBackground;
			document.documentElement.style.color = previousHtmlColor;
			document.documentElement.style.setProperty('--stream-layout-bg', previousLayoutBackground);
			document.documentElement.style.setProperty('--stream-layout-fg', previousLayoutForeground);
		}
	});
</script>

<div
	class="relative h-full w-full box-border p-4 flex flex-col justify-between gap-4 transition-colors duration-300 overflow-hidden px-8"
	style="width: 100vw; margin-left: calc(50% - 50vw); margin-right: calc(50% - 50vw);"
	class:bg-black={isDarkTheme}
	class:text-white={isDarkTheme}
	class:bg-slate-100={!isDarkTheme}
	class:text-slate-900={!isDarkTheme}
>
	<div class="flex items-center justify-between text-3xl font-black tracking-widest">
		<div>
			<h1 class="text-4xl">MTG Table</h1>
			<h2 class="text-lg" class:opacity-80={isDarkTheme} class:opacity-70={!isDarkTheme}>
				{#if tableCode}Table {tableCode}{:else}Stream Overlay{/if}
			</h2>
		</div>
		<div
			class="tabular-nums"
			class:text-green-300={status === 'connected'}
			class:text-green-700={status === 'connected' && !isDarkTheme}
			class:text-red-300={status === 'error'}
			class:text-red-700={status === 'error' && !isDarkTheme}
		>
			{status}
		</div>
	</div>

	<div
		class="grid gap-6 flex-1 min-h-0"
		style={`grid-template-columns: repeat(${gridColumns(visiblePlayers().length)}, minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr);`}
	>
		{#each visiblePlayers() as player (player.index)}
			<div
				class={`tv-panel rounded-2xl border text-center transition-colors duration-300 ${
					isDarkTheme ? 'border-white/20 bg-black/60' : 'border-slate-300 bg-white/80 shadow-md'
				} ${
					player.isCurrent
						? isDarkTheme
							? 'shadow-[0_0_50px_rgba(250,204,21,0.9)] border-yellow-300'
							: 'bg-amber-50/95 ring-4 ring-amber-400 shadow-[0_0_45px_rgba(245,158,11,0.9)]'
						: ''
				}`}
				class:dead={player.isDead}
			>
				{#if player.art}
					<div class="tv-art" style={`background-image:url("${player.art}")`}></div>
				{/if}
				{#if player.color && (player.art || isDarkTheme)}
					<div class="tv-tint" style={`background:${player.color}`}></div>
				{/if}
				<div class="tv-content" class:has-art={!!player.art}>
					<div class="flex items-center justify-between gap-2">
						<div class="text-4xl font-bold truncate">{player.name}</div>
						<div class="flex gap-1 flex-none">
							{#if player.isDead}<span class="badge out">OUT</span>{/if}
							{#if player.isMonarch}<span class="badge monarch">MONARCH</span>{/if}
							{#if player.hasInitiative}<span class="badge init">INITIATIVE</span>{/if}
							{#if player.commandTax}<span class="badge">TAX +{player.commandTax * 2}</span>{/if}
							{#if player.energy}<span class="badge">ENERGY {player.energy}</span>{/if}
							{#if player.experience}<span class="badge">EXP {player.experience}</span>{/if}
						</div>
					</div>
					<div class="tv-body" class:with-board={player.creatures.length > 0}>
						<div class="tv-lifebox">
							<div
								class="font-black tabular-nums leading-none"
								style={`font-size: ${player.creatures.length ? 'clamp(4rem, min(10cqw, 16cqh), 10rem)' : 'clamp(5rem, min(15cqw, 20cqh), 14rem)'}; white-space: nowrap;`}
							>
								{player.life}
							</div>
							<div class="flex flex-wrap justify-center gap-1 mt-1">
								{#if player.poison}<span class="chip" class:warn={player.poison >= 7}>Poison {player.poison}</span>{/if}
								{#each player.commanderDamage as dmg, src}
									{#if dmg > 0 && src !== player.index}
										<span class="chip" class:warn={dmg >= 15} class:deadly={dmg >= 21}
											>{state.players?.[src]?.name ?? state.names[src]} {dmg}</span
										>
									{/if}
								{/each}
							</div>
						</div>
						{#if player.creatures.length}
							<div class="tv-board">
								{#each player.creatures.slice(0, player.creatures.length > maxCreatureRows ? maxCreatureRows - 1 : maxCreatureRows) as c (c.id)}
									{@const st = getCreatureStats(c)}
									<div class="cr" class:tok={c.token}>
										<div class="thumb" style={c.art ? `background-image:url("${c.art}")` : ''}></div>
										<div class="cinfo">
											<div class="cname">
												{c.name}{#if c.qty > 1}<span class="qty">×{c.qty}</span>{/if}{#if c.counters}<span class="ctr" class:neg={c.counters < 0}
														>{Math.abs(c.counters)}× {c.counters > 0 ? '+1/+1' : '−1/−1'}</span
													>{/if}
											</div>
											<div class="plates">
												{#each st.keywords as k}<span class="plate">{k}</span>{/each}
												{#each st.eotKeywords as k}<span class="plate eot">{k}</span>{/each}
												{#each c.mods.filter((m) => m.p || m.t) as m (m.id)}
													<span class="plate {(m.p < 0 || m.t < 0) && !(m.p > 0 || m.t > 0) ? 'debuff' : 'buff'}" class:eot={m.eot}
														>{modLabel({ ...m, keywords: [] })}{m.eot ? ' EOT' : ''}</span
													>
												{/each}
											</div>
										</div>
										<div class="pt {st.trend}">{st.power}/{st.toughness}</div>
									</div>
								{/each}
								{#if player.creatures.length > maxCreatureRows}
									<div class="more">+{player.creatures.length - maxCreatureRows + 1} more</div>
								{/if}
							</div>
						{/if}
					</div>
				</div>
			</div>
		{/each}
	</div>

	{#if tableMissing}
		<div class="text-2xl text-center opacity-80">{$_('stream_table_not_found')}</div>
	{:else if tableEnded}
		<div class="text-2xl text-center opacity-80">{$_('stream_table_ended')}</div>
	{/if}

	{#if errorDetail && !tableMissing && !tableEnded}
		<div
			class="mt-4 mb-2 text-base"
			class:text-red-300={isDarkTheme}
			class:text-red-700={!isDarkTheme}
		>
			{errorDetail}
		</div>
	{/if}

	<div class="mt-2 flex items-center justify-between gap-4 text-sm">
		<div class="min-w-0 truncate" class:opacity-80={isDarkTheme} class:opacity-70={!isDarkTheme}>
			{#if endpoint}
				Endpoint URL:
				<a
					href={endpoint}
					target="_blank"
					rel="noopener noreferrer"
					class="underline decoration-1"
					class:text-blue-300={isDarkTheme}
					class:text-blue-700={!isDarkTheme}>{endpoint}</a
				>
			{/if}
		</div>
		<button
			type="button"
			on:click={() => (isDarkTheme = !isDarkTheme)}
			class={`inline-flex h-10 w-10 items-center justify-center rounded-full border text-xl transition-colors duration-200 ${
				isDarkTheme ? 'border-white/60 bg-black/60' : 'border-slate-400 bg-white/90'
			}`}
			title={isDarkTheme ? 'Passer au thème clair' : 'Passer au thème sombre'}
			aria-label={isDarkTheme ? 'Passer au thème clair' : 'Passer au thème sombre'}
		>
			{isDarkTheme ? '☀️' : '🌙'}
		</button>
	</div>
</div>

<style>
	.tv-panel { position: relative; overflow: hidden; container-type: size; min-height: 0; padding: 0; }
	.tv-panel.dead { opacity: 0.35; }
	.tv-art { position: absolute; inset: 0; background-size: cover; background-position: center 30%; }
	.tv-tint { position: absolute; inset: 0; opacity: 0.28; mix-blend-mode: normal; }
	.tv-content { position: relative; height: 100%; display: flex; flex-direction: column; padding: 1.5rem 1.75rem; }
	.tv-content.has-art { background: linear-gradient(180deg, rgba(0,0,0,.6), rgba(0,0,0,.25) 40%, rgba(0,0,0,.6)); color: #fff; text-shadow: 0 2px 10px rgba(0,0,0,.6); }
	.tv-body { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 0; gap: 1rem; }
	.tv-lifebox { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 0; }
	.tv-board { width: 58%; display: flex; flex-direction: column; justify-content: center; text-align: left; text-shadow: none; color: #fff; min-width: 0; }
	.badge { font-size: .8rem; font-weight: 800; letter-spacing: .06em; border-radius: .4rem; padding: .2rem .5rem; background: rgba(0,0,0,.55); color: #fff; text-shadow: none; }
	.badge.out { background: #c0392b; } .badge.monarch { background: #d4a72c; color: #241a00; } .badge.init { background: #7b4fc9; }
	.chip { font-size: 1.05rem; font-weight: 700; border-radius: 99px; padding: .15rem .7rem; background: rgba(0,0,0,.55); color: #fff; text-shadow: none; }
	.chip.warn { background: #b9770e; } .chip.deadly { background: #c0392b; }
	.cr { display: flex; align-items: center; background: rgba(8,10,14,.75); border-radius: .6rem; padding: .35rem .5rem; margin: .2rem 0; }
	.cr.tok { background: rgba(8,10,14,.6); }
	.thumb { width: 3rem; height: 2.2rem; border-radius: .35rem; background: #2a3040 center / cover; flex: none; margin-right: .55rem; }
	.cinfo { flex: 1; min-width: 0; }
	.cname { font-weight: 700; font-size: 1.1rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.qty { color: #ffd76b; margin-left: .35rem; }
	.ctr { color: #6ef09a; margin-left: .4rem; font-size: .9rem; } .ctr.neg { color: #ff8070; }
	.plates { display: flex; flex-wrap: wrap; margin-top: .15rem; }
	/* keyword name plates */
	.plate { font-size: .72rem; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; padding: .15rem .9rem; margin: .1rem .25rem .1rem 0;
		background: #e9dcc0; color: #2a2218; white-space: nowrap; clip-path: polygon(9% 0, 91% 0, 100% 50%, 91% 100%, 9% 100%, 0 50%); }
	.plate.eot { background: #f0c35a; color: #2e2100; }
	.plate.buff { background: #8fd3a8; color: #0f2a19; } .plate.buff.eot { background: #f0c35a; color: #2e2100; }
	.plate.debuff { background: #f0a39a; color: #3a0f0a; }
	/* chevron P/T counter */
	.pt { flex: none; width: 3.8rem; height: 2.7rem; margin-left: .5rem; display: flex; align-items: center; justify-content: center; padding-top: .25rem;
		font-weight: 800; font-size: 1.15rem; font-variant-numeric: tabular-nums; background: #5b6272; color: #fff;
		clip-path: polygon(0 0, 50% 22%, 100% 0, 100% 78%, 50% 100%, 0 78%); }
	.pt.up { background: #27a35a; } .pt.down { background: #c9412f; } .pt.mixed { background: #c98a1f; }
	.more { text-align: center; opacity: .8; font-size: .95rem; margin-top: .2rem; }
</style>
