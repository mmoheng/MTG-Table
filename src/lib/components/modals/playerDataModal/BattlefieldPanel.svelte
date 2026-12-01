<script lang="ts">
	import { _ } from 'svelte-i18n';
	import {
		battlefield,
		addCreature,
		removeCreature,
		changeCreatureCounters,
		changeCreatureQty,
		editCreature,
		toggleCreatureKeyword,
		addCreatureMod,
		removeCreatureMod,
		clearPlayerBattlefield,
		getCreatureStats,
		formatPtChange,
		modLabel,
		normalizeScryfallKeywords,
		COMMON_KEYWORDS,
		type Creature
	} from '$lib/store/battlefield';
	import { autocompleteCardNames, fetchCreatureByName } from '$lib/utils/scryfall';
	import { vibrate } from '$lib/utils/haptics';

	export let playerId: number;

	const BUFFS: [number, number][] = [
		[1, 1], [2, 2], [3, 3], [4, 4],
		[1, 0], [0, 1], [2, 0], [0, 2],
		[-1, -1], [-2, -2], [-1, 0], [0, -1]
	];
	const TOKENS: [number, number][] = [[1, 1], [2, 2], [3, 3], [4, 4], [0, 1], [5, 5]];

	let cardName = '';
	let suggestions: string[] = [];
	let suggestTimer: ReturnType<typeof setTimeout> | null = null;
	let suggestSeq = 0;
	let adding = false;
	let message = '';
	let showCustomToken = false;
	let tokenName = '';
	let tokenP: number | null = null;
	let tokenT: number | null = null;

	// which creature (or 'all') has an open picker, and which kind
	let pickerFor: string | null = null;
	let pickerKind: 'buff' | 'keyword' | 'edit' = 'buff';
	let untilEndOfTurn = true;
	let customP: number | null = null;
	let customT: number | null = null;
	let customKeyword = '';
	let editName = '';
	let editP = 0;
	let editT = 0;

	$: creatures = ($battlefield[String(playerId)] ?? []) as Creature[];
	$: newestFirst = [...creatures].reverse();

	const flash = (text: string) => {
		message = text;
		setTimeout(() => {
			if (message === text) message = '';
		}, 3500);
	};

	const onNameInput = () => {
		if (suggestTimer) clearTimeout(suggestTimer);
		const q = cardName;
		suggestTimer = setTimeout(async () => {
			const seq = ++suggestSeq;
			const names = await autocompleteCardNames(q);
			if (seq === suggestSeq) suggestions = names;
		}, 220);
	};

	const addFromScryfall = async (name = cardName) => {
		if (!name.trim() || adding) return;
		adding = true;
		suggestions = [];
		const card = await fetchCreatureByName(name);
		adding = false;
		if (!card) return flash($_('bf_not_found'));
		addCreature(playerId, {
			name: card.name,
			power: card.power ?? 0,
			toughness: card.toughness ?? 0,
			art: card.art,
			keywords: normalizeScryfallKeywords(card.keywords)
		});
		vibrate(10);
		if (card.power == null) flash($_('bf_no_pt'));
		else if (card.hasVariablePT) flash($_('bf_variable_pt'));
		cardName = '';
	};

	const addToken = (p: number, t: number, name?: string) => {
		addCreature(playerId, { name: name?.trim() || `${p}/${t} Token`, power: p, toughness: t, token: true });
		vibrate(10);
	};

	const openPicker = (id: string, kind: typeof pickerKind) => {
		if (pickerFor === id && pickerKind === kind) {
			pickerFor = null;
			return;
		}
		pickerFor = id;
		pickerKind = kind;
		customP = customT = null;
		customKeyword = '';
		const c = creatures.find((x) => x.id === id);
		if (c && kind === 'edit') {
			editName = c.name;
			editP = c.power;
			editT = c.toughness;
		}
	};

	const buff = (id: string, p: number, t: number) => {
		addCreatureMod(playerId, id, { p, t, eot: untilEndOfTurn });
		vibrate(10);
	};

	const grant = (id: string, keyword: string) => {
		addCreatureMod(playerId, id, { keywords: [keyword], eot: untilEndOfTurn });
		vibrate(10);
	};

	const hasKeyword = (c: Creature, k: string) => c.keywords.some((x) => x.toLowerCase() === k.toLowerCase());
	const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
	const modClass = (p: number, t: number) =>
		p || t ? ((p < 0 || t < 0) && !(p > 0 || t > 0) ? 'debuff' : 'buff') : '';
</script>

