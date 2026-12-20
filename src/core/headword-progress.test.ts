import { describe, expect, it } from "vitest";
import { getEffectiveHintStreak, getHeadwordProgress, getReviewedWordFormSpelling } from "./headword-progress.js";
import { deleteWordStreaks, setWordStreaksByDelta, setWordStreaksToValue } from "./user-word-streaks.js";
import { wordListProgressV3 } from "./word-list-display-v3.js";
import { germanHeadwords } from "../data/headword-relationships/de.js";
import { galicianHeadwords } from "../data/headword-relationships/gl.js";
import { greekHeadwords } from "../data/headword-relationships/el.js";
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

  for (const [lang, data] of [["de", germanHeadwords], ["el", greekHeadwords], ["gl", galicianHeadwords], ["es", spanishHeadwords], ["en", englishHeadwords]] as const) {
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

describe("Modern Greek headwords", () => {
  it("handles final sigma, combining tonos, and variant-first introductions", () => {
    const p = getHeadwordProgress("el", { "γα\u0301τες": 2, ΓΆΤΕΣ: 1, ΓΆΤΑΣ: 5, ΓΑΤΏΝ: 20 });
    expect(p.getEncounteredHeadwords("γάτα")).toEqual([{
      headword: "ΓΆΤΑ", headwordStreakTotal: 27, wordForms: ["ΓΆΤΑΣ", "ΓΆΤΕΣ", "ΓΑΤΏΝ"],
    }]);
    expect(p.getWordFormProgress("γάτεσ")).toMatchObject({ wordFormStreak: 2, effectiveHintStreak: 3 });
    expect(p.getWordFormProgress("γάτα")).toMatchObject({ wordFormStreak: 0, effectiveHintStreak: 1 });
    expect(p.getWordFormProgress("γατών")).toMatchObject({ sharedStreakTotal: 20, effectiveHintStreak: 20 });
    expect(p.getNewHeadwordForms(["γάτα", "κόκκινη", "κόκκινα", "κόκκινος", "έφαγε", "τρώω"])).toEqual(["κόκκινη", "έφαγε"]);
    expect(p.getHeadwordListProgress(["γάτας", "γάτες", "κόκκινη", "κόκκινο"])).toEqual({ seen: 1, total: 2 });
  });

  it("keeps tonal contrasts, ambiguous spellings and unrelated nouns independent", () => {
    const { getHeadword } = getHeadwordProgress("el", {});
    for (const form of ["ΚΑΦΈ", "ΚΑΦΈΣ", "ΚΟΝΤΆ", "ΆΔΕΙΑ", "ΆΛΟΓΟΣ", "ΦΊΛΗ", "ΦΊΛΟΣ",
      "ΠΟΡΤΟΚΆΛΙ", "ΠΟΡΤΟΚΑΛΊ", "ΠΟΎ", "ΠΟΥ", "Ή", "Η", "ΓΑΤΕΣ", "ΜΕΓΆΛΟΣ ΑΔΕΡΦΌΣ"]) {
      expect(getHeadword(form)).toBe(form);
    }
    expect(getHeadword("άλογα")).toBe("ΆΛΟΓΟ");
    expect(getHeadword("πορτοκαλιού")).toBe("ΠΟΡΤΟΚΆΛΙ");
    expect(getHeadwordProgress("en", {}).getHeadword("γάτες")).toBe("ΓΆΤΕΣ");
  });

  it("groups verb forms without borrowing hints", () => {
    const p = getHeadwordProgress("el", { ΤΡΏΩ: 99, ΈΦΑΓΕ: 2, ΦΆΕ: 1 });
    expect(p.getWordFormProgress("έφαγε")).toMatchObject({
      headword: "ΤΡΏΩ", headwordStreakTotal: 102, effectiveHintStreak: 2,
    });
    expect(p.getWordFormProgress("φάει").effectiveHintStreak).toBe(0);
  });
});

describe("German headwords", () => {
  it("keeps umlaut plurals separate for recall and only lends a hint across transparent endings", () => {
    const p = getHeadwordProgress("de", { HAUS: 8, "HA\u0308USER": 2, HÄUSER: 1, KATZEN: 2, KATZE: 10 });
    expect(p).toMatchObject({ headwordCount: 2, wordFormCount: 4 });
    expect(p.getWordFormProgress("Häuser")).toMatchObject({
      headword: "HAUS", wordFormStreak: 2, headwordStreakTotal: 10, effectiveHintStreak: 2,
    });
    expect(p.getWordFormProgress("Hauses").effectiveHintStreak).toBe(1);
    expect(p.getWordFormProgress("Katzen").effectiveHintStreak).toBe(3);
    expect(p.getHeadword("Hauser")).toBe("HAUSER");
    expect(p.getNewHeadwordForms(["Häusern", "rote", "rotes", "ging", "gegangen"])).toEqual(["rote", "ging"]);
  });

  it("keeps case collisions, particles and compounds independent", () => {
    const p = getHeadwordProgress("de", {});
    for (const form of ["WEISS", "SCHWAMM", "SPIELE", "WAREN", "SCHLOSS", "MASSEN", "BÄNKE",
      "LIEBE", "SEINE", "MACHT", "AN", "RUFT AN", "HAUSTÜR", "KATZENFUTTER"]) {
      expect(p.getHeadword(form)).toBe(form);
    }
    expect(p.getHeadword("angerufen")).toBe("ANRUFEN");
    expect(p.getHeadword("gegangen")).toBe("GEHEN");
    expect(p.getHeadword("größer")).toBe("GROSS");
    expect(getHeadwordProgress("en", {}).getHeadword("Häuser")).toBe("HÄUSER");
  });

  it("keeps stored keys and displays reviewed nouns and sharp s without inventing a score", () => {
    const raw = Object.freeze({ STRASSEN: 0, GING: 2, GEGANGEN: 4 });
    const p = getHeadwordProgress("de", raw);
    expect(p.getEncounteredHeadwords("Straße")).toEqual([
      { headword: "STRASSE", wordForms: ["STRASSEN"], headwordStreakTotal: 0 },
    ]);
    expect(p.getHeadwordListProgress(["Straßen", "Straße", "gehen", "gehe"])).toEqual({ seen: 2, total: 2 });
    expect(p.getWordFormProgress("gehen")).toMatchObject({ wordFormStreak: 0, effectiveHintStreak: 0 });
    expect(getReviewedWordFormSpelling("de", "STRASSE")).toBe("Straße");
    expect(getReviewedWordFormSpelling("de", "ha\u0308user")).toBe("Häuser");
    expect(getReviewedWordFormSpelling("de", "GRÖSSER")).toBe("größer");
    expect(getReviewedWordFormSpelling("de", "WEISS")).toBeUndefined();
    expect(getReviewedWordFormSpelling("en", "STRASSE")).toBeUndefined();
    expect(deleteWordStreaks(raw, ["Straßen"])).toEqual({ GING: 2, GEGANGEN: 4 });
  });

  it("round-trips every displayed German spelling to the exact key used by controls", () => {
    for (const groups of Object.values(germanHeadwords)) {
      for (const [headword, forms] of Object.entries(groups)) {
        for (const key of [headword, ...forms]) {
          expect(getReviewedWordFormSpelling("de", key)?.toUpperCase().normalize("NFC")).toBe(key);
        }
      }
    }
  });
});

describe("Galician headwords", () => {
  it("counts attached pronouns together but never transfers their scores", () => {
    const streaks = Object.freeze({ GÚSTAME: 9, GÚSTOCHE: 2, GÚSTASME: 0, TES: 7, TEÑO: 3 });
    const progress = getHeadwordProgress("gl", streaks);
    expect(progress.headwordCount).toBe(2);
    expect(progress.wordFormCount).toBe(5);
    expect(progress.getWordFormProgress("gu\u0301stoche")).toMatchObject({
      headword: "GUSTAR", headwordStreakTotal: 11, effectiveHintStreak: 2,
    });
    expect(progress.getHeadword("teñen")).toBe("TER");
    for (const mode of ["form", "comprehension"] as const) {
      expect(getEffectiveHintStreak("gl", streaks, "gústasme", mode)).toBe(0);
      expect(getEffectiveHintStreak("gl", streaks, "gústalle", mode)).toBe(0);
    }
  });

  it("keeps accents, ambiguous words and contractions distinct", () => {
    const progress = getHeadwordProgress("gl", { MAZÁ: 9, MAZÁS: 1 });
    for (const word of ["A", "Á", "O", "AO", "DA", "DO", "NA", "FOI", "FUI", "SON", "CASA", "COMO", "E", "CAL", "CANTOS", "FALO", "NON ME GUSTA"]) {
      expect(progress.getHeadword(word)).toBe(word);
    }
    expect(progress.getHeadword("é")).toBe("SER");
    expect(progress.getNewHeadwordForms(["bebendo", "bebo", "libros", "libro"])).toEqual(["bebendo", "libros"]);
    expect(progress.getWordFormProgress("mazás").effectiveHintStreak).toBe(2);
    expect(getEffectiveHintStreak("gl", { MAZÁ: 9, MAZÁS: 1 }, "mazás", "form")).toBe(1);
    expect(getHeadwordProgress("es", {}).getHeadword("gústasme")).toBe("GÚSTASME");
  });
});
