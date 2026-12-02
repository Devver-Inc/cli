<script lang="ts">
	import { docs } from '../docs';
	import { ui } from '../i18n';
import type { Locale } from '../i18n';
	import type { Registry } from '@effect-atom/atom';
	import { Atom } from '@effect-atom/atom';
	import { readable } from 'svelte/store';

	let { locale, registry, onSelect }: { locale: Locale; registry: Registry.Registry; onSelect: (id: string) => void } = $props();
	const sections = $derived(docs[locale]);
	const strings = $derived(ui[locale]);
	const queryAtom = Atom.make('');
	const query = readable('', (set) => registry.subscribe(queryAtom, set, { immediate: true }));
	let dialog: HTMLDialogElement;
	let input: HTMLInputElement;
	const matches = $derived(sections.filter((doc) => `${doc.title} ${doc.text}`.toLowerCase().includes($query.toLowerCase().trim())));

	export function open() {
		registry.set(queryAtom, '');
		dialog.showModal();
		input.focus();
	}

	function select(id: string) {
		dialog.close();
		onSelect(id);
	}
</script>

<dialog bind:this={dialog} aria-label={strings.search}>
	<div class="search-row">
		<span aria-hidden="true">⌕</span>
		<input bind:this={input} type="search" placeholder={strings.filter} aria-label={strings.filter}
			value={$query} oninput={(event) => registry.set(queryAtom, event.currentTarget.value)}
			onkeydown={(event) => { if (event.key === 'Enter' && matches[0]) select(matches[0].id); }} />
		<small>esc</small>
	</div>
	<div class="results">
		{#each matches as doc (doc.id)}
			<button class="result" onclick={() => select(doc.id)}>{doc.title}<small>{doc.group.toLowerCase()}</small></button>
		{:else}
			<div class="empty">{strings.empty}</div>
		{/each}
	</div>
</dialog>

<style>
	dialog { background: var(--bg); color: var(--text); border: 1px solid #42454d; border-radius: 10px; padding: 0; width: min(500px, calc(100vw - 32px)); margin: 15vh auto auto; }
	dialog::backdrop { background: #08090bd9; }
	.search-row { display: flex; align-items: center; gap: 15px; padding: 13px 17px; border-bottom: 1px solid var(--rule); color: var(--dim); }
	input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; color: var(--text); font: inherit; font-size: 15px; }
	input::placeholder { color: var(--dim); }
	small { color: var(--dim); }
	.results { padding: 7px; max-height: 50vh; overflow: auto; }
	.result { width: 100%; display: flex; justify-content: space-between; gap: 12px; color: var(--muted); text-align: left; background: none; border: 0; padding: 10px; font: inherit; font-size: 14px; cursor: pointer; }
	.result:hover, .result:focus-visible { color: var(--text); background: #272a30; }
	.empty { color: var(--dim); padding: 12px; }
</style>
