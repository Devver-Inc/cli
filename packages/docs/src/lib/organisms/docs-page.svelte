<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { readable } from 'svelte/store';
	import { Atom, Registry } from '@effect-atom/atom';
	import { docs } from '../docs';
	import { setLocale, ui } from '../i18n';
import type { Locale } from '../i18n';
	import DocsTree from './docs-tree.svelte';
	import SearchDialog from '../molecules/search-dialog.svelte';

	let { locale }: { locale: Locale } = $props();

	const firstSection = docs[untrack(() => locale)][0].id;
	setLocale(untrack(() => locale));
	const sections = $derived(docs[locale]);
	const strings = $derived(ui[locale]);

	const registry = Registry.make();
	const activeAtom = Atom.make(firstSection);
	const exampleAtom = Atom.make(false);
	const active = readable(firstSection, (set) =>
		registry.subscribe(activeAtom, set, { immediate: true })
	);
	const example = readable(false, (set) => registry.subscribe(exampleAtom, set, { immediate: true }));
	let search: SearchDialog;

	$effect(() => {
		document.documentElement.lang = locale;
	});

	function updateActive() {
			const index = Math.max(
				0,
				sections.findLastIndex(
					(doc) =>
						(document.querySelector(`#${doc.id}`)?.getBoundingClientRect().top ?? Infinity) <
						innerHeight * 0.35
				)
			);
			const {id} = sections[index];
			registry.set(activeAtom, id);
			registry.set(
				exampleAtom,
				(document.querySelector(`#${id}-example`)?.getBoundingClientRect().top ?? Infinity) <
					innerHeight * 0.35
			);
		}
	function onKeydown(event: KeyboardEvent) {
			if (
				event.key === '/' &&
				!(event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]'))
			) {
				event.preventDefault();
				search.open();
			}
		}
	onMount(() => {
		addEventListener('scroll', updateActive, { passive: true });
		addEventListener('resize', updateActive);
		addEventListener('keydown', onKeydown);
		updateActive();
		return () => {
			removeEventListener('scroll', updateActive);
			removeEventListener('resize', updateActive);
			removeEventListener('keydown', onKeydown);
			registry.dispose();
		};
	});
</script>

<svelte:head>
	<title>{strings.title}</title>
	<meta name="description" content={strings.description} />
</svelte:head>

<div class="layout">
	<DocsTree {locale} active={$active} example={$example} onSearch={() => search.open()} />
	<main>
		{#each sections as doc (doc.id)}
			<section id={doc.id} aria-label={doc.title}>
				<doc.content />
			</section>
		{/each}
		<footer>{strings.footer}</footer>
	</main>
</div>
<SearchDialog
	bind:this={search}
	{locale}
	{registry}
	onSelect={(id) => {
		location.hash = id;
		document.querySelector(`#${id}`)?.scrollIntoView();
	}}
/>

<style>
	.layout {
		max-width: 960px;
		margin: auto;
		display: grid;
		grid-template-columns: 188px minmax(0, 660px);
		gap: 48px;
		padding: 58px 32px 90px;
	}
	main {
		min-width: 0;
	}
	section {
		scroll-margin-top: 32px;
		padding: 0 0 48px;
	}
	section + section {
		padding-top: 30px;
		border-top: 1px solid var(--rule);
	}
	footer {
		color: var(--dim);
		font-size: 13px;
		padding: 20px 0 120px;
	}
	@media (max-width: 800px) {
		.layout {
			display: block;
			padding: 28px 22px 70px;
		}
	}
</style>
