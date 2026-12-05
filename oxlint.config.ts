import { recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "oxlint";
import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";

export default defineConfig({
  extends: [core, antiSlop, recommended],
  ignorePatterns: [...(core.ignorePatterns ?? []), "repos/**", ".claude/**"],
  jsPlugins: ["./scripts/oxlint-devver.mjs"],
  overrides: [
    {
      files: [
        "packages/cli/src/cli/*.ts",
        "packages/cli/src/core/messages/cli.ts",
      ],
      rules: { "devver/command-description": "error" },
    },
    {
      files: ["scripts/oxlint-devver.mjs"],
      rules: {
        "typescript/no-unsafe-argument": "off",
        "typescript/no-unsafe-assignment": "off",
        "typescript/no-unsafe-call": "off",
        "typescript/no-unsafe-member-access": "off",
        "typescript/no-unsafe-return": "off",
        "typescript/strict-boolean-expressions": "off",
        "anti-slop/no-runtime-typeof": "off",
      },
    },
  ],
  rules: {
    "devver/no-comments": "error",
    "jsdoc/check-tag-names": "off",
    "unicorn/no-array-method-this-argument": "off",
    "sort-keys": "off",
    "func-style": "off",
    "func-names": "off",
    "no-await-in-loop": "off",
    "unicorn/no-await-expression-member": "off",
    "unicorn/import-style": "off",
    "promise/avoid-new": "off",
    "promise/prefer-await-to-callbacks": "off",
    "promise/prefer-await-to-then": "off",
    "require-await": "off",
    "typescript/return-await": "off",
    "effecttsgo/unstable-api-usage": "off",
    "unicorn/no-useless-undefined": "off",
    "max-classes-per-file": "off",
  },
});
