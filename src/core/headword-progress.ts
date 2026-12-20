import { canonicalStreaks, wordFormKey } from "./word-form-key.js";
import { germanHeadwords, germanSpelling } from "../data/headword-relationships/de.js";
import { galicianHeadwords } from "../data/headword-relationships/gl.js";
import { greekHeadwords } from "../data/headword-relationships/el.js";
import { englishHeadwords } from "../data/headword-relationships/en.js";
import { spanishHeadwords } from "../data/headword-relationships/es.js";
import type { WordStreaksForLang } from "./user-word-streaks.js";

export const MAX_BORROWED_HINT_POINTS = 1;

export type HeadwordRelationships = {
  sharedStreaks: Readonly<Record<string, readonly string[]>>;
  separateStreaks: Readonly<Record<string, readonly string[]>>;
};

type Relationship = { headword: string; sharesStreak: boolean };

function indexRelationships(data: HeadwordRelationships) {
  const index = new Map<string, Relationship>();
  const heads = new Set<string>();
  for (const group of ["sharedStreaks", "separateStreaks"] as const) {
    for (const [headword, wordForms] of Object.entries(data[group])) {
      heads.add(headword);
      for (const wordForm of wordForms) {
        if (!wordForm || wordForm !== wordFormKey(wordForm) || index.has(wordForm)) {
          throw new Error(`Invalid or duplicate word form: ${wordForm}`);
        }
        index.set(wordForm, { headword, sharesStreak: group === "sharedStreaks" });
      }
    }
  }
  for (const headword of heads) {
    if (!headword || headword !== wordFormKey(headword) || index.has(headword)) {
      throw new Error(`Invalid or chained headword: ${headword}`);
    }
  }
  return index;
}

const relationships = new Map([
  ["de", indexRelationships(germanHeadwords)],
  ["el", indexRelationships(greekHeadwords)],
  ["gl", indexRelationships(galicianHeadwords)],
  ["es", indexRelationships(spanishHeadwords)],
  ["en", indexRelationships(englishHeadwords)],
]);

/** Reviewed spelling for display only. Keep using wordFormKey for scores and exports. */
export function getReviewedWordFormSpelling(lang: string, wordForm: string): string | undefined {
  return lang === "de" ? germanSpelling(wordFormKey(wordForm)) : undefined;
}

export type WordFormHintMode = "comprehension" | "form";

export function supportsHeadwordProgress(lang: string) {
  return relationships.has(lang);
}

export type EncounteredHeadword = {
  headword: string;
  headwordStreakTotal: number;
  wordForms: readonly string[];
};

function buildHeadwordProgress(lang: string, wordStreaks: Readonly<WordStreaksForLang>) {
  const index = relationships.get(lang);
  const formStreaks = new Map<string, number>();
  const headwordTotals = new Map<string, number>();
  const sharedTotals = new Map<string, number>();

  function getHeadword(wordForm: string) {
    const key = wordFormKey(wordForm);
    return index?.get(key)?.headword ?? key;
  }

  for (const [key, streak] of Object.entries(canonicalStreaks(wordStreaks))) {
    const link = index?.get(key);
    const headword = link?.headword ?? key;
    // Include the headword itself in the shared group, even if it has
    // additional count-only forms. A stored zero still counts as seen.
    const group = link?.sharesStreak ? headword : key;
    formStreaks.set(key, streak);
    headwordTotals.set(headword, (headwordTotals.get(headword) ?? 0) + streak);
    sharedTotals.set(group, (sharedTotals.get(group) ?? 0) + streak);
  }

  function getWordFormProgress(wordForm: string) {
    const key = wordFormKey(wordForm);
    const link = index?.get(key);
    const headword = link?.headword ?? key;
    const wordFormStreak = formStreaks.get(key) ?? 0;
    const sharedStreakTotal = sharedTotals.get(link?.sharesStreak ? headword : key) ?? 0;
    return {
      headword, wordForm: key, wordFormStreak,
      headwordStreakTotal: headwordTotals.get(headword) ?? 0,
      sharedStreakTotal,
      effectiveHintStreak: Math.min(sharedStreakTotal, wordFormStreak + MAX_BORROWED_HINT_POINTS),
    };
  }

  function hasSeenHeadword(wordForm: string) {
    return headwordTotals.has(getHeadword(wordForm));
  }

  // Display the first spelling actually encountered, including when a
  // variant came before its headword. Never invent a stored base form.
  function getNewHeadwordForms(wordForms: readonly string[]) {
    const firstForms = new Map<string, string>();
    for (const wordForm of wordForms) {
      const headword = getHeadword(wordForm);
      if (!headwordTotals.has(headword) && !firstForms.has(headword)) {
        firstForms.set(headword, wordForm);
      }
    }
    return [...firstForms.values()];
  }

  function getHeadwordListProgress(wordForms: readonly string[]) {
    const headwords = new Set(wordForms.map(getHeadword));
    let seen = 0;
    for (const headword of headwords) if (headwordTotals.has(headword)) seen++;
    return { total: headwords.size, seen };
  }

  // Only allocate the vocabulary view when a learner opens it.
  let groups: EncounteredHeadword[] | undefined;
  function getEncounteredHeadwords(search = ""): readonly EncounteredHeadword[] {
    if (!groups) {
      const grouped = new Map<string, string[]>();
      for (const form of formStreaks.keys()) {
        const headword = getHeadword(form);
        const forms = grouped.get(headword) ?? [];
        forms.push(form);
        grouped.set(headword, forms);
      }
      const compare = new Intl.Collator(relationships.has(lang) ? lang : "en").compare;
      groups = [...grouped].sort(([a], [b]) => compare(a, b)).map(([headword, forms]) => ({
        headword, headwordStreakTotal: headwordTotals.get(headword) ?? 0,
        wordForms: forms.sort(compare),
      }));
    }
    const query = wordFormKey(search);
    return query ? groups.filter(group => group.headword.includes(query) ||
      group.wordForms.some(form => form.includes(query))) : groups;
  }

  return {
    getEncounteredHeadwords,
    headwordCount: headwordTotals.size,
    wordFormCount: formStreaks.size,
    getHeadword, hasSeenHeadword, getWordFormProgress,
    getNewHeadwordForms, getHeadwordListProgress,
  };
}

export type HeadwordProgress = ReturnType<typeof buildHeadwordProgress>;
const snapshots = new WeakMap<Readonly<WordStreaksForLang>, Map<string, HeadwordProgress>>();

/** Pass an immutable language snapshot. Every store edit or sync replaces the map. */
export function getHeadwordProgress(lang: string, wordStreaks: Readonly<WordStreaksForLang>): HeadwordProgress {
  let cached = snapshots.get(wordStreaks);
  if (!cached) {
    cached = new Map();
    snapshots.set(wordStreaks, cached);
  }
  let progress = cached.get(lang);
  if (!progress) {
    progress = buildHeadwordProgress(lang, wordStreaks);
    cached.set(lang, progress);
  }
  return progress;
}

/** For automatic hints only. Scoring, mastery and edit controls use the raw map. */
export function getEffectiveHintStreak(
  lang: string, wordStreaks: Readonly<WordStreaksForLang> | undefined, wordForm: string,
  mode: WordFormHintMode = "comprehension",
) {
  if (!wordStreaks) return 0;
  if (mode === "form" || !relationships.has(lang)) return canonicalStreaks(wordStreaks)[wordFormKey(wordForm)] ?? 0;
  return getHeadwordProgress(lang, wordStreaks).getWordFormProgress(wordForm).effectiveHintStreak;
}
