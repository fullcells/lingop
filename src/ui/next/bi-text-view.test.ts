import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const source = readFileSync(
  new URL("./bi-text-view.tsx", import.meta.url),
  "utf8",
);

describe("BiTextView loading state", () => {
  it("keeps ready focus-language text visible while annotations load", () => {
    expect(source).toMatch(/\{!focusA8n && \(\s*<span className="lingop-l10n-a8n-element__focus-plain-text">\s*\{focusLangText\}/);
    expect(source).not.toContain(
      "!focusA8n && !loadingFocusA8n && preparedFocusA8n !== null",
    );
  });
});
