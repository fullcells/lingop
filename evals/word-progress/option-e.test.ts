import { describe, expect, it } from "vitest";
import {
  deleteWordStreaks,
  setWordStreaksToMin1,
  setWordStreaksToValue,
} from "../../src/core/user-word-streaks.js";
import {
  createWordStreaksStore,
  type WordStreaksStorage,
} from "../../src/core/user-word-streaks-store.js";
import { candidate, compileRules, expose, progress, startQuestion, type Approval } from "./option-e.js";

// Synthetic course approvals only. These are not data for release.
function approved(form: string, head: string, features: string): Approval {
  return [form, head, [{ head, features }]];
}
const es = compileRules("es", [
  approved("roja", "rojo", "ADJ;FEM;SG"),
  approved("rojos", "rojo", "ADJ;MASC;PL"),
  ["rojas", "rojo", [{ head: "rojo", features: "ADJ;FEM;PL" }, { head: "roja", features: "N;FEM;PL" }]],
  approved("hablo", "hablar", "V;PRS"),
  approved("habló", "hablar", "V;PST"),
]);
const en = compileRules("en", [
  approved("cats", "cat", "N;PL"),
  approved("went", "go", "V;PST"),
  approved("gone", "go", "V;PTCP"),
  approved("swam", "swim", "V;PST"),
  approved("swum", "swim", "V;PTCP"),
]);

describe("offline proposals", () => {
  it.each([
    ["es", "rojo", "rojas", "ADJ;FEM;PL", true],
    ["es", "rojo", "rojos", "ADJ;MASC;PL", true],
    ["es", "rojo", "roja", "ADJ;FEM;SG", true],
    ["es", "libro", "libros", "N;MASC;PL", true],
    ["es", "papel", "papeles", "N;MASC;PL", true],
    ["en", "cat", "cats", "N;PL", true],
    ["en", "go", "went", "V;PST", false],
    ["en", "walk", "walked", "V;PST", false],
    ["en", "swim", "swum", "V;PTCP", false],
    ["es", "hablar", "habló", "V;PST", false],
    ["es", "niño", "niña", "N;FEM;SG", false],
    ["es", "pantalón", "pantalones", "N;MASC;PL", false],
  ] as const)("%s %s → %s uses features and spelling", (lang, head, form, features, share) => {
    expect(candidate(lang, form, [{ head, features }])).toEqual({ head: head.toUpperCase(), share });
  });

  it("does not infer from a suffix, gloss, or competing analyses", () => {
    expect(candidate("es", "casas", [])).toBeUndefined();
    expect(candidate("es", "cara", [
      { head: "caro", features: "ADJ;FEM;SG" }, { head: "cara", features: "N;SG" },
    ])).toBeUndefined();
    const analyses = [{ head: "rojo", features: "ADJ;FEM;PL" }, { head: "roja", features: "N;PL" }];
    expect(candidate("es", "rojas", analyses)).toBeUndefined();
    expect(candidate("es", "rojas", analyses, "rosa")).toBeUndefined();
    expect(candidate("es", "rojas", analyses, "rojo")).toEqual({ head: "ROJO", share: true });
    expect(candidate("es", "rojas", analyses.reverse(), "rojo")).toEqual({ head: "ROJO", share: true });
  });

  it("rejects duplicate keys, chains, and cycles", () => {
    const a = approved("c", "a", "V");
    const b = approved("a", "b", "V");
    expect(() => compileRules("es", [a, approved("C", "b", "V")])).toThrow();
    expect(() => compileRules("es", [a, b])).toThrow();
    expect(() => compileRules("es", [b, approved("b", "a", "V")])).toThrow();
    expect(() => compileRules("es", [["fui", "ir", []]])).toThrow();
    expect(() => compileRules("es", [approved("n", "n", "N")])).toThrow();
  });
});

