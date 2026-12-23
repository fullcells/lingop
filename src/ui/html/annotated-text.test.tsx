import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create } from "react-test-renderer";
import { describe, expect, it } from "vitest";
import type { AnnotatedText, AnnotatedToken } from "../../core/annotation/types.js";
import { getAnnotatedSpelling } from "../../core/language/annotation-spelling.js";
import { SpellingSystem as S } from "../../core/language/spelling-systems.js";
import { AnnotatedTextView, type AnnotatedTextViewHandle } from "../next/annotated-text.js";
import { renderAnnotatedTextHTML, renderAnnotatedTextHTMLSync as sync } from "./index.js";

function text(tokens: AnnotatedToken[], lang = "ja"): AnnotatedText {
  return { tokens, lang, lang_text: tokens.map(t => t.text).join(""), ref: null, owner_id: null,
    containsPhonetics: tokens.some(t => !!t.phoneticToken), containsGloss: tokens.some(t => !!t.gloss) };
}
const examples: [AnnotatedToken, string[]][] = [
  [{ text: "向かい", isWord: 1, phoneticToken: [["向", "む"], ["か"], ["い"]] }, ["mu", "ka", "i"]],
  [{ text: "パン屋", isWord: 1, phoneticToken: [["パ"], ["ン"], ["屋", "や"]] }, ["pa", "n'", "ya"]],
  [{ text: "スーパー", isWord: 1 }, ["suupaa"]],
  [{ text: "スーパー", isWord: 1, phoneticToken: [["ス"], ["ー"], ["パ"], ["ー"]] }, ["su", "u", "pa", "a"]],
  [{ text: "学校", isWord: 1, phoneticToken: [["学", "がっ"], ["校", "こう"]] }, ["gak", "kou"]],
];
const ruby = (html: string) => [...html.matchAll(/<rt[^>]*>([^<]*)<\/rt>/g)].map(m => m[1]);
const view = { showSpelling: "ALWAYS", showGlossText: "NEVER", showGlossEmoji: "NEVER",
  showLocalMainTextReadingGuide: false, enableWordStreaks: false } as const;

