import { describe, expect, it } from "vitest";
import { getEffectiveHintStreak, getHeadwordProgress } from "./headword-progress.js";
import { deleteWordStreaks, setWordStreaksByDelta, setWordStreaksToValue } from "./user-word-streaks.js";
import { wordListProgressV3 } from "./word-list-display-v3.js";
import { englishHeadwords } from "../data/headword-relationships/en.js";
import { spanishHeadwords } from "../data/headword-relationships/es.js";

describe("headword progress", () => {
  it("derives one headword without changing the saved spelling scores", () => {
    const raw = Object.freeze({ ROJO: 10, ROJA: 3, ROJAS: 2 });
    const p = getHeadwordProgress("es", raw);
    expect(p).toBe(getHeadwordProgress("es", raw));
    expect(p).toMatchObject({ headwordCount: 1, wordFormCount: 3 });
    expect(p.getWordFormProgress("rojas")).toEqual({
      headword: "ROJO", wordForm: "ROJAS", wordFormStreak: 2,
      headwordStreakTotal: 15, sharedStreakTotal: 15, effectiveHintStreak: 3,
    });
    expect(p.getWordFormProgress("rojos").effectiveHintStreak).toBe(1);
    expect(Object.keys(raw)).toHaveLength(3);
  });

  it("allows only one borrowed point, including for a zero or unseen form", () => {
    for (const score of [0, 1, 2, 3, 99, 100]) {
      expect(getEffectiveHintStreak("en", { CATS: score, CAT: 100 }, "cats")).toBe(score + 1);
      expect(getEffectiveHintStreak("en", { CATS: score }, "cats")).toBe(score);
    }
    expect(getEffectiveHintStreak("en", undefined, "go")).toBe(0);
    expect(getEffectiveHintStreak("es", { ROJA: 1, ROJAS: 1, ROJOS: 1 }, "rojo")).toBe(1);
  });

  it("deduplicates verified verbs while keeping practice independent", () => {
    const p = getHeadwordProgress("en", { GO: 10, WENT: 2, SWAM: 6, SWUM: 1 });
    expect(p.headwordCount).toBe(2);
    expect(p.getWordFormProgress("went")).toMatchObject({
      headword: "GO", headwordStreakTotal: 12, sharedStreakTotal: 2, effectiveHintStreak: 2,
    });
    expect(p.getWordFormProgress("swim").effectiveHintStreak).toBe(0);
    expect(p.getWordFormProgress("gone").effectiveHintStreak).toBe(0);
    expect(p.getHeadwordListProgress(["go", "gone", "swim", "cats", "cat"])).toEqual({ seen: 2, total: 3 });
    expect(p.getNewHeadwordForms(["gone", "swim", "Cats", "cat", "dogs"])).toEqual(["Cats", "dogs"]);
  });

  it("counts watches with watch but keeps each spelling's hints independent", () => {
    const p = getHeadwordProgress("en", { WATCH: 1, WATCHES: 2, WATCHED: 10 });
    expect(p.headwordCount).toBe(1);
    expect(p.getWordFormProgress("watch")).toMatchObject({ headwordStreakTotal: 13, sharedStreakTotal: 1, effectiveHintStreak: 1 });
    expect(p.getWordFormProgress("watches")).toMatchObject({ headword: "WATCH", sharedStreakTotal: 2, effectiveHintStreak: 2 });
    expect(p.getWordFormProgress("watched").sharedStreakTotal).toBe(10);
    expect(p.getWordFormProgress("watching").effectiveHintStreak).toBe(0);
  });

  it("preserves accents, protected homographs and fallback languages", () => {
    const raw = { HABLO: 9, HABLÓ: 1, ROJAS: 2, ROJO: 1 };
    const p = getHeadwordProgress("es", raw);
    expect(p.headwordCount).toBe(2);
    expect(p.getWordFormProgress("habló")).toMatchObject({ headword: "HABLAR", effectiveHintStreak: 1 });
    for (const form of ["FUI", "VINO", "CARA", "CARO", "MÚSICA", "MÚSICO", "CASA", "CASO", "HERMANA", "INVENTADA"]) {
      expect(p.getHeadword(form)).toBe(form);
    }
    expect(getHeadwordProgress("en", raw).headwordCount).toBe(4);
    expect(getHeadwordProgress("en", {}).getHeadword("saw")).toBe("SAW");
    expect(getEffectiveHintStreak("mt", raw, "rojas")).toBe(2);
    expect(getHeadwordProgress("mt", raw).headwordCount).toBe(4);
  });

  it("uses a new snapshot after a penalty, mastery change, or deletion", () => {
    const raw = { ROJO: 10, ROJAS: 6 };
    const before = getHeadwordProgress("es", raw);
    const after = setWordStreaksByDelta(raw, [{ word: "rojas", streakDelta: -5 }]);
    expect(after).toEqual({ ROJO: 10, ROJAS: 1 });
    expect(getEffectiveHintStreak("es", after, "rojas")).toBe(2);
    expect(before.getWordFormProgress("rojas").wordFormStreak).toBe(6);
    const mastered = setWordStreaksToValue(after, ["rojas"], 10);
    expect(getHeadwordProgress("es", mastered).getWordFormProgress("rojas").wordFormStreak).toBe(10);
    const remaining = deleteWordStreaks(mastered, ["rojo"]);
    expect(getHeadwordProgress("es", remaining).getWordFormProgress("rojo").headwordStreakTotal).toBe(10);
    expect(getHeadwordProgress("es", deleteWordStreaks(remaining, ["rojas"])).headwordCount).toBe(0);
  });

  it("counts a stored zero once across nested list variants", () => {
    function node(id: number, forms: string[]) {
      return { list: { id, lang: "es", title: "", anchor_list_id: null, updated_at: "", sublists: [],
        words: forms.map((text, i) => ({ id: i, list_id: id, position: i, text })) }, children: [] };
    }
    const tree = { ...node(1, ["rojo", "roja"]), children: [node(2, ["ROJOS", "libros", "libro"])] };
    expect(wordListProgressV3(tree, { ROJAS: 0 })).toEqual({ total: 2, seen: 1 });
  });

  for (const [lang, data] of [["es", spanishHeadwords], ["en", englishHeadwords]] as const) {
    it(`checks every ${lang} link in both directions and keeps the policy order-independent`, () => {
      for (const section of ["separateStreaks", "sharedStreaks"] as const) {
        for (const [head, forms] of Object.entries(data[section])) {
          expect(forms.length).toBeGreaterThan(0);
          for (const form of forms) {
            const p = getHeadwordProgress(lang, { [form]: 2, [head]: 2 });
            expect(p.getHeadword(form)).toBe(head);
            expect(p.headwordCount).toBe(1);
            for (const text of [head, form]) {
              expect(p.getWordFormProgress(text).effectiveHintStreak).toBe(section === "sharedStreaks" ? 3 : 2);
            }
          }
        }
      }
    });
  }
});

