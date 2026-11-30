import { getContext, setContext } from "svelte";

export const locales = ["en", "fr"] as const;

export type Locale = (typeof locales)[number];

export const ui = {
  en: {
    name: "English",
    path: "/",
    tree: "Documentation tree",
    overview: "Overview",
    example: "Example",
    search: "Search documentation",
    filter: "Filter the manual…",
    empty: "No matching nodes.",
    copy: "Copy code",
    copied: "Copied",
    copyFailed: "Copy failed",
    title: "Devver — documentation",
    description:
      "Prototype Devver CLI manual. Sample copy, not authoritative documentation.",
    footer: "╰ end of branch · prototype copy, not finished documentation",
  },
  fr: {
    name: "Français",
    path: "/fr",
    tree: "Arborescence de la documentation",
    overview: "Aperçu",
    example: "Exemple",
    search: "Rechercher dans la documentation",
    filter: "Filtrer le manuel…",
    empty: "Aucun nœud correspondant.",
    copy: "Copier le code",
    copied: "Copié",
    copyFailed: "Échec de la copie",
    title: "Devver — documentation",
    description:
      "Manuel prototype de la CLI Devver. Texte d'exemple, pas une documentation de référence.",
    footer: "╰ fin de branche · texte prototype, documentation non finalisée",
  },
} satisfies Record<Locale, Record<string, string>>;

const localeKey = Symbol("locale");

export function setLocale(locale: Locale) {
  setContext(localeKey, locale);
}

/** Components rendered from Markdown read the locale here, since they take no props. */
export function getLocale(): Locale {
  return getContext<Locale | undefined>(localeKey) ?? "en";
}
