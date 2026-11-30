import { expect, test } from "vitest";

import { docs } from "./docs";
import { locales } from "./i18n";

test("every locale has the same sections, with translated titles and prose", () => {
  const ids = docs.en.map((doc) => doc.id);
  expect(ids).toEqual([
    "installation",
    "local",
    "cloud",
    "history",
    "merge",
    "secrets",
    "reference",
  ]);

  for (const locale of locales) {
    expect(docs[locale].map((doc) => doc.id)).toEqual(ids);
    expect(docs[locale].every((doc) => doc.content !== undefined)).toBe(true);
    expect(docs[locale].every((doc) => doc.text.length > 0)).toBe(true);
    // The nav title must match the heading in its Markdown file, in every locale.
    expect(docs[locale].every((doc) => doc.text.includes(doc.title))).toBe(
      true
    );
  }

  expect(docs.fr.map((doc) => doc.title)).not.toEqual(
    docs.en.map((doc) => doc.title)
  );
});