describe("sum on read", () => {
  it("can hide a meaning hint even for a missing form without creating a score", () => {
    const raw = Object.freeze({ ROJAS: 1, ROJOS: 1, ROJA: 1 });
    const view = progress("es", raw, es);
    expect(view.count).toBe(1);
    expect(view.read("rojo")).toMatchObject({
      exact: undefined, newHead: false, sum: 3, showHint: false, mastered: false,
    });
    expect(view.read("rojo", "form").showHint).toBe(true);
    expect(Object.keys(raw)).toHaveLength(3);
    expect(progress("es", { ROJA: 1, ROJOS: 1, ROJAS: 1 }, es).read("rojo")).toEqual(view.read("rojo"));
  });

  it("counts verified irregulars once but keeps practice separate", () => {
    const view = progress("en", { GO: 12, WENT: 1, SWAM: 9, SWUM: 1, CAT: 2, CATS: 1 }, en);
    expect(view.count).toBe(3);
    expect(view.read("went")).toMatchObject({ head: "GO", sum: 1, showHint: true });
    expect(view.read("gone").sum).toBe(0);
    expect(view.read("swim")).toMatchObject({ newHead: false, showHint: true });
    expect(view.read("cats")).toMatchObject({ sum: 3, showHint: false });
  });

  it("deduplicates both sides of vocabulary list progress without borrowing irregular practice", () => {
    const view = progress("en", { WENT: 4 }, en);
    expect(view.listProgress(["go", "gone", "CAT", "cats"])).toEqual({ seen: 1, total: 2 });
    expect(view.read("go").showHint).toBe(true);
  });

  it("keeps ambiguous forms, accents and language boundaries intact", () => {
    const raw = { VINO: 1, FUI: 3, CARA: 2, CARO: 2, HABLO: 9, HABLÓ: 1 };
    const view = progress("es", raw, es);
    expect(view.count).toBe(5);
    for (const word of ["VINO", "FUI", "CARA", "CARO"]) expect(view.read(word).head).toBe(word);
    expect(view.read("habló").sum).toBe(1);
    expect(progress("es", raw).count).toBe(6);
    expect(progress("en", { ROJO: 5 }, es).read("rojas").showHint).toBe(true);
  });

  it("recomputes after edits and deletion and never lends mastery", () => {
    const raw = { ROJO: 2, ROJAS: 2 };
    const edited = setWordStreaksToValue(raw, ["rojo"], 10);
    expect(progress("es", edited, es).read("rojas")).toMatchObject({ sum: 12, mastered: false });
    const next = progress("es", deleteWordStreaks(edited, ["rojo"]), es);
    expect(next.read("rojas")).toMatchObject({ sum: 2, showHint: true });
    expect(next.count).toBe(1);
    expect(progress("es", deleteWordStreaks(edited, ["rojo", "rojas"]), es).count).toBe(0);
  });
});

describe("opt-in target scoring", () => {
  it("protects the missed spelling, even at a high family sum, until an independent recall", () => {
    const score = startQuestion("rojas");
    const raw = { ROJO: 100, ROJAS: 8, AZUL: 7 };
    const missed = score(raw, "miss");
    expect(missed).toEqual({ ROJO: 100, ROJAS: 0, AZUL: 7 });
    expect(score(missed, "miss")).toBe(missed);
    expect(score(missed, "correct")).toBe(missed);
    expect(startQuestion("rojas")(missed, "assisted")).toBe(missed);
    expect(expose(missed, ["rojas"])).toBe(missed);
    expect(setWordStreaksToMin1(missed, ["rojas"]).wordStreaks).toBe(missed);
    const view = progress("es", missed, es);
    expect(view.read("rojas")).toMatchObject({ sum: 100, hintScore: 0, showHint: true });
    expect(view.read("rojo").showHint).toBe(false);
    const next = startQuestion("rojas")(missed, "correct");
    expect(progress("es", next, es).read("rojas")).toMatchObject({ exact: 1, sum: 101, showHint: false });
    expect(progress("es", next, es).read("rojas", "form").showHint).toBe(true);
  });

  it("distinguishes an unknown spelling, an explicit zero and deletion", () => {
    const missed = startQuestion("rojas")({ ROJO: 5 }, "miss");
    expect(missed).toEqual({ ROJO: 5, ROJAS: 0 });
    expect(progress("es", { ROJAS: 0 }, es).count).toBe(1);
    expect(progress("es", missed, es).read("rojas").showHint).toBe(true);
    expect(progress("es", deleteWordStreaks(missed, ["rojas"]), es).read("rojas").showHint).toBe(false);
    expect(progress("es", { ROJO: 5, ROJAS: 1 }, es).read("rojas").showHint).toBe(false);
  });

  it("may bring other hints back when the sum falls below three", () => {
    const missed = startQuestion("rojas")({ ROJO: 1, ROJAS: 2 }, "miss");
    expect(progress("es", missed, es).read("rojo")).toMatchObject({ exact: 1, sum: 1, showHint: true });
  });

  it("skips unattributed mistakes, retries and double clicks, and caps each spelling", () => {
    const raw = { GO: 100, WENT: 1 };
    expect(startQuestion(null)(raw, "miss")).toBe(raw);
    expect(startQuestion("go")(raw, "correct")).toEqual(raw);
    const score = startQuestion("went");
    const after = score(raw, "correct");
    expect(after).toEqual({ GO: 100, WENT: 2 });
    expect(score(after, "correct")).toBe(after);
    expect(expose({}, ["rojas", "ROJAS", "roja"])).toEqual({ ROJAS: 1, ROJA: 1 });
  });

  it("retains a zero through the actual guest store and a restart", async () => {
    const data = new Map<string, string>();
    const storage: WordStreaksStorage = {
      async getItem(k) { return data.get(k) ?? null; },
      async setItem(k, v) { data.set(k, v); },
      async removeItem(k) { data.delete(k); },
    };
    const first = createWordStreaksStore({ storage });
    first.start();
    try {
      await first.setUserWordStreaksToValue("es", ["rojo"], 5);
      await first.setUserWordStreaksToValue("es", ["rojas"], 0);
    } finally { first.stop(); }
    const second = createWordStreaksStore({ storage });
    second.start();
    try {
      await second.ensureUserWordStreaksForLang("es");
      const raw = second.getSnapshot().userWordStreaks.es;
      expect(raw).toEqual({ ROJO: 5, ROJAS: 0 });
      expect(progress("es", raw!, es).read("rojas").showHint).toBe(true);
    } finally { second.stop(); }
  });
});
