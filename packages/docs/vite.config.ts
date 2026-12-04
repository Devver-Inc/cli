import adapter from "@sveltejs/adapter-auto";
import { enhancedImages } from "@sveltejs/enhanced-img";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { mdsvex } from "mdsvex";
import { defineConfig } from "vite";

import { highlightCode } from "./src/lib/highlight-code.ts";

export default defineConfig({
  plugins: [
    enhancedImages(),
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        runes: ({ filename }) =>
          filename.split(/[/\\]/u).includes("node_modules") ? undefined : true,
      },

      adapter: adapter(),
      preprocess: [
        mdsvex({
          extensions: [".svx", ".md"],
          highlight: { highlighter: highlightCode },
        }),
      ],
      extensions: [".svelte", ".svx", ".md"],
    }),
  ],
});
