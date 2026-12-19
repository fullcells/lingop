import type { WordStreaksForLang } from "./user-word-streaks.js";
import { canonicalStreaks, wordFormKey } from "./word-form-key.js";

export type WordFormAttempt = {
  wordForm: string;
  result: "correct" | "incorrect" | "assisted" | "exposure";
};

const priority = { exposure: 0, assisted: 1, correct: 2, incorrect: 3 };

export function firstAttemptResults(attempts: readonly WordFormAttempt[]) {
  const results = new Map<string, WordFormAttempt["result"]>();
  for (const { wordForm, result } of attempts) {
    const key = wordFormKey(wordForm);
    if (!key) continue;
    const previous = results.get(key);
    if (!previous || priority[result] > priority[previous]) results.set(key, result);
  }
  return results;
}

/** A first encounter starts at one, even on a miss. A known zero is
 * preserved until recall. A numeric delta uses the legacy 0–100 scale. */
export function nextStreak(before: number | undefined, result: WordFormAttempt["result"] | number) {
  if (typeof result === "number") return Math.max(0, Math.min(100, (before ?? 0) + result));
  if (before === undefined) return 1;
  if (result === "correct") return Math.min(100, before + 1);
  if (result === "incorrect" && before > 0) return Math.max(1, before - 5);
  return before;
}

export function gradeWordForms(current: WordStreaksForLang, results: ReadonlyMap<string, WordFormAttempt["result"]>) {
  const initial = canonicalStreaks(current);
  let words = initial;
  const newWordForms: string[] = [];
  for (const [key, result] of results) {
    const before = initial[key];
    const after = nextStreak(before, result);
    if (before === undefined) newWordForms.push(key);
    if (after === before) continue;
    if (words === initial) words = { ...initial };
    words[key] = after;
  }
  return { words, newWordForms };
}

/** Submit one first answer. Repeated slots grade the same spelling once,
 * with a miss taking precedence. Never transfer points to siblings. */
export function applyWordFormAttempts(current: WordStreaksForLang, attempts: readonly WordFormAttempt[]) {
  return gradeWordForms(current, firstAttemptResults(attempts));
}
