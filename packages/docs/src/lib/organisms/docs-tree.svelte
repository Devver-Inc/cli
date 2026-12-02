<script lang="ts">
	import { docs } from '../docs';
	import { locales, ui } from '../i18n';
import type { Locale } from '../i18n';
	import TreeLink from '../atoms/tree-link.svelte';

	let { locale, active, example, onSearch }: { locale: Locale; active: string; example: boolean; onSearch: () => void } = $props();

	const sections = $derived(docs[locale]);
	const strings = $derived(ui[locale]);
</script>

<aside>
	<nav aria-label={strings.tree}>
		<div class="heading">
			<span class="brand-text">Devver</span>
			<span class="manual-label">/ Docs</span>
		</div>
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
		<button class="search-trigger" type="button" onclick={onSearch}>{strings.search}<kbd>/</kbd></button>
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
		top: 32px;
		align-self: start;
		max-height: calc(100vh - 64px);
		overflow: auto;
		scrollbar-width: thin;
		font-size: 13px;
	}
	.heading {
		display: flex;
		gap: 8px;
		align-items: baseline;
		margin-bottom: 24px;
	}
	.brand-text {
		color: var(--text);
		font-size: 14px;
		font-weight: 600;
		letter-spacing: -0.025em;
	}
	.manual-label {
		color: var(--dim);
		font-size: 12px;
	}
	.tree {
		display: grid;
		gap: 5px;
		counter-reset: chapter;
	}
	.entry {
		position: relative;
		line-height: 1.6;
		counter-increment: chapter;
	}
	.entry > :global(a) {
		display: grid;
		grid-template-columns: 20px 1fr;
		align-items: baseline;
		padding: 5px 8px 5px 16px;
		font-size: 12px;
	}
	.entry > :global(a)::before {
		content: counter(chapter, decimal-leading-zero);
		color: #72767f;
		font-size: 10px;
		font-variant-numeric: tabular-nums;
	}
	.entry:has(.detail)::before {
		content: '';
		position: absolute;
		left: 3px;
		top: 14px;
		bottom: 17px;
		width: 9px;
		border: 1px solid #50535b;
		border-right: 0;
		border-radius: 5px 0 0 5px;
		pointer-events: none;
	}
	.entry:has(.detail)::after {
		content: '';
		position: absolute;
		left: 12px;
		bottom: 17px;
		width: 17px;
		height: 1px;
		background: #50535b;
		pointer-events: none;
	}
	.detail {
		display: grid;
		margin: 0 0 6px 28px;
		font-size: 11px;
	}
	.detail :global(a) {
		padding: 2px 8px;
		color: var(--muted);
	}
	.detail :global(a:hover),
	.detail :global(a.current) {
		color: var(--text);
	}
	.search-trigger {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		min-height: 36px;
		margin-top: 24px;
		padding: 6px 8px 6px 16px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--dim);
		font-size: 12px;
		text-align: left;
		cursor: pointer;
	}
	.search-trigger:hover {
		background: #1c1e22;
		color: var(--text);
	}
	.search-trigger kbd {
		min-width: 20px;
		border: 1px solid #383a40;
		border-radius: 4px;
		font: inherit;
		text-align: center;
	}
	.languages {
		display: flex;
		gap: 12px;
		margin: 16px 8px 0 16px;
		font-size: 12px;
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
			position: static;
			max-height: none;
			margin-bottom: 38px;
			padding-bottom: 24px;
			border-bottom: 1px solid var(--rule);
		}
		.heading {
			margin-bottom: 16px;
		}
		.tree {
			grid-template-columns: 1fr 1fr;
			gap: 6px 12px;
		}
		.entry > :global(a) {
			min-height: 40px;
		}
		.search-trigger {
			min-height: 44px;
			margin-top: 16px;
		}
		.languages {
			margin-top: 8px;
		}
		.languages a {
			min-height: 40px;
			display: inline-flex;
			align-items: center;
		}
	}
</style>
