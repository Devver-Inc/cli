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
	<DocsTree {locale} active={$active} example={$example} />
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
		display: grid;
		grid-template-columns: 240px minmax(0, 850px);
		gap: clamp(28px, 4vw, 64px);
		padding: 40px clamp(32px, 4vw, 85px) 90px;
	}
	main {
		min-width: 0;
	}
	section {
		scroll-margin-top: 40px;
		padding: 0 0 32px;
	}
	section + section {
		padding-top: 20px;
	}
	footer {
		color: var(--dim);
		font-size: 13px;
		padding: 20px 0 120px;
	}
	@media (max-width: 800px) {
		.layout {
			display: block;
			padding: 25px 24px 90px;
		}
		section {
			padding-bottom: 32px;
		}
	}
</style>
