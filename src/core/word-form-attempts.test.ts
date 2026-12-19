import { expect, it } from "vitest";
import { getHeadwordProgress } from "./headword-progress.js";
import { applyWordFormAttempts } from "./word-form-attempts.js";

it("keeps first encounters, assisted answers, floors and caps separate", () => {
  for (let score = 0; score <= 100; score++) {
    const current = Object.freeze({ CAT: 27, CATS: score });
    for (const result of ["correct", "incorrect", "assisted", "exposure"] as const) {
      const { words, newWordForms } = applyWordFormAttempts(current, [
        { wordForm: "cats", result }, { wordForm: "CATS", result },
        { wordForm: "went", result }, { wordForm: "  ", result },
      ]);
      expect(words).toEqual({
        CAT: 27, WENT: 1,
        CATS: result === "correct" ? Math.min(100, score + 1) :
          result === "incorrect" && score > 0 ? Math.max(1, score - 5) : score,
      });
      expect(newWordForms).toEqual(["WENT"]);
    }
  }
});

it("finds the whole group, including zeros, without fabricating a base encounter", () => {
  const progress = getHeadwordProgress("es", { ROJAS: 100, ROJA: 3, ROJOS: 0, LIBRO: 18 });
  expect(progress.getEncounteredHeadwords(" rojas ")).toEqual([
    { headword: "ROJO", headwordStreakTotal: 103, wordForms: ["ROJA", "ROJAS", "ROJOS"] },
  ]);
  expect(getHeadwordProgress("en", { WENT: 4 }).getEncounteredHeadwords("go")).toEqual([
    { headword: "GO", headwordStreakTotal: 4, wordForms: ["WENT"] },
  ]);
});
