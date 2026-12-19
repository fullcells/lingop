import type { WordStreaksForLang } from "./user-word-streaks.js";

/** One storage and lookup key. Keep accents, compatibility characters and
 * internal spacing. NFC before and after casing also covers combining marks. */
export function wordFormKey(form: string): string {
  return form.trim().normalize("NFC").toUpperCase().normalize("NFC");
}

// Language snapshots are immutable. Repeated encounters of already known
// forms should not require a scan or a clone of the entire vocabulary.
const normalized = new WeakSet<WordStreaksForLang>();

export function canonicalStreaks(words: WordStreaksForLang): WordStreaksForLang {
  if (normalized.has(words)) return words;
  let result = words;
  for (const [form, score] of Object.entries(words)) {
    const key = wordFormKey(form);
    if (form === key) continue;
    if (result === words) result = { ...words };
    delete result[form];
    // Duplicate historical spellings can be copies of the same progress.
    // Summing them could grant mastery without any additional recall.
    if (key) result[key] = Math.max(result[key] ?? score, score);
  }
  normalized.add(result);
  return result;
}
