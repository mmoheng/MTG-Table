import { derived } from 'svelte/store';
import { players, getCommanderDamageTotalsForPlayer, getCommandTaxTotalForPlayer } from './player';
import { appSettings, getPoisonLethalLimit } from './appSettings';
import { appState, type StreamGameState, type StreamPlayer } from './appState';
import { battlefield } from './battlefield';
import { colorToBg } from '$lib/components/colorToBg';

const MAX_STREAM_PLAYERS = 8;

/** Only share remote https art (never local uploads / data URLs, which can be huge or private). */
const shareableArt = (bg: App.Player.Data['backgroundImage']): string | null => {
	const first = Array.isArray(bg) ? bg[0] : bg;
	return typeof first === 'string' && /^https:\/\/[^\s"'()]+$/.test(first) && first.length < 600 ? first : null;
};

export const gameState = derived(
	[players, appSettings, appState, battlefield],
	([$players, $appSettings, $appState, $battlefield]) => {
		// Stream payload is always normalized to 8 slots. Keeping a fixed width simplifies
		// consumer code and avoids schema churn when player count changes during a session.
		const playerCount = $appSettings.playerCount ?? 4;
		const activePlayers = $players.slice(0, playerCount);
		const poisonLethal = getPoisonLethalLimit($appSettings.startingLifeTotal);

		const names = Array.from({ length: MAX_STREAM_PLAYERS }, (_, index) => {
			const player = activePlayers[index];
			return player?.playerName ?? `Player ${index + 1}`;
		});

		const lifeTotals = Array.from({ length: MAX_STREAM_PLAYERS }, (_, index) => {
			const player = activePlayers[index];
			return player?.lifeTotal ?? 0;
		});

		const detailed: StreamPlayer[] = activePlayers.map((p) => {
			const fx = p.statusEffects ?? {};
			const poison = p.poison ?? 0;
			const commanderDamage = getCommanderDamageTotalsForPlayer(p, playerCount);
			return {
				name: p.playerName || `Player ${p.id}`,
				life: p.lifeTotal,
				color: colorToBg(p.color),
				art: shareableArt(p.backgroundImage),
				poison,
				commanderDamage,
				commandTax: getCommandTaxTotalForPlayer(p),
				energy: Number(fx.energy ?? 0) || 0,
				experience: Number(fx.experience ?? 0) || 0,
				isDead:
					!!p.isDead ||
					fx.ko === true ||
					poison >= poisonLethal ||
					commanderDamage.some((d) => d >= 21) ||
					(p.lifeTotal <= 0 && !($appSettings.allowNegativeLife || p.allowNegativeLife)),
				creatures: $battlefield[String(p.id)] ?? []
			};
		});

		return {
			playerCount,
			currentTurn: $appState.currentTurn,
			updatedAt: Date.now(),
			names,
			lifeTotals,
			namePlayer1: names[0] ?? '',
			namePlayer2: names[1] ?? '',
			namePlayer3: names[2] ?? '',
			namePlayer4: names[3] ?? '',
			namePlayer5: names[4] ?? '',
			namePlayer6: names[5] ?? '',
			namePlayer7: names[6] ?? '',
			namePlayer8: names[7] ?? '',
			lifePlayer1: lifeTotals[0] ?? 0,
			lifePlayer2: lifeTotals[1] ?? 0,
			lifePlayer3: lifeTotals[2] ?? 0,
			lifePlayer4: lifeTotals[3] ?? 0,
			lifePlayer5: lifeTotals[4] ?? 0,
			lifePlayer6: lifeTotals[5] ?? 0,
			lifePlayer7: lifeTotals[6] ?? 0,
			lifePlayer8: lifeTotals[7] ?? 0,
			players: detailed,
			monarch: activePlayers.findIndex((p) => p.statusEffects?.monarch === true),
			initiative: activePlayers.findIndex((p) => p.statusEffects?.initiative === true)
		} satisfies StreamGameState;
	}
);
