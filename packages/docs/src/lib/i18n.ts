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
    title: "Devver documentation",
    description:
      "Deploy committed code, group services into apps and connect them locally.",
    footer: "╰ end of branch · Devver documentation",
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
    title: "Documentation Devver",
    description:
      "Déployez le code commité, regroupez les services en apps et reliez-les en local.",
    footer: "╰ fin de branche · Documentation Devver",
  },
} satisfies Record<Locale, Record<string, string>>;

const localeKey = Symbol("locale");

export function setLocale(locale: Locale) {
  setContext(localeKey, locale);
}

export function getLocale(): Locale {
  return getContext<Locale | undefined>(localeKey) ?? "en";
}
