import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { spellingFontFamily, SpellingSystem, SpellingSystemsByLang } from "./spelling-systems.js";

describe("spelling systems", () => {
  it("retains OmniAccess's default spelling system order", () => {
    expect(SpellingSystemsByLang.ja?.[0]).toBe(SpellingSystem.JA_ROMAJI);
    expect(SpellingSystemsByLang.yue?.[0]).toBe(
      SpellingSystem.YUE_JYUTPING,
    );
    expect(SpellingSystemsByLang["cmn-hant"]?.[0]).toBe(
      SpellingSystem.CMN_PINYIN,
    );
    expect(SpellingSystemsByLang.en?.[0]).toBe(SpellingSystem.EN_CL_PHONEMES);
  });

  it("gives each romanization a font that sets its tone marks", () => {
    expect(spellingFontFamily(SpellingSystem.YUE_JYUTPING)).toBe("LS Jyutping");
    expect(spellingFontFamily(SpellingSystem.YUE_JYUTPING_DIACRITICS_TZW)).toBe("LS Jyutping");
    // m̀h (唔) needs a font that can place a mark on m; annotated-text.css bundles this one.
    expect(spellingFontFamily(SpellingSystem.YUE_YALE)).toMatch(/^"Lingop Noto Sans Hints", /);
    expect(readFileSync(new URL("../../ui/next/annotated-text.css", import.meta.url), "utf8"))
      .toContain('font-family: "Lingop Noto Sans Hints";');
    expect(spellingFontFamily(SpellingSystem.YUE_IPA)).toBe("Arial");
    expect(spellingFontFamily(SpellingSystem.EN_CL_DIACRITICS_BRE)).toBe("Noto Sans, sans-serif");
    expect(spellingFontFamily(SpellingSystem.YUE_SLWONG_ROMAN_DIACRITICS)).toBeUndefined();
    expect(spellingFontFamily(SpellingSystem.JA_ROMAJI)).toBeUndefined();
    expect(spellingFontFamily(null)).toBeUndefined();
  });

  it("retains persisted legacy enum values", () => {
    expect(SpellingSystem.YUE_IPA_SLWONG_DIACRITCS).toBe(
      "YUE_IPA_SLWONG_DIACRITICS",
    );
    expect(SpellingSystem.YUE_IPA_TONE_NUMBERS).toBe("YUE_IPA_TONE_NUMBER");
  });
});