it("uses one NFC score per spelling across search, hints, lists, edits and resets", () => {
  const raw = Object.freeze({ "HABLO\u0301": 9, "habló": 3, HABLO: 2, HABLÓ: 4 });
  const p = getHeadwordProgress("es", raw);
  expect(p.getEncounteredHeadwords(" hablo\u0301 ")).toEqual([
    { headword: "HABLAR", headwordStreakTotal: 11, wordForms: ["HABLO", "HABLÓ"] },
  ]);
  expect(p.getWordFormProgress("hablo\u0301")).toMatchObject({ wordForm: "HABLÓ", wordFormStreak: 9 });
  expect(p.getHeadwordListProgress(["hablo\u0301", "hablo", "habló"])).toEqual({ seen: 1, total: 1 });
  expect(getEffectiveHintStreak("es", raw, "hablo\u0301", "form")).toBe(9);
  expect(getEffectiveHintStreak("es", raw, "hablo", "form")).toBe(2);
  expect(setWordStreaksToValue(raw, ["hablo\u0301"], 0)).toEqual({ HABLÓ: 0, HABLO: 2 });
  expect(setWordStreaksByDelta(raw, [{ word: "habló", streakDelta: -5 }])).toEqual({ HABLÓ: 4, HABLO: 2 });
  expect(deleteWordStreaks(raw, ["hablo\u0301"])).toEqual({ HABLO: 2 });
  expect(getHeadwordProgress("es", { SI: 1, SÍ: 2, ANO: 1, AÑO: 2 }).wordFormCount).toBe(4);
  expect(getHeadwordProgress("ko", { 가: 2, "가": 6 }).wordFormCount).toBe(1);
});
