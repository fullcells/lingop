import { describe, expect, it } from "vitest";

import {
  checkTransientTextLength,
  countTextChars,
  normalizeTransientText,
  TRANSIENT_TEXT_LIMITS,
  TRANSIENT_TEXT_SERVER_TOLERANCE,
} from "./index.js";

const words = (count: number, separator = " ") =>
  Array.from({ length: count }, () => "word").join(separator);

describe("transient text limits", () => {
  it("allows 100 estimated input words and rejects more", () => {
    expect(TRANSIENT_TEXT_LIMITS.input.maxEstimatedWords).toBe(100);
    expect(checkTransientTextLength({ lang: "en", text: words(100) }).ok).toBe(true);
    expect(checkTransientTextLength({ lang: "en", text: words(101) })).toMatchObject({
      ok: false,
      exceeded: "words",
      estimatedWords: 101,
    });
  });

  it("counts newlines as word separators", () => {
    expect(checkTransientTextLength({ lang: "en", text: words(60, "\n\n") + "\n" + words(40) }))
      .toMatchObject({ ok: true, estimatedWords: 100 });
  });

  it("estimates Chinese-script words from characters", () => {
    expect(checkTransientTextLength({ lang: "yue", text: "字".repeat(250) }).ok).toBe(true);
    expect(checkTransientTextLength({ lang: "yue", text: "字".repeat(251) }).exceeded).toBe("words");
  });

  it("applies the character backstop to text the word estimate undercounts", () => {
    expect(checkTransientTextLength({ lang: "en", text: "x".repeat(2001) })).toMatchObject({
      ok: false,
      exceeded: "chars",
      estimatedWords: 1,
    });
  });

  it("uses looser limits for annotation and a server tolerance", () => {
    expect(checkTransientTextLength({ lang: "en", text: words(250), kind: "annotation" }).ok).toBe(true);
    expect(checkTransientTextLength({ lang: "en", text: words(251), kind: "annotation" }).ok).toBe(false);
    expect(checkTransientTextLength({
      lang: "en",
      text: words(110),
      tolerance: TRANSIENT_TEXT_SERVER_TOLERANCE,
    }).ok).toBe(true);
  });

  it("counts code points rather than UTF-16 units", () => {
    expect(countTextChars("a😀字")).toBe(3);
  });

  it("normalizes line endings, trailing spaces and blank lines", () => {
    expect(normalizeTransientText("  Hello \r\nthere\t\r\r\n\n\n\nBye　 \n\n"))
      .toBe("Hello\nthere\n\nBye");
    expect(normalizeTransientText("One line")).toBe("One line");
  });
});
