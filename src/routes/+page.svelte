<script lang="ts">
	import { appSettings } from '$lib/store/appSettings';
	import { appState, toggleIsMenuOpen, type StreamGameState } from '$lib/store/appState';
	import { gameState } from '$lib/store/streamGameState';
	import { getStreamTarget } from '$lib/store/sharedTable';
	import { pushState } from '$app/navigation';
	import { derived, get } from 'svelte/store';
	import TwoPlayerLayout from '$lib/layouts/TwoPlayerLayout.svelte';
	import ThreePlayerLayout from '$lib/layouts/ThreePlayerLayout.svelte';
	import ThreePlayerLayoutTwo from '$lib/layouts/ThreePlayerLayoutTwo.svelte';
	import FourPlayerLayoutOne from '$lib/layouts/FourPlayerLayoutOne.svelte';
	import FourPlayerLayoutTwo from '$lib/layouts/FourPlayerLayoutTwo.svelte';
	import FivePlayerLayout from '$lib/layouts/FivePlayerLayout.svelte';
	import SixPlayerLayoutOne from '$lib/layouts/SixPlayerLayoutOne.svelte';
	import SixPlayerLayoutTwo from '$lib/layouts/SixPlayerLayoutTwo.svelte';
	import SevenPlayerLayout from '$lib/layouts/SevenPlayerLayout.svelte';
	import EightPlayerLayout from '$lib/layouts/EightPlayerLayout.svelte';
	import EightPlayerLayoutSides from '$lib/layouts/EightPlayerLayoutSides.svelte';
	import {
		playerModalData,
		randomizerModalData,
		confirmModalData,
		historyModalData,
		scryfallModalData
	} from '$lib/store/modal';
	import { emblemModalOpen, emblemState } from '$lib/store/emblem';
	import RandomizerModal from '$lib/components/modals/randomizerModal/RandomizerModal.svelte';
	import FirstPlayerTouchSelectionModal from '$lib/components/modals/firstPlayerTouchSelectionModal/FirstPlayerTouchSelectionModal.svelte';
	import PlayerDataModal from '$lib/components/modals/playerDataModal/PlayerDataModal.svelte';
	import ConfirmModal from '$lib/components/modals/confirmModal/ConfirmModal.svelte';
	import EmblemModal from '$lib/components/modals/emblemModal/EmblemModal.svelte';
	import HistoryModal from '$lib/components/modals/historyModal/HistoryModal.svelte';
	import PlanechaseModal from '$lib/components/modals/planechaseModal/PlanechaseModal.svelte';
	import { planechaseState } from '$lib/store/planechase';
	import ArchenemyModal from '$lib/components/modals/archenemyModal/ArchenemyModal.svelte';
	import { archenemyState } from '$lib/store/archenemy';
	import DayNightShowcase from '$lib/components/menu/subcomponents/dayNight/DayNightShowcase.svelte';
	import ScryfallModal from '$lib/components/modals/scryfallModal/ScryfallModal.svelte';
	import CoinFlipModal from '$lib/components/modals/coinFlipModal/CoinFlipModal.svelte';
	import { coinFlipModalOpen } from '$lib/store/coinFlipStore';
	import SyncModal from '$lib/components/modals/syncModal/SyncModal.svelte';
	import { syncModalOpen } from '$lib/store/modal';

	$: innerWidth = 0;
	import { onMount, onDestroy } from 'svelte';

	import '../lib/utils/i18n.js'; // Importation pour initialiser i18n

	import { initWakeLock, setKeepAwake, stopWakeLockManager } from '$lib/utils/wakeLock';

	let unsubscribeAppSettings: (() => void) | null = null;
	let unsubscribeStreamSync: (() => void) | null = null;
	let unsubscribeBackButtonMenuHandler: (() => void) | null = null;
	let streamDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	let streamSyncAbortController: AbortController | null = null;
	let lastSentSignature = '';
	let hasMenuHistoryEntry = false;
	let innerHeight = 0;
	// Screen rotation (0, 90, 180, 270) on touch devices where the portrait lock isn't honored
	// (iPhone/iPad Safari, most mobile browsers). The table is laid out for a phone lying flat,
	// so when the phone turns sideways we turn the table with it: each panel keeps facing the
	// same edge of the phone, i.e. the same player.
	let screenAngle = 0;
	let isTouchDevice = false;
	let removeOrientationListeners: (() => void) | null = null;

	/** Current screen rotation in degrees, normalized to 0/90/180/270. */
	const readScreenAngle = () => {
		if (typeof window === 'undefined') return 0;
		// iOS Safari: window.orientation is 90 (turned counter-clockwise) or -90 (clockwise).
		const legacy = (window as Window & { orientation?: number }).orientation;
		const angle = typeof legacy === 'number' ? legacy : (window.screen?.orientation?.angle ?? 0);
		return (((Math.round(angle / 90) * 90) % 360) + 360) % 360;
	};

	const watchScreenRotation = () => {
		isTouchDevice = window.matchMedia?.('(pointer: coarse)').matches ?? false;
		const update = () => {
			screenAngle = readScreenAngle();
		};
		update();
		window.addEventListener('orientationchange', update);
		window.addEventListener('resize', update);
		window.screen?.orientation?.addEventListener?.('change', update);
		removeOrientationListeners = () => {
			window.removeEventListener('orientationchange', update);
			window.removeEventListener('resize', update);
			window.screen?.orientation?.removeEventListener?.('change', update);
		};
	};

	$: isSideways = isTouchDevice && (screenAngle === 90 || screenAngle === 270) && innerWidth > innerHeight;
	$: tableStyle = isSideways
		? `position: fixed; top: 50%; left: 50%; width: ${innerHeight}px; height: ${innerWidth}px; max-width: none; ` +
			// overflow: hidden makes this box the scroll container, so the layouts' sticky
			// top/bottom rows pin to the turned table instead of the (shorter) real screen.
			`transform: translate(-50%, -50%) rotate(${-screenAngle}deg); overflow: hidden; z-index: 0;`
		: `max-width: ${innerWidth}px;`;
	let isSyncingMenuHistory = false;

	// This derived store is intentionally minimal: only setting/game fragments needed
	// for relay sync are observed, which avoids accidental network chatter from unrelated UI updates.

	const streamSyncState = derived([appSettings, gameState], ([$appSettings, $gameState]) => ({
		appSettings: $appSettings,
		gameState: $gameState
	}));


	/**
	 * Builds a stable signature to detect meaningful stream state changes.
	 * Only fields relevant to remote overlays are included to avoid redundant POSTs.
	 * @param {StreamGameState} state Current aggregated game state snapshot.
	 * @returns {string} JSON signature used by the debounce/deduplication layer.
	 */
	const getGameStateSignature = (state: StreamGameState) => {
		// Everything except the timestamp: life, turn, counters, creatures and buffs all matter
		// to the TV / spectator view.
		const { updatedAt: _ignored, ...rest } = state;
		return JSON.stringify(rest);
	};

	/**
	 * Pushes a synthetic history entry when the side menu opens.
	 * This lets Android/browser Back close the menu first instead of leaving the page.
	 * @returns {void}
	 */
	const pushMenuHistoryEntry = () => {
		if (typeof window === 'undefined' || hasMenuHistoryEntry) return;
		try {
			// We inject a synthetic browser history entry so Android/back gesture closes
			// the in-app menu first, instead of immediately leaving/reloading the app shell.
			const currentState =
				window.history.state && typeof window.history.state === 'object'
					? window.history.state
					: {};
			pushState('', { ...currentState, __mtgMenuOpen: true });
			hasMenuHistoryEntry = true;
		} catch {
			// ignore
		}
	};

	/**
	 * Pops the synthetic menu history entry previously inserted by `pushMenuHistoryEntry`.
	 * Uses a guard flag to distinguish intentional history sync from real user navigation.
	 * @returns {void}
	 */
	const popMenuHistoryEntry = () => {
		if (typeof window === 'undefined' || !hasMenuHistoryEntry) return;
		isSyncingMenuHistory = true;
		window.history.back();
	};

	/**
	 * Handles `popstate` and maps Back behavior to menu state transitions.
	 * If menu is open, closes it; otherwise only clears internal sync flags.
	 * @returns {void}
	 */
	const handleBackNavigation = () => {
		if (!get(appState).isMenuOpen) {
			if (isSyncingMenuHistory) {
				hasMenuHistoryEntry = false;
				isSyncingMenuHistory = false;
			}
			return;
		}

		isSyncingMenuHistory = true;
		hasMenuHistoryEntry = false;
		toggleIsMenuOpen('');
	};

	/**
	 * Attempts to lock the app in portrait mode on supported browsers/WebViews.
	 * Failures are intentionally swallowed because support depends on install/fullscreen context.
	 * @returns {Promise<void>}
	 */
	const lockPortraitOrientation = async () => {
		if (typeof window === 'undefined') return;
		const orientationApi = window.screen?.orientation as
			| (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
			| undefined;
		if (typeof orientationApi?.lock !== 'function') return;

		try {
			await orientationApi.lock('portrait-primary');
		} catch {
			// Some browsers/WebViews only allow this in installed or fullscreen contexts.
		}
	};

	/**
	 * Sends the latest game snapshot to the configured relay server.
	 * Aborts any in-flight request so only the most recent state is delivered.
	 * @param {StreamGameState} payload Serialized game payload consumed by stream clients.
	 * @returns {Promise<void>} Resolves when the request completes or is intentionally aborted.
	 * @throws {Error} Throws on non-OK HTTP responses before being handled by the local catch block.
	 */
	const postStreamUpdate = async (payload: StreamGameState) => {
		const target = getStreamTarget();
		if (!target) return;

		if (streamSyncAbortController) {
			streamSyncAbortController.abort();
		}

		streamSyncAbortController = new AbortController();

		try {
			const response = await fetch(target.url, {
				method: 'POST',
				headers: target.headers,
				body: JSON.stringify(payload),
				signal: streamSyncAbortController.signal
			});

			if (!response.ok) {
				throw new Error(`Stream sync failed with status ${response.status}`);
			}
		} catch (error) {
			if ((error as Error).name !== 'AbortError') {
				lastSentSignature = '';
				console.error('Stream sync error:', error);
			}
		}
	};

	onMount(() => {
		initWakeLock();
		void lockPortraitOrientation();
		watchScreenRotation();
		window.addEventListener('popstate', handleBackNavigation);
		// subscribe to appSettings.preventScreenSleep and apply
		unsubscribeAppSettings = appSettings.subscribe((s) => {
			setKeepAwake(!!s.preventScreenSleep);
		});

		unsubscribeBackButtonMenuHandler = appState.subscribe((state) => {
			if (state.isMenuOpen) {
				if (!isSyncingMenuHistory) {
					pushMenuHistoryEntry();
				}
				return;
			}

			if (isSyncingMenuHistory) {
				isSyncingMenuHistory = false;
				return;
			}

			if (hasMenuHistoryEntry) {
				popMenuHistoryEntry();
			}
		});

		unsubscribeStreamSync = streamSyncState.subscribe(({ appSettings, gameState }) => {
			if (!appSettings.isStreamMode) return;
			if (!appSettings.remoteServerUrl?.trim()) return;

			// Include the destination so starting a new table always sends the current game right away.
			const signature = `${appSettings.remoteServerUrl}|${appSettings.tableCode ?? ''}|${getGameStateSignature(gameState)}`;
			if (signature === lastSentSignature) return;

			if (streamDebounceTimer) {
				clearTimeout(streamDebounceTimer);
			}

			// Debounce + signature dedupe protects the relay from bursts when multiple stores
			// update during one user gesture (life, turn and history updates can happen together).
			streamDebounceTimer = setTimeout(() => {
				lastSentSignature = signature;
				void postStreamUpdate(gameState);
			}, 250);
		});
	});

	onDestroy(() => {
		unsubscribeAppSettings?.();
		unsubscribeStreamSync?.();
		unsubscribeBackButtonMenuHandler?.();
		window.removeEventListener('popstate', handleBackNavigation);
		removeOrientationListeners?.();
		if (streamDebounceTimer) {
			clearTimeout(streamDebounceTimer);
		}
		streamSyncAbortController?.abort();
		stopWakeLockManager();
	});
</script>

<svelte:window bind:innerWidth bind:innerHeight />

<div class="w-full bg-black px-1 pt-2 relative" class:h-full={isSideways} style={tableStyle}>
	{#if $appSettings.playerCount === 2}
		<TwoPlayerLayout />
	{:else if $appSettings.playerCount === 3}
		{#if $appSettings.threePlayerLayout === 'inverted'}
			<ThreePlayerLayoutTwo />
		{:else}
			<ThreePlayerLayout />
		{/if}
	{:else if $appSettings.playerCount === 4}
		{#if $appSettings.fourPlayerLayout === 'stacked'}
			<FourPlayerLayoutTwo />
		{:else}
			<FourPlayerLayoutOne />
		{/if}
	{:else if $appSettings.playerCount === 5}
		<FivePlayerLayout />
	{:else if $appSettings.playerCount === 6}
		{#if $appSettings.sixPlayerLayout === 'two'}
			<SixPlayerLayoutTwo />
		{:else}
			<SixPlayerLayoutOne />
		{/if}
	{:else if $appSettings.playerCount === 7}
		<SevenPlayerLayout />
	{:else if $appSettings.playerCount === 8}
		{#if $appSettings.eightPlayerLayout === 'sides'}
			<EightPlayerLayoutSides />
		{:else}
			<EightPlayerLayout />
		{/if}
	{/if}
	{#if $randomizerModalData.isOpen}
		<RandomizerModal />
	{/if}
	{#if $playerModalData.isOpen}
		<PlayerDataModal />
	{/if}
	{#if $confirmModalData.isOpen}
		<ConfirmModal />
	{/if}
	{#if $emblemModalOpen && $emblemState.selected}
		<EmblemModal />
	{/if}
	{#if $historyModalData.isOpen}
		<HistoryModal />
	{/if}
	{#if $planechaseState.isOpen}
		<PlanechaseModal />
	{/if}
	{#if $archenemyState.isOpen}
		<ArchenemyModal />
	{/if}
	{#if $scryfallModalData.isOpen}
		<ScryfallModal />
	{/if}
	{#if $coinFlipModalOpen}
		<CoinFlipModal />
	{/if}
	{#if $syncModalOpen}
		<SyncModal />
	{/if}
	<DayNightShowcase />
	<FirstPlayerTouchSelectionModal />
</div>
