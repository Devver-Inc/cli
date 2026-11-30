# Devver CLI documentation prototype

Run `aube run dev` and open the local URL. This is a **prototype**, not verified CLI documentation; the Markdown under `src/lib/content/` is sample copy only.

The single continuous page uses mdsvex for Markdown, with a small atomic hierarchy:

- `src/lib/i18n.ts` — locales and UI strings
- `src/lib/atoms/TreeLink.svelte` — navigation link
- `src/lib/molecules/CodeBlock.svelte` — code panel with line numbers and a copy button
- `src/lib/molecules/SearchDialog.svelte` — searchable command palette
- `src/lib/organisms/DocsTree.svelte` — sidebar tree
- `src/lib/organisms/DocsPage.svelte` — page composition, scroll tracking
- `src/lib/docs.ts` — ordered content index, per locale
- `src/routes/+page.svelte` (English) and `src/routes/fr/+page.svelte` (French) — one prerendered route per locale

The manual ships in English at `/` and French at `/fr`. Content lives in `src/lib/content/<locale>/`, section ids (and so the anchors) are shared across locales, and `src/hooks.server.ts` sets `<html lang>` per route.

Code fences are tokenized at build time by `@pierre/highlights` (see `src/lib/highlight-code.ts`, wired into mdsvex in `vite.config.ts`) and rendered by `CodeBlock`. Interactive state is held in per-page Effect Atom registries. The search filters the local sample copy only; there is no AI chat or deployment execution in this prototype.
