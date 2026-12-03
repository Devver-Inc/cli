<script lang="ts">
	let { href, current = false, children }: {
		href: string;
		current?: boolean;
		children: import('svelte').Snippet;
	} = $props();
</script>

<a {href} aria-current={current ? 'location' : undefined} class:current>{@render children()}</a>

<style>
	a { display: block; color: var(--dim); text-decoration: none; }
	a:hover, a.current { color: var(--text); }
	a.current { font-weight: 500; }
</style>
