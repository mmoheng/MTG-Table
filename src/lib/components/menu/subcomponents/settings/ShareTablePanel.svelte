<script lang="ts">
	import { _ } from 'svelte-i18n';
	import { appSettings, setRemoteServerUrl } from '$lib/store/appSettings';
	import { startSharedTable, stopSharedTable, getViewerUrl } from '$lib/store/sharedTable';

	let busy = false;
	let error = '';
	let copied = false;
	let showServer = false;

	$: sharing = !!($appSettings.isStreamMode && $appSettings.tableCode && $appSettings.tableKey);
	$: viewerUrl = sharing ? getViewerUrl($appSettings.tableCode, $appSettings.remoteServerUrl) : '';

	const start = async () => {
		busy = true;
		error = '';
		const result = await startSharedTable();
		busy = false;
		if (!result.ok) error = result.error;
	};

	const stop = async () => {
		busy = true;
		await stopSharedTable();
		busy = false;
	};

	const share = async () => {
		if (!viewerUrl) return;
		const text = $_('share_table_invite', { values: { code: $appSettings.tableCode } });
		try {
			if (navigator.share) {
				await navigator.share({ title: 'MTG Table', text, url: viewerUrl });
				return;
			}
		} catch {
			// cancelled — fall back to copying
		}
		try {
			await navigator.clipboard.writeText(viewerUrl);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			window.prompt($_('share_table_copy_prompt'), viewerUrl);
		}
	};
</script>

<h2 class="text-sm font-semibold uppercase tracking-widest text-gray-400 px-4 pt-4 pb-1">
	{$_('share_table_title')}
</h2>
<hr class="border-gray-700 mx-4 mb-1" />
<div class="px-4 pb-3 text-sm text-gray-300">
	{$_('share_table_help')}
</div>

<div class="px-4 pb-4">
	{#if sharing}
		<div class="rounded-xl bg-gray-800 border border-gray-600 p-3 text-center">
			<div class="text-xs uppercase tracking-widest text-gray-400">{$_('share_table_code')}</div>
			<div class="text-4xl font-black tracking-[0.25em] my-1">{$appSettings.tableCode}</div>
			<div class="text-xs text-gray-400 break-all">{viewerUrl}</div>
			<div class="mt-3 grid grid-cols-2 gap-2">
				<button class="px-3 py-2 rounded-lg bg-blue-600 font-semibold" on:click={share}>
					{copied ? $_('share_table_copied') : $_('share_table_invite_button')}
				</button>
				<a
					class="px-3 py-2 rounded-lg bg-gray-700 border border-gray-600 font-semibold"
					href={viewerUrl}
					target="_blank"
					rel="noopener">{$_('share_table_open_tv')}</a
				>
			</div>
			<button class="mt-2 w-full px-3 py-2 rounded-lg bg-gray-700 border border-gray-600 text-sm" disabled={busy} on:click={stop}>
				{$_('share_table_stop')}
			</button>
		</div>
	{:else}
		<button class="w-full px-3 py-3 rounded-xl bg-blue-600 font-semibold text-base" disabled={busy} on:click={start}>
			{busy ? $_('share_table_starting') : $_('share_table_start')}
		</button>
		{#if error}<div class="mt-2 text-sm text-red-400">{error}</div>{/if}
	{/if}

	<button class="mt-3 text-xs text-gray-400 underline" on:click={() => (showServer = !showServer)}>
		{$_('share_table_server_toggle')}
	</button>
	{#if showServer}
		<input
			type="url"
			value={$appSettings.remoteServerUrl}
			on:change={(e) => setRemoteServerUrl(e.currentTarget.value)}
			placeholder="https://mtg.your-tailnet.ts.net"
			class="mt-2 w-full bg-gray-700 text-white rounded-lg px-3 py-2 outline-none border border-gray-600 text-sm"
		/>
	{/if}
</div>
