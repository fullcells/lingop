import { describe, expect, it, vi } from "vitest";
import { annotationColumns, convertAnnotatedEntryToAText as read, convertAnnotatedTokensToAEntry as save } from "./converters.js";
import { utilsFetchAnnotation } from "./fetch-annotation.js";
import type { AnnotationEntry, AnnotatedText } from "./types.js";

const ref = { db: { table: "custom_sources", column: "text", id: 7 } };
const base = { lang: "yue", lang_text: "如果。", ref, owner_id: "owner" };
const original: AnnotationEntry = {
  ...base,
  lang_tokens: { texts: ["如果", "。"], isWordList: [1, 0] },
  lang_gloss: ["if", null],
  lang_phonetics_2: [[["如", "jyu4"], ["果", "gwo2"]], null],
};

describe("storage-only annotation transition", () => {
  it.each<AnnotationEntry>([
    original,
    { ...original, lang: "ja", lang_text: "学校。", lang_tokens: { texts: ["学校", "。"], isWordList: [1, 0] },
      lang_gloss: ["school", "。"], lang_phonetics_2: [[["学", "がっ"], ["校"]], null] },
    { ...original, lang: "ko", lang_text: "갔", lang_tokens: { texts: ["가", "‿았"], isWordList: [1, 1] },
      lang_gloss: ["go", "-ed"], lang_phonetics_2: null },
    { ...original, lang: "mt", lang_text: "Inħobb", lang_tokens: { texts: ["√ħbb", "In•o••"], isWordList: [1, 1] },
      lang_gloss: ["LOVE", "I love"], lang_phonetics_2: null },
    { ...original, lang_gloss: [null, null], lang_phonetics_2: [null, null] },
    { ...original, lang_gloss: null, lang_phonetics_2: null },
    { ...original, lang_gloss: null, lang_phonetics_2: [[["如", "a>b|c"], ["果"]], null] },
  ])("round-trips $lang_text without changing the app model", (row) => {
    const before = structuredClone(row);
    const model = read(row)!;
    const units = save(model, "units");
    expect(units).toStrictEqual({ ...base, lang: row.lang, lang_text: row.lang_text,
      lang_tokens: row.lang_tokens, lang_units: row.lang_gloss ? { glosses: row.lang_gloss } : null,
      lang_phonetics_3: row.lang_phonetics_2 });
    expect(read(JSON.parse(JSON.stringify(units)))).toStrictEqual(model);
    expect(read(save(read(units, "units")!, "legacy"))).toStrictEqual(model);
    expect(row).toStrictEqual(before);
  });

  it("reads one side only, including deliberate clears on a mixed row", () => {
    const both = { ...original, lang_units: null, lang_phonetics_3: null };
    expect(read(both)).toEqual(read(original));
    expect(read(both, "legacy")).toEqual(read(original));
    expect(read(both, "units")).toMatchObject({ containsGloss: false, containsPhonetics: false });
    expect(read(both, "units")!.tokens[0]).toStrictEqual({ text: "如果", isWord: 1 });
    expect(annotationColumns()).not.toContain("lang_units");
    expect(annotationColumns("units")).not.toContain("lang_gloss");
  });

  it("refuses to flatten a partial, misaligned or richer new record", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const units = save(read(original)!, "units");
      const missing = { ...units };
      delete missing.lang_phonetics_3;
      for (const bad of [
        missing, { ...units, lang_units: { glosses: ["if"] } },
        { ...units, lang_units: { glosses: ["if", null], headwords: ["如果", null] } },
        { ...units, lang_units: { glosses: [["if", "then"], null] } },
        { ...units, lang_phonetics_3: ["spoken", "←"] },
        { ...units, lang_phonetics_3: [[["word", 17]], null] },
      ]) expect(read(bad as AnnotationEntry, "units")).toBeNull();
      expect(read(original, "units")).toBeNull();
      expect(read(units, "legacy")).toBeNull();
    } finally { log.mockRestore(); }
  });

  it("passes the read switch through the queue, warms the cache, and never regenerates malformed rows", async () => {
    let row = save(read(original)!, "units");
    const select = vi.fn((fields: string) => {
      expect(fields).toEqual(annotationColumns("units"));
      const query = {
        eq: () => query,
        then: (resolve: (result: unknown) => void) => resolve({ data: [row], error: null }),
      };
      return query;
    });
    const generate = vi.fn();
    const args = {
      annotationReadFormat: "units" as const, annotationsByLangNTextCache: { current: {} },
      localization: { text: base.lang_text, l10n_lang: base.lang, sourceContent: { ...base, text: base.lang_text } },
      accessToken: "fixture", annotateFetchImpl: generate,
      supabaseClient: { from: vi.fn(() => ({ select })) },
    } as unknown as Parameters<typeof utilsFetchAnnotation>[0];
    expect(await utilsFetchAnnotation(args)).toEqual(read(original));
    expect(await utilsFetchAnnotation(args)).toEqual(read(original));
    expect(select).toHaveBeenCalledTimes(1);
    row = { ...row, lang_units: { glosses: [] } };
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const result: AnnotatedText | null = await utilsFetchAnnotation({ ...args, annotationsByLangNTextCache: { current: {} } });
      expect(result).toBeNull();
      expect(select).toHaveBeenCalledTimes(2);
      expect(generate).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
  });
});
