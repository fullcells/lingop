import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const coreDirectory = fileURLToPath(new URL(".", import.meta.url));

describe("emojify's English lemmatizer", () => {
  // AnnotatedTextView and LingopClientDataProvider import emojify for its display helpers.
  // A static import would put the lemmatizer's 1.3 MB word list in every app that renders text.
  it("is not imported statically", async () => {
    const source = await readFile(`${coreDirectory}/emojify.ts`, "utf8");
    const staticImports = source.match(/^import(?!\s+type\b)[^;]*from\s+"[^"]+";/gm) ?? [];
    expect(staticImports.filter((line) => line.includes("morphologize-en-word"))).toEqual([]);
    expect(source).toContain('import("./morphology/morphologize-en-word.js")');
  });
});
