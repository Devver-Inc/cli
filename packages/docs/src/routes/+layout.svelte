<script lang="ts">
	import type { LayoutProps } from './$types';
	import '@fontsource-variable/jetbrains-mono';
	import './layout.css';

	let { children }: LayoutProps = $props();
</script>

{@render children()}