describe("standalone annotated text", () => {
  it.each(examples)("matches React part for part for %o", async (token, expected) => {
    const annotatedText = text([token]);
    const original = structuredClone(annotatedText);
    for (const spellingSystem of [S.JA_ROMAJI, S.JA_HIRAGANA, S.JA_KATAKANA]) {
      const preparedSpelling = await getAnnotatedSpelling(annotatedText, spellingSystem);
      const props = { ...view, annotatedText, spellingSystem };
      const html = sync(props);
      expect(await renderAnnotatedTextHTML(props)).toBe(html);
      expect(sync({ ...props, preparedSpelling })).toBe(html);
      const react = renderToStaticMarkup(<AnnotatedTextView {...props} preparedSpelling={preparedSpelling} />);
      const rows = [...react.matchAll(/class="phonic-spelling"[^>]*>([^<]*)<\/span>/g)]
        .map(m => m[1]!.trim().replaceAll("&#x27;", "'")).filter(Boolean);
      expect(ruby(html)).toEqual(rows);
      if (spellingSystem === S.JA_ROMAJI) expect(rows).toEqual(expected);
      expect(sync({ ...props, showMainText: false, fragment: true })).toBe(preparedSpelling.text);
    }
    expect(annotatedText).toEqual(original);
  });

  it("keeps readings apart in React and HTML, except Simple Phonemes and a caller's own gap", async () => {
    const contents = text([{ text: "目錄", isWord: 1, phoneticToken: [["目", "muk6"], ["錄", "luk6"]] }], "yue");
    const food = text([{ text: "食べる", isWord: 1, phoneticToken: [["食", "た"], ["べ"], ["る"]] }]);
    const sign = text([{ text: "elephant", isWord: 1, phoneticToken: [["elephant", "EH1 L AH0 F AH0 N T"]] }], "en");
    for (const [annotatedText, spellingSystem, padded] of [[contents, null, 2], [contents, S.YUE_YALE, 2],
      [food, S.JA_HIRAGANA, 1], [food, S.JA_ROMAJI, 3], [sign, S.EN_CL_PHONEMES, 0]] as const) {
      const props = { ...view, annotatedText, spellingSystem, preparedSpelling: await getAnnotatedSpelling(annotatedText, spellingSystem) };
      const react = renderToStaticMarkup(<AnnotatedTextView {...props} />);
      for (const html of [react, sync(props)]) expect(html.match(/padding-inline:1px/g) ?? []).toHaveLength(padded);
      const own = renderToStaticMarkup(<AnnotatedTextView {...props} astyle={{ tokenPhonicsColumnGap: "0" }} />);
      expect(own).not.toContain("padding-inline:1px");
    }
    const row = renderToStaticMarkup(<AnnotatedTextView {...view} annotatedText={food} spellingSystem={null} showMainText={false} />);
    expect(row.match(/padding-inline:1px/g)).toHaveLength(1);
  });

  it("updates a kana-only React view without changing containsPhonetics", async () => {
    const annotatedText = text([{ text: "スーパー", isWord: 1 }]);
    const ref = createRef<AnnotatedTextViewHandle>();
    let tree: ReturnType<typeof create>;
    await act(async () => {
      tree = create(<AnnotatedTextView {...view} annotatedText={annotatedText} ref={ref} spellingSystem={S.JA_ROMAJI} />);
    });
    expect(ref.current?.getSpelling()).toBe("suupaa");
    expect(annotatedText.containsPhonetics).toBe(false);
    await act(async () => tree.unmount());
  });

  it("uses hint policy for readings and glosses, groups punctuation and preserves blank lines", () => {
    const annotatedText = text([{ text: "「", isWord: 0 }, { ...examples[0]![0], gloss: "To face" },
      { text: "」", isWord: 0 }, { text: "\n\n", isWord: 0 }, { text: "駅", isWord: 1 }]);
    const props = { annotatedText, fragment: true, showTokenGlossPrefix_TO__: false,
      showSpelling: "ON_HINT", showGlossText: "ON_HINT" } as const;
    expect(sync(props)).toBe('<span style="display:inline-block;white-space:pre">「向かい」</span><br><br>駅');
    const html = sync({ ...props, isTokenHinted: ({ index }) => index === 1 });
    expect(ruby(html)).toEqual(["む"]);
    expect(html).toContain(">face</small>");
    expect(sync({ ...props, showSpelling: "NEVER", showMainText: false })).toBe("<br><br>");
  });

  it("accepts prepared Cantonese and rejects stale conversions, even at the same token count", async () => {
    const annotatedText = text([{ text: "粵", isWord: 1, phoneticToken: [["粵", "jyut6"]] }], "yue");
    const spellingSystem = S.YUE_IPA;
    const preparedSpelling = await getAnnotatedSpelling(annotatedText, spellingSystem);
    const props = { annotatedText, preparedSpelling };
    expect(sync(props)).toBe(await renderAnnotatedTextHTML({ annotatedText, spellingSystem }));
    expect(() => sync({ ...props, spellingSystem: S.YUE_YALE })).toThrow(/preparedSpelling/);
    expect(() => sync({ ...props, annotatedText: text([{ text: "音", isWord: 1 }], "yue") })).toThrow(/preparedSpelling/);
    expect(ruby(sync({ ...props, spellingSystem: null }))).toEqual(["jyut6"]);
  });

  it("refreshes an edited reading even if the characters and guide are unchanged", async () => {
    const original = text([{ text: "生", isWord: 1, phoneticToken: [["生", "なま"]] }]);
    const preparedSpelling = await getAnnotatedSpelling(original, S.JA_ROMAJI);
    const edited = text([{ text: "生", isWord: 1, phoneticToken: [["生", "せい"]] }]);
    expect(ruby(sync({ annotatedText: edited, preparedSpelling }))).toEqual(["sei"]);
    const { sourceKey, ...legacy } = preparedSpelling;
    expect(sourceKey).toBeDefined();
    expect(ruby(sync({ annotatedText: original, preparedSpelling: legacy }))).toEqual(["nama"]);
  });

  it("escapes text, readings, glosses, emoji and attributes without a DOM", () => {
    const annotatedText = text([{ text: "<&", isWord: 1, gloss: "<img>", phoneticToken: [["<&", "</rt>"]] }], 'en" onclick="x');
    const html = sync({ annotatedText, showGlossText: "ALWAYS", showGlossEmoji: "ALWAYS", getTokenEmoji: () => "<svg>",
      wordClassName: 'word" id="bad', astyle: { mainTextSize: 16, spellingSize: 9, mainTextColor: 'red" id="bad' } });
    expect(html).toContain("font-size:16px");
    expect(html).toContain("font-size:9px");
    for (const value of ["&lt;&amp;", "&lt;/rt&gt;", "&lt;img&gt;"]) expect(html).toContain(value);
    expect(html.replace(/<[^>]*>/g, "")).toContain("&lt;svg&gt;");
    expect(html).not.toMatch(/ onclick="| id="|<img|<svg/);
  });
});
