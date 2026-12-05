import { codeToTokens, isSupportedLanguage } from "@pierre/highlights";

const theme = {
  name: "Devver",
  appearance: "dark" as const,
  style: {
    background: "#171917",
    foreground: "#e3e5e1",
    syntax: {
      comment: { color: "#828b82" },
      function: { color: "#9ad2b5" },
      keyword: { color: "#9ad2b5" },
      string: { color: "#a6bda9" },
    },
  },
};

export function highlightCode(code: string, language?: string | null): string {
  const lang =
    language !== null && language !== undefined && isSupportedLanguage(language)
      ? language
      : "plain";
  const { tokens } = codeToTokens(code, { lang, theme });
  return `<CodeBlock code={${JSON.stringify(code)}} lines={${JSON.stringify(tokens)}} />`;
}