<div class="bf w-full px-1 pb-4 text-black">
	<h3>{$_('bf_add_creature')}</h3>
	<form class="row" on:submit|preventDefault={() => addFromScryfall()}>
		<input
			class="field grow"
			bind:value={cardName}
			on:input={onNameInput}
			placeholder={$_('bf_card_name_placeholder')}
			autocomplete="off"
			autocapitalize="words"
		/>
		<button type="submit" class="btn primary" disabled={adding}>{$_('bf_add')}</button>
	</form>
	{#if suggestions.length}
		<div class="suggest">
			{#each suggestions as s}
				<button type="button" on:click={() => addFromScryfall(s)}>{s}</button>
			{/each}
		</div>
	{/if}
	{#if message}<div class="msg">{message}</div>{/if}

	<h3>{$_('bf_tokens')}</h3>
	<div class="chips">
		{#each TOKENS as [p, t]}
			<button type="button" on:click={() => addToken(p, t)}>{p}/{t}</button>
		{/each}
		<button type="button" class:on={showCustomToken} on:click={() => (showCustomToken = !showCustomToken)}
			>{$_('bf_custom')}</button
		>
	</div>
	{#if showCustomToken}
		<form
			class="row mt-2"
			on:submit|preventDefault={() => {
				if (tokenP == null || tokenT == null) return;
				addToken(tokenP, tokenT, tokenName);
				tokenName = '';
				tokenP = tokenT = null;
			}}
		>
			<input class="field grow" bind:value={tokenName} placeholder={$_('bf_token_name')} maxlength="40" />
			<input class="field num" type="number" inputmode="numeric" bind:value={tokenP} placeholder="P" />
			<input class="field num" type="number" inputmode="numeric" bind:value={tokenT} placeholder="T" />
			<button type="submit" class="btn primary">{$_('bf_add')}</button>
		</form>
	{/if}

	<h3>{$_('bf_battlefield')}</h3>
	{#if !creatures.length}
		<div class="empty">{$_('bf_empty')}</div>
	{:else}
		<button type="button" class="btn wide" class:on={pickerFor === 'all'} on:click={() => openPicker('all', 'buff')}>
			{$_('bf_buff_all', { values: { count: creatures.length } })}
		</button>
		{#if pickerFor === 'all'}
			{@const id = 'all'}
			<div class="picker">
				<div class="seg">
					<button type="button" class:on={untilEndOfTurn} on:click={() => (untilEndOfTurn = true)}>{$_('bf_until_eot')}</button>
					<button type="button" class:on={!untilEndOfTurn} on:click={() => (untilEndOfTurn = false)}>{$_('bf_permanent')}</button>
				</div>
				<div class="bgrid">
					{#each BUFFS as [p, t]}
						<button type="button" class:neg={p < 0 || t < 0} on:click={() => buff(id, p, t)}>{formatPtChange(p, t)}</button>
					{/each}
				</div>
				<h4>{$_('bf_grant_keyword')}</h4>
				<div class="plates">
					{#each COMMON_KEYWORDS.slice(0, 12) as k}
						<button type="button" class="plate off" on:click={() => grant(id, k)}>{k}</button>
					{/each}
				</div>
			</div>
		{/if}

		{#each newestFirst as c (c.id)}
			{@const s = getCreatureStats(c)}
			<div class="ci">
				<div class="head">
					<div class="thumb" style={c.art ? `background-image:url(${c.art})` : ''}></div>
					<div class="name">
						<div class="beleren truncate">{c.name}{#if c.token}<small> · {$_('bf_token')}</small>{/if}</div>
						<small>{$_('bf_base')} {c.power}/{c.toughness}</small>
					</div>
					<div class="pt {s.trend}">{s.power}/{s.toughness}</div>
				</div>

				<div class="line">
					<span>{$_('bf_counters')}</span>
					<div class="stepper">
						<button type="button" on:click={() => changeCreatureCounters(playerId, c.id, -1)}>−</button>
						<b class:dead={c.counters < 0}>{signed(c.counters)}</b>
						<button type="button" on:click={() => changeCreatureCounters(playerId, c.id, 1)}>+</button>
					</div>
				</div>
				<div class="line">
					<span>{$_('bf_copies')}</span>
					<div class="stepper">
						<button type="button" on:click={() => changeCreatureQty(playerId, c.id, -1)}>−</button>
						<b>×{c.qty}</b>
						<button type="button" on:click={() => changeCreatureQty(playerId, c.id, 1)}>+</button>
					</div>
				</div>

				{#if c.keywords.length || c.mods.length}
					<div class="plates mt-2">
						{#each c.keywords as k}
							<button type="button" class="plate" on:click={() => toggleCreatureKeyword(playerId, c.id, k)}>{k} ×</button>
						{/each}
						{#each c.mods as m (m.id)}
							<button
								type="button"
								class="plate {modClass(m.p, m.t)}"
								class:eot={m.eot}
								on:click={() => removeCreatureMod(playerId, c.id, m.id)}
								>{modLabel(m)}{m.eot ? ' · EOT' : ''} ×</button
							>
						{/each}
					</div>
				{/if}

				<div class="actions">
					<button type="button" class:on={pickerFor === c.id && pickerKind === 'buff'} on:click={() => openPicker(c.id, 'buff')}>{$_('bf_buff')}</button>
					<button type="button" class:on={pickerFor === c.id && pickerKind === 'keyword'} on:click={() => openPicker(c.id, 'keyword')}>{$_('bf_keyword')}</button>
					<button type="button" class:on={pickerFor === c.id && pickerKind === 'edit'} on:click={() => openPicker(c.id, 'edit')}>{$_('bf_edit')}</button>
					<button type="button" class="danger" on:click={() => removeCreature(playerId, c.id)}>{$_('bf_remove')}</button>
				</div>

				{#if pickerFor === c.id}
					<div class="picker">
						{#if pickerKind === 'buff'}
							<div class="seg">
								<button type="button" class:on={untilEndOfTurn} on:click={() => (untilEndOfTurn = true)}>{$_('bf_until_eot')}</button>
								<button type="button" class:on={!untilEndOfTurn} on:click={() => (untilEndOfTurn = false)}>{$_('bf_permanent')}</button>
							</div>
							<div class="bgrid">
								{#each BUFFS as [p, t]}
									<button type="button" class:neg={p < 0 || t < 0} on:click={() => buff(c.id, p, t)}>{formatPtChange(p, t)}</button>
								{/each}
							</div>
							<form
								class="row mt-2"
								on:submit|preventDefault={() => {
									if (!customP && !customT) return;
									buff(c.id, customP ?? 0, customT ?? 0);
									customP = customT = null;
								}}
							>
								<input class="field num" type="number" inputmode="numeric" bind:value={customP} placeholder="+P" />
								<span>/</span>
								<input class="field num" type="number" inputmode="numeric" bind:value={customT} placeholder="+T" />
								<button type="submit" class="btn primary">{$_('bf_add_buff')}</button>
							</form>
							<h4>{$_('bf_grant_keyword')}</h4>
							<div class="plates">
								{#each COMMON_KEYWORDS.slice(0, 12) as k}
									<button type="button" class="plate off" on:click={() => grant(c.id, k)}>{k}</button>
								{/each}
							</div>
						{:else if pickerKind === 'keyword'}
							<div class="plates">
								{#each COMMON_KEYWORDS as k}
									<button type="button" class="plate" class:off={!hasKeyword(c, k)} on:click={() => toggleCreatureKeyword(playerId, c.id, k)}>{k}</button>
								{/each}
							</div>
							<form
								class="row mt-2"
								on:submit|preventDefault={() => {
									if (!customKeyword.trim()) return;
									toggleCreatureKeyword(playerId, c.id, customKeyword);
									customKeyword = '';
								}}
							>
								<input class="field grow" bind:value={customKeyword} placeholder={$_('bf_other_keyword')} maxlength="24" />
								<button type="submit" class="btn primary">{$_('bf_add')}</button>
							</form>
						{:else}
							<form
								class="row"
								on:submit|preventDefault={() => {
									editCreature(playerId, c.id, { name: editName, power: editP, toughness: editT });
									pickerFor = null;
								}}
							>
								<input class="field grow" bind:value={editName} maxlength="48" />
								<input class="field num" type="number" inputmode="numeric" bind:value={editP} />
								<span>/</span>
								<input class="field num" type="number" inputmode="numeric" bind:value={editT} />
								<button type="submit" class="btn primary">{$_('bf_save')}</button>
							</form>
						{/if}
					</div>
				{/if}
			</div>
		{/each}

		<p class="hint">{$_('bf_eot_hint')}</p>
		<button type="button" class="btn wide danger" on:click={() => clearPlayerBattlefield(playerId)}>{$_('bf_clear_all')}</button>
	{/if}
</div>

<style>
	.bf h3 { font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #4a5568; margin: 0.9rem 0 0.4rem; }
	.bf h4 { font-size: 0.75rem; font-weight: 700; color: #4a5568; margin: 0.6rem 0 0.35rem; }
	.row { display: flex; gap: 0.4rem; align-items: center; }
	.grow { flex: 1; min-width: 0; }
	.field { padding: 0.5rem 0.65rem; border-radius: 0.6rem; outline: 1px solid #000; background: #f1f6fe; font-size: 16px; }
	.num { width: 4.2rem; text-align: center; }
	.btn { padding: 0.5rem 0.8rem; border-radius: 0.6rem; font-weight: 700; background: #f1f6fe; border: 1px solid #94a3b8; white-space: nowrap; }
	.btn.primary { background: #2f5fc9; color: #fff; border-color: #2f5fc9; }
	.btn.wide { width: 100%; margin-top: 0.4rem; }
	.btn.on { background: #2f5fc9; color: #fff; }
	.danger { background: #fde2e2 !important; color: #8b1c1c !important; border-color: #f3b4b4 !important; }
	.btn:disabled { opacity: 0.5; }
	.msg { margin-top: 0.4rem; font-size: 0.85rem; color: #8b1c1c; }
	.suggest { display: flex; flex-direction: column; margin-top: 0.3rem; background: #f1f6fe; border-radius: 0.6rem; overflow: hidden; outline: 1px solid #94a3b8; }
	.suggest button { text-align: left; padding: 0.45rem 0.7rem; border-bottom: 1px solid #dbe4f0; }
	.chips { display: flex; flex-wrap: wrap; gap: 0.35rem; }
	.chips button { padding: 0.4rem 0.75rem; border-radius: 0.6rem; background: #f1f6fe; border: 1px solid #94a3b8; font-weight: 700; }
	.chips button.on { background: #2f5fc9; color: #fff; }
	.empty, .hint { text-align: center; color: #4a5568; font-size: 0.85rem; padding: 0.6rem 0; }
	.ci { background: #f1f6fe; border-radius: 0.9rem; padding: 0.6rem; margin-top: 0.6rem; border: 1px solid #c3d2e8; }
	.head { display: flex; align-items: center; gap: 0.6rem; }
	.thumb { width: 3.4rem; height: 2.5rem; border-radius: 0.45rem; background: #cbd5e1 center / cover; flex: none; }
	.name { flex: 1; min-width: 0; font-weight: 700; line-height: 1.15; }
	.name small { color: #4a5568; font-weight: 600; }
	/* chevron P/T counter, same shape as the printed ones */
	.pt { flex: none; width: 3.9rem; height: 2.9rem; display: flex; align-items: center; justify-content: center; padding-top: 0.25rem;
		font-weight: 800; font-size: 1.05rem; color: #fff; background: #5b6272; font-variant-numeric: tabular-nums;
		clip-path: polygon(0 0, 50% 22%, 100% 0, 100% 78%, 50% 100%, 0 78%); }
	.pt.up { background: #23924f; } .pt.down { background: #c03c2b; } .pt.mixed { background: #c4851a; }
	.line { display: flex; align-items: center; justify-content: space-between; margin-top: 0.45rem; font-size: 0.9rem; }
	.stepper { display: flex; align-items: center; gap: 0.4rem; }
	.stepper button { width: 2.4rem; height: 2.1rem; border-radius: 0.55rem; background: #fff; border: 1px solid #94a3b8; font-size: 1.15rem; font-weight: 700; }
	.stepper b { min-width: 2rem; text-align: center; font-variant-numeric: tabular-nums; }
	.stepper b.dead { color: #c03c2b; }
	.plates { display: flex; flex-wrap: wrap; gap: 0.3rem; }
	/* keyword name plates */
	.plate { font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; padding: 0.35rem 1rem;
		background: #e9dcc0; color: #2a2218; clip-path: polygon(9% 0, 91% 0, 100% 50%, 91% 100%, 9% 100%, 0 50%); }
	.plate.off { background: #cbd5e1; color: #334155; }
	.plate.eot { background: #f0c35a; color: #2e2100; }
	.plate.buff { background: #8fd3a8; color: #0f2a19; }
	.plate.buff.eot { background: #f0c35a; }
	.plate.debuff { background: #f0a39a; color: #3a0f0a; }
	.actions { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.35rem; margin-top: 0.55rem; }
	.actions button { padding: 0.45rem 0.2rem; border-radius: 0.55rem; background: #fff; border: 1px solid #94a3b8; font-weight: 700; font-size: 0.85rem; }
	.actions button.on { background: #2f5fc9; color: #fff; border-color: #2f5fc9; }
	.picker { margin-top: 0.55rem; background: #e2ebf8; border-radius: 0.75rem; padding: 0.55rem; }
	.seg { display: flex; gap: 0.35rem; margin-bottom: 0.5rem; }
	.seg button { flex: 1; padding: 0.4rem; border-radius: 0.55rem; background: #fff; border: 1px solid #94a3b8; font-weight: 700; font-size: 0.85rem; }
	.seg button.on { background: #2f5fc9; color: #fff; border-color: #2f5fc9; }
	.bgrid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.35rem; }
	.bgrid button { padding: 0.5rem 0; border-radius: 0.55rem; background: #d7f0df; border: 1px solid #9fd3b0; font-weight: 800; }
	.bgrid button.neg { background: #f9dcd8; border-color: #eeb0a7; }
</style>
