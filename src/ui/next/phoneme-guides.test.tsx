import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AnnotatedText } from "../../core/annotation/types.js";
import { getAnnotatedSpelling } from "../../core/language/annotation-spelling.js";
import { SpellingSystem } from "../../core/language/spelling-systems.js";
import { AnnotatedTextView } from "./annotated-text.js";
import { getHintOverhangs } from "./phoneme-guides.js";

describe("compact phoneme hints", () => {
  it("fits eye over i in sign using the spare width above s and gn", () => {
    const spans = [{ letters: 8, hint: 0 }, { letters: 4, hint: 14 }, { letters: 18, hint: 7 }];
    expect(getHintOverhangs(spans, 16)).toEqual([0, 4, 0]);
    spans[0]!.hint = 6;
    expect(getHintOverhangs(spans, 16)).toEqual([0, 0, 0]);
  });

  it("shares an empty span evenly and never overlaps adjacent wide hints", () => {
    const wide = { letters: 4, hint: 14 };
    expect(getHintOverhangs([wide, { letters: 3, hint: 0 }, wide], 16)).toEqual([1.5, 0, 1.5]);
    expect(getHintOverhangs([wide, wide], 16)).toEqual([0, 0]);
  });

  it.each([12, 16, 24, 32])("scales clearance and word edges at %ipx", size => {
    const unit = size / 16;
    const wide = { letters: 4 * unit, hint: 16 * unit };
    const narrow = { letters: 12 * unit, hint: 4 * unit };
    const space = { letters: 10 * unit, hint: 0, space: true };
    expect(getHintOverhangs([narrow, wide, narrow], size)).toEqual([0, 3 * unit, 0]);
    expect(getHintOverhangs([wide, space, wide, narrow], size)).toEqual([2 * unit, 0, 2 * unit, 0]);
  });
});

const annotation: AnnotatedText = {
  lang: "en", lang_text: "sign first.", containsPhonetics: true, containsGloss: false,
  ref: null, owner_id: null,
  tokens: [
    { text: "sign", isWord: 1, phoneticToken: [["sign", "S AY1 N"]] },
    { text: " ", isWord: 0 },
    { text: "first", isWord: 1, phoneticToken: [["first", "F ER1 S T"]] },
    { text: ".", isWord: 0 },
  ],
};
const system = SpellingSystem.EN_CL_PHONEMES;
const hints = (html: string) => Array.from(
  html.matchAll(/class="phonic-spelling"[^>]*>([^<]*)<\/span>/g), match => match[1]!.trim(),
).filter(Boolean);

describe("English Simple Phonemes in AnnotatedTextView", () => {
  it("sizes hints with the main text and flags only long, visible cues", async () => {
    const preparedSpelling = await getAnnotatedSpelling(annotation, system);
    const html = renderToStaticMarkup(<AnnotatedTextView annotatedText={annotation}
      preparedSpelling={preparedSpelling} astyle={{ mainTextSize: 32, spellingSize: 18, tokenPhonicsColumnGap: "4px" }} />);
    expect(html).toContain('data-phoneme-guides="above"');
    expect(html).toContain('data-tall-letters="true"');
    expect(html).toContain('data-hint-descender="true"');
    expect(html.match(/data-long-hint/g)).toHaveLength(1);
    expect(html).toContain("font-size:24px");
    expect(html).not.toContain("column-gap:4px");
    expect(hints(html)).toEqual(["eye", "n", "ur"]);
  });

  it("guides only the accent difference, retaining full target spelling without main text", async () => {
    const preparedSpelling = await getAnnotatedSpelling(annotation, system,
      { mode: "diff", source: "british", target: "us" });
    const props = { annotatedText: annotation, preparedSpelling };
    const html = renderToStaticMarkup(<AnnotatedTextView {...props} inline astyle={{ spellingOnBottom: true }} />);
    expect(html).toContain('data-phoneme-guides="below"');
    expect(hints(html)).toEqual(["ur"]);
    expect(html).not.toContain("data-long-hint");
    const spellingOnly = renderToStaticMarkup(<AnnotatedTextView {...props} showMainText={false} />);
    expect(spellingOnly).not.toContain("data-phoneme-guides");
    expect(hints(spellingOnly).join("")).toBe("seyenfurst.");
    expect(preparedSpelling.text).toBe("seyen furst.");
  });

  it("leaves hidden hints and English diacritics unstyled", async () => {
    const preparedSpelling = await getAnnotatedSpelling(annotation, system);
    const hidden = renderToStaticMarkup(<AnnotatedTextView annotatedText={annotation}
      preparedSpelling={preparedSpelling} showSpelling="ON_HINT" />);
    expect(hints(hidden)).toEqual([]);
    expect(hidden).not.toMatch(/data-long-hint|data-tall-letters|data-hint-descender/);
    const diacritics = await getAnnotatedSpelling(annotation, SpellingSystem.EN_CL_DIACRITICS);
    const html = renderToStaticMarkup(<AnnotatedTextView annotatedText={annotation}
      preparedSpelling={diacritics} astyle={{ mainTextSize: 32, spellingSize: 18 }} />);
    expect(html).not.toContain("data-phoneme-guides");
    expect(html).toContain("font-size:18px");
  });
});
