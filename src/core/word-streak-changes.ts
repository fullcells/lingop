import type { WordStreaksForLang } from "./user-word-streaks.js";
import { nextStreak, type WordFormAttempt } from "./word-form-attempts.js";
import { canonicalStreaks, wordFormKey } from "./word-form-key.js";

// Only unsynced work has steps. Snapshots, explicit edits and legacy pending
// values are absolute. A list of operations preserves order at floors and caps.
export type Step = number | WordFormAttempt["result"];
export type Change = { value: number | null; revision: number; steps?: Step[]; onlyIfMissing?: boolean };
export type Batch = { pending: Record<string, Change>; clear: number };
export type Sending = Batch & { base: string | null; version?: string };

function evaluate(before: number | undefined, change: Change) {
  if (change.steps) return change.steps.reduce<number | undefined>(nextStreak, before);
  if (change.onlyIfMissing && before !== undefined) return before;
  return change.value ?? undefined;
}

export function apply(words: WordStreaksForLang, batch: Batch) {
  const result = batch.clear ? {} : { ...canonicalStreaks(words) };
  for (const [word, change] of Object.entries(batch.pending)) {
    const value = evaluate(result[word], change);
    if (value === undefined) delete result[word];
    else result[word] = value;
  }
  return result;
}

export function append(previous: Change | undefined, next: Change): Change {
  if (!previous || !next.steps) return next;
  if (previous.steps) return { ...next, steps: previous.steps.concat(next.steps) };
  if (previous.onlyIfMissing) return { ...next, steps: ["exposure", ...next.steps] };
  // An explicit mark or deletion supersedes earlier history.
  return { value: next.value, revision: next.revision };
}

export function combine(earlier: Batch, later: Batch): Batch {
  if (later.clear) return { clear: later.clear, pending: later.pending };
  const pending = { ...earlier.pending };
  for (const [word, change] of Object.entries(later.pending)) pending[word] = append(pending[word], change);
  return { pending, clear: earlier.clear };
}

export function restoreBatch(batch: Batch) {
  if (!Number.isFinite(batch.clear) || !batch.pending || typeof batch.pending !== "object" || Array.isArray(batch.pending)) {
    throw new Error("Invalid saved word streaks.");
  }
  const pending: Record<string, Change> = {};
  for (const [form, change] of Object.entries(batch.pending)) {
    if (!change || !Number.isFinite(change.revision) || (change.value !== null && !Number.isFinite(change.value)) ||
      (change.steps !== undefined && (!Array.isArray(change.steps) || !change.steps.length ||
        !change.steps.every(step => Number.isFinite(step) || step === "correct" || step === "incorrect" || step === "assisted" || step === "exposure")))) {
      throw new Error("Invalid saved word streaks.");
    }
    const key = wordFormKey(form);
    // A newer explicit deletion or penalty must win over a larger stale score.
    if (key && (!pending[key] || pending[key].revision <= change.revision)) pending[key] = change;
  }
  batch.pending = pending;
}

/** Recover after a lost response or failed local acknowledgement. The Supabase
 * adapter supplies a write timestamp. Custom adapters may only expose scores. */
export function acknowledged(sent: Sending, version: string | undefined, words: WordStreaksForLang) {
  if (!version || version === sent.base) return false;
  if (sent.version) {
    // Postgres returns UTC offsets and can omit trailing fractional zeros.
    const micros = (stamp: string) => (stamp.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0");
    return Date.parse(version) === Date.parse(sent.version) && micros(version) === micros(sent.version);
  }
  return Object.entries(sent.pending).every(([key, change]) => (words[key] ?? null) === change.value);
}
