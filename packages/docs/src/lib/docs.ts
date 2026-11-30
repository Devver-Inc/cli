import type { Component } from "svelte";

import { locales } from "./i18n";
import type { Locale } from "./i18n";

const pages = import.meta.glob<Component>("./content/*/*.md", {
  eager: true,
  import: "default",
});

const sources = import.meta.glob<string>("./content/*/*.md", {
  eager: true,
  import: "default",
  query: "?raw",
});

// Prototype copy only. Replace these files with verified CLI documentation before publishing.
const sections = [
  {
    group: { en: "Start", fr: "Démarrer" },
    id: "installation",
    title: { en: "Installation", fr: "Installation" },
  },
  {
    group: { en: "Start", fr: "Démarrer" },
    id: "local",
    title: { en: "Run locally", fr: "Déployer en local" },
  },
  {
    group: { en: "Start", fr: "Démarrer" },
    id: "cloud",
    title: { en: "Share in the cloud", fr: "Partager dans le cloud" },
  },
  {
    group: { en: "Workflow", fr: "Flux de travail" },
    id: "history",
    title: { en: "Follow the history", fr: "Suivre l'historique" },
  },
  {
    group: { en: "Workflow", fr: "Flux de travail" },
    id: "merge",
    title: { en: "Merge two versions", fr: "Fusionner deux versions" },
  },
  {
    group: { en: "Workflow", fr: "Flux de travail" },
    id: "secrets",
    title: { en: "Secrets", fr: "Secrets" },
  },
  {
    group: { en: "Reference", fr: "Référence" },
    id: "reference",
    title: { en: "Commands", fr: "Commandes" },
  },
];

// The Svelte script block at the top of each file is setup, not prose, so search ignores it.
const prose = (markdown: string) =>
  markdown.replace(/^<script>[\s\S]*?<\/script>/, "");

export interface Doc {
  id: string;
  title: string;
  group: string;
  content: Component;
  text: string;
}

export const docs = Object.fromEntries(
  locales.map((locale) => [
    locale,
    sections.map((section) => ({
      content: pages[`./content/${locale}/${section.id}.md`],
      group: section.group[locale],
      id: section.id,
      text: prose(sources[`./content/${locale}/${section.id}.md`]),
      title: section.title[locale],
    })),
  ])
) as Record<Locale, Doc[]>;
