<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { battlefield, getCreatureStats, modLabel, type Creature } from '$lib/store/battlefield';
	import { openPlayerModal } from '$lib/store/modal';

	/** Compact view of a player's creatures on their life panel: name, final P/T, and buffs. */
	export let playerId: number;
	export let max = 3;
	/** Extra rotation so the text faces the seat (sideways panels lay out their status row
	 * vertically, and one side of the table needs it flipped, like the other status chips). */
	export let rotation = '0deg';

	$: creatures = ($battlefield[String(playerId)] ?? []) as Creature[];
	$: shown = max > 0 ? creatures.slice(-max).reverse() : []; // newest first
	$: hidden = creatures.length - shown.length;

	const shortName = (name: string) => (name.length > 16 ? `${name.slice(0, 15)}…` : name);
	const buffText = (c: Creature) => {
		const parts: string[] = [];
		if (c.counters) parts.push(`${c.counters > 0 ? '+' : '−'}${Math.abs(c.counters)} ctr`);
		for (const m of c.mods) parts.push(`${modLabel(m)}${m.eot ? ' EOT' : ''}`);
		return parts.join(' · ');
	};
</script>

{#if creatures.length}
	<div
		class="board-strip"
		style="transform: rotate({rotation});"
		title={$_('bf_tooltip_board')}
		role="button"
		tabindex="0"
		on:click|stopPropagation={() => openPlayerModal(playerId, 'battlefield')}
		on:keydown={(e) => e.key === 'Enter' && openPlayerModal(playerId, 'battlefield')}
	>
		{#each shown as c (c.id)}
			{@const st = getCreatureStats(c)}
			{@const buffs = buffText(c)}
			<div class="cr">
				<div class="txt">
					<div class="nm">
						{shortName(c.name)}{#if c.qty > 1}<span class="qty"> ×{c.qty}</span>{/if}
					</div>
					{#if buffs || st.keywords.length}
						<!-- buffs already name the keywords they grant until end of turn, so only add permanent ones -->
						<div class="bf">
							{buffs}{#if buffs && st.keywords.length}
								·
							{/if}{st.keywords.join(', ')}
						</div>
					{/if}
				</div>
				<div class="pt {st.trend}">{st.power}/{st.toughness}</div>
			</div>
		{/each}
		{#if hidden > 0}<div class="more">
				{shown.length ? `+${hidden}` : `${$_('bf_tab')} (${hidden})`}
			</div>{/if}
	</div>
{/if}

<style>
	.board-strip {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		pointer-events: auto;
		max-width: 15rem;
	}
	.cr {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		background: rgba(10, 12, 18, 0.72);
		border-radius: 0.5rem;
		padding: 0.15rem 0.3rem 0.15rem 0.5rem;
		color: #fff;
	}
	.txt {
		min-width: 0;
		flex: 1;
		line-height: 1.1;
	}
	.nm {
		font-size: 0.78rem;
		font-weight: 700;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.qty {
		color: #ffd76b;
	}
	.bf {
		font-size: 0.62rem;
		font-weight: 700;
		color: #f0c35a;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* chevron P/T, same shape as the printed counters */
	.pt {
		flex: none;
		width: 2.5rem;
		height: 1.8rem;
		display: flex;
		align-items: center;
		justify-content: center;
		padding-top: 0.15rem;
		font-weight: 800;
		font-size: 0.8rem;
		font-variant-numeric: tabular-nums;
		background: #5b6272;
		color: #fff;
		clip-path: polygon(0 0, 50% 22%, 100% 0, 100% 78%, 50% 100%, 0 78%);
	}
	.pt.up {
		background: #27a35a;
	}
	.pt.down {
		background: #c9412f;
	}
	.pt.mixed {
		background: #c98a1f;
	}
	.more {
		font-size: 0.7rem;
		font-weight: 700;
		color: #fff;
		background: rgba(10, 12, 18, 0.72);
		border-radius: 0.5rem;
		padding: 0.1rem 0.4rem;
		align-self: flex-start;
	}
</style>
