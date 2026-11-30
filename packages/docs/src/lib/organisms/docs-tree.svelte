<script lang="ts">
	import { docs } from '../docs';
	import { locales, ui } from '../i18n';
import type { Locale } from '../i18n';
	import TreeLink from '../atoms/tree-link.svelte';

	let { locale, active, example }: { locale: Locale; active: string; example: boolean } = $props();

	const sections = $derived(docs[locale]);
	const strings = $derived(ui[locale]);
</script>

<aside>
	<nav aria-label={strings.tree}>
		<div class="heading">Devver</div>
		<div class="tree">
			{#each sections as doc (doc.id)}
				<div class="entry">
					<TreeLink href="#{doc.id}" current={active === doc.id}>{doc.title}</TreeLink>
					{#if active === doc.id}
						<div class="detail">
							<TreeLink href="#{doc.id}" current={!example}>{strings.overview}</TreeLink>
							<TreeLink href="#{doc.id}-example" current={example}>{strings.example}</TreeLink>
						</div>
					{/if}
				</div>
			{/each}
		</div>
		<div class="languages">
			{#each locales as option (option)}
				<a
					href={ui[option].path}
					hreflang={option}
					lang={option}
					aria-current={option === locale ? 'true' : undefined}
					class:current={option === locale}>{ui[option].name}</a
				>
			{/each}
		</div>
	</nav>
</aside>

<style>
	aside {
		position: sticky;
		top: 60px;
		align-self: start;
		max-height: calc(100vh - 80px);
		overflow: auto;
		scrollbar-width: thin;
	}
	.heading {
		color: var(--dim);
		margin-bottom: 12px;
	}
	.tree {
		display: grid;
		gap: 9px;
	}
	.entry {
		line-height: 1.6;
	}
	.detail {
		display: grid;
		gap: 2px;
		position: relative;
		margin: 3px 0 4px 5px;
		padding-left: 18px;
		font-size: 14px;
	}
	.detail::before {
		content: '';
		position: absolute;
		left: 0;
		top: 0;
		bottom: 12px;
		border-left: 1px solid #4c554e;
	}
	.detail :global(a) {
		position: relative;
		color: var(--muted);
	}
	.detail :global(a)::before {
		content: '';
		position: absolute;
		left: -18px;
		top: 50%;
		width: 11px;
		border-top: 1px solid #4c554e;
	}
	.detail :global(a:hover),
	.detail :global(a.current) {
		color: var(--text);
	}
	.languages {
		display: flex;
		gap: 14px;
		margin-top: 28px;
		font-size: 14px;
	}
	.languages a {
		color: var(--dim);
		text-decoration: none;
	}
	.languages a:hover,
	.languages a.current {
		color: var(--text);
	}
	@media (max-width: 800px) {
		aside {
			position: relative;
			top: auto;
			max-height: 310px;
			margin-bottom: 70px;
			border-bottom: 1px solid #56615d;
		}
	}
</style>
