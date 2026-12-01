<script lang="ts">
	import Menu from '../components/menu/Menu.svelte';
	import { appState } from '$lib/store/appState';
	import PlayerVertical from '$lib/components/player/PlayerVertical.svelte';
	import DraggablePlayerSlot from '$lib/components/player/DraggablePlayerSlot.svelte';

	/** 3–8 players. Phones/iPads held sideways: half the seats along the top edge facing up
	 * the table, the rest along the bottom edge facing the holder, menu across the middle. */
	export let playerCount: number;

	// Seats are numbered clockwise in turn order, like the portrait layouts:
	// seat 1 bottom-left, up to the top row (left → right), then back along the bottom (right → left).
	$: topCount = Math.ceil(playerCount / 2);
	$: topSeats = Array.from({ length: topCount }, (_, i) => i + 2);
	$: bottomSeats = [
		1,
		...Array.from({ length: playerCount - topCount - 1 }, (_, i) => playerCount - i)
	];
</script>

<div class="flex flex-col justify-between relative h-full" data-dnd-layout>
	{#if !$appState.isMenuOpen}
		<div class="w-full flex gap-2 bg-black sticky top-0 h-full min-h-0">
			{#each topSeats as seat (seat)}
				<div class="h-full min-w-0" style="flex: 1 1 0;">
					<DraggablePlayerSlot className="w-full h-full" seatId={seat}>
						<PlayerVertical orientation="down" id={seat} />
					</DraggablePlayerSlot>
				</div>
			{/each}
		</div>
	{/if}

	<div class="flex-grow">
		<Menu />
	</div>

	{#if !$appState.isMenuOpen}
		<div class="w-full flex gap-2 bg-black sticky bottom-0 pb-2 h-full min-h-0">
			{#each bottomSeats as seat (seat)}
				<div class="h-full min-w-0" style="flex: 1 1 0;">
					<DraggablePlayerSlot className="w-full h-full" seatId={seat}>
						<PlayerVertical orientation="up" id={seat} />
					</DraggablePlayerSlot>
				</div>
			{/each}
		</div>
	{/if}
</div>
