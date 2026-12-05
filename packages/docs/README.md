# Devver documentation

This SvelteKit/mdsvex site explains deployment, apps and linked services in English at `/` and French at `/fr`.

Install independently of the CLI workspace:

```sh
pnpm --dir packages/docs install --frozen-lockfile
pnpm --dir packages/docs dev
```

Check and build:

```sh
pnpm --dir packages/docs check
pnpm --dir packages/docs build
```

Content lives in `src/lib/content/<locale>/`. `src/lib/docs.ts` orders sections and supplies translated navigation titles. Keep section IDs and example anchors aligned across locales. `src/lib/i18n.ts` supplies UI strings, and `src/hooks.server.ts` sets the document language.

The site preserves the tree navigation from `docs/devver-site`. Code fences use build-time `@pierre/highlights` tokens rendered by `CodeBlock`. Each page owns its Effect Atom registry. Search filters the local manual; it neither calls an AI service nor executes deployment commands.
