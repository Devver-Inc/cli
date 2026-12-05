import type { Component } from "svelte";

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
    id: "composition",
    title: { en: "Apps and services", fr: "Apps et services" },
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

const prose = (markdown: string) =>
  markdown.replace(/^<script>[\s\S]*?<\/script>/u, "");

export interface Doc {
  id: string;
  title: string;
  group: string;
  content: Component;
  text: string;
}

function localizedDocs(locale: Locale): Doc[] {
  return sections.map((section) => {
    const path = `./content/${locale}/${section.id}.md`;
    const content = pages[path];
    const markdown = sources[path];
    if (content === undefined || markdown === undefined) {
      throw new Error(`Missing documentation: ${path}`);
    }
    return {
      content,
      group: section.group[locale],
      id: section.id,
      text: prose(markdown),
      title: section.title[locale],
    };
  });
}

export const docs = {
  en: localizedDocs("en"),
  fr: localizedDocs("fr"),
} satisfies Record<Locale, Doc[]>;
