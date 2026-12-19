import type { WordStreaksForLang } from "./user-word-streaks.js";

export type WordFormAttempt = {
  wordForm: string;
  result: "correct" | "incorrect" | "assisted" | "exposure";
};

const priority = { exposure: 0, assisted: 1, correct: 2, incorrect: 3 };

/**
 * Submit the first answer to one exercise once, excluding distractors.
 * Repeated slots grade the same spelling once. A miss takes precedence.
 * An encounter starts at one, even on a miss. Existing zeros stay at zero
 * until a successful recall. Never transfer a delta to a sibling spelling.
 */
export function applyWordFormAttempts(current: WordStreaksForLang, attempts: readonly WordFormAttempt[]) {
  const results = new Map<string, WordFormAttempt["result"]>();
  for (const { wordForm, result } of attempts) {
    const key = wordForm.trim().toUpperCase();
    if (!key) continue;
    const previous = results.get(key);
    if (!previous || priority[result] > priority[previous]) results.set(key, result);
  }

  let words = current;
  const newWordForms: string[] = [];
  for (const [key, result] of results) {
    const before = current[key];
    let after = before ?? 1;
    if (before === undefined) {
      newWordForms.push(key);
    } else if (result === "correct") {
      after = Math.min(100, before + 1);
    } else if (result === "incorrect" && before > 0) {
      after = Math.max(1, before - 5);
    }
    if (after === before) continue;
    if (words === current) words = { ...current };
    words[key] = after;
  }
  return { words, newWordForms };
}
