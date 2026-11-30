<script lang="ts">
	import { getLocale, ui } from '../i18n';

	interface Token { content: string; color?: string; fontStyle?: number }

	let { code, lines }: { code: string; lines: Token[][] } = $props();
	const strings = ui[getLocale()];
	let copied = $state(false);
	let failed = $state(false);

	async function copy() {
		try {
			await navigator.clipboard.writeText(code);
			copied = true;
			failed = false;
		} catch {
			failed = true;
		}
		setTimeout(() => {
			copied = false;
			failed = false;
		}, 2000);
	}

	function style(token: Token) {
		// oxlint-disable-next-line no-bitwise -- Highlighter tokens encode italic and bold as bit flags.
		const italic = (token.fontStyle ?? 0) & 1 ? 'font-style:italic;' : '';
		// oxlint-disable-next-line no-bitwise -- Highlighter tokens encode italic and bold as bit flags.
		const bold = (token.fontStyle ?? 0) & 2 ? 'font-weight:600;' : '';
		return `color:${token.color ?? 'inherit'};${italic}${bold}`;
	}
</script>

<div class="code-block">
	<button type="button" class="copy" onclick={copy} aria-label={copied ? strings.copied : strings.copy}>
		{#if copied}
			<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" /></svg>
		{:else}
			<svg viewBox="0 0 16 16" aria-hidden="true">
				<rect x="5.75" y="5.75" width="8.5" height="8.5" rx="2" />
				<path d="M10.25 3.25a2 2 0 0 0-2-2h-4.5a2 2 0 0 0-2 2v4.5a2 2 0 0 0 2 2" />
			</svg>
		{/if}
	</button>
	<pre dir="ltr"><code>{#each lines as line, index (index)}<span class="line"><span class="number" aria-hidden="true">{index + 1}</span>{#each line as token, at (at)}<span style={style(token)}>{token.content}</span>{/each}
</span>{/each}</code></pre>
	<span class="status" role="status">{failed ? strings.copyFailed : copied ? strings.copied : ''}</span>
</div>

<style>
	.code-block {
		position: relative;
		margin: 16px 0;
		border: 1px solid #343a35;
		border-radius: 12px;
		background: #171917;
	}
	pre {
		overflow-x: auto;
		margin: 0;
		padding: 14px 0;
		color: var(--text);
		font:
			14px/1.9 ui-monospace,
			SFMono-Regular,
			Menlo,
			Consolas,
			monospace;
	}
	.line {
		display: block;
		padding: 0 56px 0 18px;
	}
	.number {
		display: inline-block;
		width: 28px;
		margin-right: 12px;
		color: #5d665e;
		text-align: right;
		user-select: none;
	}
	.copy {
		position: absolute;
		top: 10px;
		right: 10px;
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		padding: 0;
		border: 0;
		border-radius: 6px;
		background: none;
		color: var(--dim);
		cursor: pointer;
		opacity: 0;
		transition: opacity 150ms ease-out, color 150ms ease;
	}
	.code-block:hover .copy,
	.copy:focus-visible {
		opacity: 1;
	}
	.copy:hover {
		color: var(--text);
	}
	.copy svg {
		width: 15px;
		height: 15px;
		fill: none;
		stroke: currentcolor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.status {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	@media (pointer: coarse) {
		.copy {
			opacity: 1;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.copy {
			transition: none;
		}
	}
</style>
