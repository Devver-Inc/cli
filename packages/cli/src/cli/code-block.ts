import { styleText } from "node:util";

export const codeBlock = (title: string, code: string): string =>
  [
    styleText("dim", `    ╭─ ${title}`),
    ...code
      .replace(/\n$/u, "")
      .split("\n")
      .map((line) => `    ${styleText("dim", "│")} ${styleText("cyan", line)}`),
    styleText("dim", "    ╰─"),
  ].join("\n");
