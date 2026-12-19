// Evaluation only. This module is outside src and has no production callers.
import {
  setWordStreaksByDelta,
  setWordStreaksToValue,
  type WordStreaksForLang,
} from "../../src/core/user-word-streaks.js";
import { WORD_STREAKS_MASTERY_THRESHOLD } from "../../src/core/word-lists.js";

const key = (text: string) => text.toUpperCase(); // Match existing persisted keys.
const AUTO_HINT_BELOW = 3; // src/ui/next/annotated-text.tsx
export type Analysis = { head: string; features: string };
export type Approval = readonly [surface: string, head: string, evidence: readonly Analysis[]];
export type Link = { head: string; share: boolean };
export type Rules = { lang: string; links: ReadonlyMap<string, Link> };

// Offline. The input must include competing analyses, including the spelling itself.
// A review can settle a disputed head for the whole spelling, never per occurrence.
export function candidate(
  lang: string,
  surface: string,
  analyses: readonly Analysis[],
  reviewedHead?: string,
): Link | undefined {
  const form = key(surface);
  const heads = new Set(analyses.map(a => key(a.head)));
  const head = reviewedHead === undefined
    ? (heads.size === 1 ? [...heads][0] : undefined)
    : key(reviewedHead);
  if (!head || head === form || !heads.has(head)) return;
  const supported = analyses.filter(a => key(a.head) === head);
  const share = supported.every(({ features }) => {
    const [pos, ...tags] = features.split(";");
    if (pos === "N" && tags.includes("PL")) {
      return (lang === "es" || lang === "en") &&
        (form === head + "S" || form === head + "ES");
    }
    if (lang !== "es" || pos !== "ADJ" || !head.endsWith("O")) return false;
    const ending = tags.includes("FEM")
      ? (tags.includes("PL") ? "AS" : tags.includes("SG") ? "A" : "")
      : tags.includes("MASC") && tags.includes("PL") ? "OS" : "";
    return ending !== "" && form === head.slice(0, -1) + ending;
  });
  return { head, share };
}

// Pass reviewed, course-compatible links only. Reject a bad release wholesale
// so no rule can depend on insertion order, a chain, or a learner's vocabulary.
export function compileRules(lang: string, approved: readonly Approval[]): Rules {
  const links = new Map<string, Link>();
  for (const [surface, reviewedHead, evidence] of approved) {
    const form = key(surface);
    const link = candidate(lang, form, evidence, reviewedHead);
    if (!form || !link || links.has(form)) throw Error("Unsupported or duplicate link");
    links.set(form, link);
  }
  for (const { head } of links.values()) {
    if (links.has(head)) throw Error("A head cannot also be an alias");
  }
  return { lang, links };
}

// Read-only view of one immutable language snapshot. Rebuild on edits or sync.
export function progress(lang: string, raw: WordStreaksForLang, rules?: Rules) {
  const links = rules?.lang === lang ? rules.links : undefined;
  const heads = new Set<string>();
  const sums = new Map<string, number>();
  function resolve(form: string) {
    const link = links?.get(form);
    const head = link?.head ?? form;
    return { head, pool: link?.share ? head : form };
  }
  for (const [form, points] of Object.entries(raw)) {
    const { head, pool } = resolve(form);
    heads.add(head);
    sums.set(pool, (sums.get(pool) ?? 0) + points);
  }
  function read(text: string, task: "meaning" | "form" = "meaning") {
    const form = key(text);
    const { head, pool } = resolve(form);
    const exact = Object.hasOwn(raw, form) ? raw[form] : undefined;
    const sum = sums.get(pool) ?? 0;
    const hintScore = exact === 0 || task === "form" ? exact ?? 0 : sum;
    return {
      head, pool, exact, sum, hintScore,
      showHint: hintScore < AUTO_HINT_BELOW,
      mastered: (exact ?? 0) >= WORD_STREAKS_MASTERY_THRESHOLD,
      newHead: !heads.has(head),
    };
  }
  function listProgress(words: readonly string[]) {
    const total = new Set(words.map(text => resolve(key(text)).head));
    const seen = [...total].filter(head => heads.has(head)).length;
    return { seen, total: total.size };
  }
  return { count: heads.size, read, listProgress };
}

// Opt-in scoring proposal. Create once per question instance, keep through
// retries, and dispatch against the latest raw map. A null target means that
// the question cannot isolate a word. Distractors are never passed as targets.
export function startQuestion(target: string | null) {
  let attempted = false;
  return (raw: WordStreaksForLang, result: "miss" | "correct" | "assisted") => {
    if (attempted || !target) return raw;
    attempted = true;
    if (result === "assisted") return raw;
    if (result === "miss") {
      return raw[key(target)] === 0 ? raw : setWordStreaksToValue(raw, [target], 0);
    }
    return setWordStreaksByDelta(raw, [{ word: target, streakDelta: 1 }]);
  };
}

// Only for separate, ungraded exposure events. A zero needs direct recall.
// One distinct form can still contribute once each, even within one family.
export function expose(raw: WordStreaksForLang, words: readonly string[]) {
  const forms = [...new Set(words.map(key))].filter(form => raw[form] !== 0);
  return forms.length
    ? setWordStreaksByDelta(raw, forms.map(word => ({ word, streakDelta: 1 })))
    : raw;
}
