import { describe, expect, test } from "vitest";

import { highlightCode } from "./highlight-code";

describe("Markdown code fences", () => {
  test("renders a CodeBlock with themed tokens per line", () => {
    const markup = highlightCode(
      "devver deploy --open\ndevver merge a b",
      "sh"
    );
    expect(markup).toContain("<CodeBlock");
    expect(markup).toContain(
      'code={"devver deploy --open\\ndevver merge a b"}'
    );
    expect(
      JSON.parse(
        markup.slice(markup.indexOf("lines={") + 7, markup.lastIndexOf("}"))
      )
    ).toHaveLength(2);
  });

  test("falls back to plain tokens for unknown languages", () => {
    const markup = highlightCode("▸ hello", "unknown");
    expect(markup).toContain("▸ hello");
  });
});
