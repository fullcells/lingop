import { canonicalStreaks, wordFormKey } from "./word-form-key.js";
import { acknowledged, append, apply, combine, restoreBatch, type Batch, type Sending, type Step } from "./word-streak-changes.js";
import { firstAttemptResults, gradeWordForms, type WordFormAttempt } from "./word-form-attempts.js";
import { areWordStreaksDifferent, setWordStreaksByDelta, setWordStreaksToMin1, setWordStreaksToValue, deleteWordStreaks, type WordStreaksForLang, type UserWordStreaksByLang } from "./user-word-streaks.js";
import type { WordStreaksRemote } from "./user-word-streaks-remote.js";

/** Compatible with AsyncStorage; implementations must atomically replace each key. */
export type WordStreaksStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};
export type WordStreaksLifecycle = {
  subscribe(listener: (state: "active" | "background") => void): () => void;
};
type LanguageState = Batch & { words: WordStreaksForLang; sending?: Sending; guestImported?: boolean; guestTransfer?: { language: string | null; legacy: string | null } };
type RecordData = { version: 1; revision: number; languages: Record<string, LanguageState> };
export type WordStreaksSnapshot = { userWordStreaks: UserWordStreaksByLang; error: Error | null };
const empty = (): RecordData => ({ version: 1, revision: 0, languages: {} });
const emptyLang = (): LanguageState => ({ words: {}, pending: {}, clear: 0 });
const hasPending = (entry: LanguageState) => !!entry.sending || !!entry.clear || !!Object.keys(entry.pending).length;
const normalizeLang = (lang: string) => {
  const result = lang.trim().toLowerCase();
  if (!result) throw new Error("A language is required.");
  return result;
};
function parseRecord(raw: string | null): RecordData {
  if (!raw) return empty();
  const data = JSON.parse(raw) as RecordData;
  if (!data || data.version !== 1 || !Number.isFinite(data.revision) || !data.languages || typeof data.languages !== "object") throw new Error("Invalid saved word streaks.");
  for (const entry of Object.values(data.languages)) {
    if (!entry || !entry.words || typeof entry.words !== "object" || Array.isArray(entry.words) || Object.values(entry.words).some(value => !Number.isFinite(value))) throw new Error("Invalid saved word streaks.");
    restoreBatch(entry);
    if (entry.sending) restoreBatch(entry.sending);
    entry.words = canonicalStreaks(entry.words);
    // Pre-normalization queues can contain both spellings. Keep the
    // latest pending absolute edit over the historical maximum.
    for (const [key, change] of Object.entries(entry.pending)) {
      if (change.steps || change.onlyIfMissing) continue;
      if (change.value === null) delete entry.words[key];
      else entry.words[key] = change.value;
    }
  }
  return data;
}

/** One store per account/provider. Persistence completes before a mutation resolves. */
export function createWordStreaksStore({ storage, namespace = "default", userID = null, remote, syncDelayMs = 30_000, onError }: {
  storage: WordStreaksStorage;
  namespace?: string;
  userID?: string | null;
  remote?: WordStreaksRemote;
  syncDelayMs?: number;
  onError?: (error: Error) => void;
}) {
  const prefix = `LINGOP_WORD_STREAKS_V1:${encodeURIComponent(namespace)}:`;
  const key = prefix + (userID ? `user:${encodeURIComponent(userID)}` : "anonymous");
  const guestKey = prefix + "anonymous";
  let data = empty();
  let initialized = false;
  let active = false;
  let serial: Promise<unknown> = Promise.resolve();
  let snapshot: WordStreaksSnapshot = { userWordStreaks: {}, error: null };
  const listeners = new Set<() => void>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const syncing = new Map<string, Promise<void>>();
  const publish = (error: Error | null = null) => {
    snapshot = { userWordStreaks: Object.fromEntries(Object.entries(data.languages).map(([lang, entry]) => [lang, entry.words])), error };
    for (const listener of listeners) listener();
  };
  const report = (error: unknown) => {
    const value = error instanceof Error ? error : new Error(String(error));
    publish(value);
    onError?.(value);
  };
  const queue = <T,>(work: () => Promise<T>): Promise<T> => {
    const next = serial.then(work);
    serial = next.catch(() => {});
    return next;
  };
  const persist = async (next: RecordData, notify = true) => {
    await storage.setItem(key, JSON.stringify(next));
    data = next;
    if (notify) publish();
  };
  async function init() {
    if (initialized) return;
    data = parseRecord(await storage.getItem(key));
    initialized = true;
    publish();
    for (const [lang, entry] of Object.entries(data.languages)) if (hasPending(entry)) schedule(lang);
  }
  async function loadLocal(lang: string) {
    await init();
    if (data.languages[lang]) return;
    let entry = emptyLang();
    if (!userID) {
      const legacy = await storage.getItem(`USER_VOCAB_STREAKS_${lang}`);
      if (legacy) {
        const words = JSON.parse(legacy) as WordStreaksForLang;
        if (!words || typeof words !== "object" || Array.isArray(words) || Object.values(words).some(v => typeof v !== "number" || !Number.isFinite(v))) throw new Error("Invalid legacy word streaks.");
        entry.words = canonicalStreaks(words);
      }
    }
    await persist({ ...data, languages: { ...data.languages, [lang]: entry } });
  }
  function schedule(lang: string) {
    if (!active || !remote || timers.has(lang)) return;
    timers.set(lang, setTimeout(() => {
      timers.delete(lang);
      void sync(lang).catch(() => {});
    }, Math.max(100, syncDelayMs)));
  }
  async function finishGuestTransfer(lang: string) {
    const entry = data.languages[lang]!;
    if (!entry.guestTransfer) return;
    const guest = parseRecord(await storage.getItem(guestKey));
    // A new anonymous session may have changed its data since the transfer.
    if (entry.guestTransfer.language && JSON.stringify(guest.languages[lang]) === entry.guestTransfer.language) {
      const languages = { ...guest.languages };
      delete languages[lang];
      await storage.setItem(guestKey, JSON.stringify({ ...guest, languages }));
    }
    const legacyKey = `USER_VOCAB_STREAKS_${lang}`;
    if (entry.guestTransfer.legacy && await storage.getItem(legacyKey) === entry.guestTransfer.legacy) {
      await storage.removeItem(legacyKey);
    }
    const { guestTransfer: _completed, ...next } = entry;
    await persist({ ...data, languages: { ...data.languages, [lang]: next } });
  }
  async function syncWork(lang: string) {
    if (!remote) return;
    await queue(() => loadLocal(lang));
    for (let attempt = 0; attempt < 4; attempt++) {
      if (!active) return;
      const previous = await remote.read(lang); // Read errors must never look like an empty account.
      await queue(async () => {
        const entry = data.languages[lang]!;
        if (entry.guestImported) { await finishGuestTransfer(lang); return; }
        const guest = parseRecord(await storage.getItem(guestKey));
        const legacy = await storage.getItem(`USER_VOCAB_STREAKS_${lang}`);
        const words = entry.clear || Object.keys(previous?.word_streaks ?? {}).length ? {} : guest.languages[lang]?.words ?? (legacy ? JSON.parse(legacy) as WordStreaksForLang : {});
        if (!words || typeof words !== "object" || Array.isArray(words) || Object.values(words).some(v => typeof v !== "number" || !Number.isFinite(v))) throw new Error("Invalid guest word streaks.");
        const revision = data.revision + 1;
        const adopted = canonicalStreaks(words);
        // Local pending steps already contributed to entry.words. Replay them
        // only over the imported baseline, never over that local projection.
        const projected = apply(adopted, entry);
        const pending = { ...entry.pending };
        for (const key of Object.keys(adopted)) pending[key] = { value: projected[key] ?? null, revision };
        const next: LanguageState = {
          ...entry, words: { ...entry.words, ...projected }, pending, guestImported: true,
          ...(Object.keys(words).length ? { guestTransfer: {
            language: guest.languages[lang] ? JSON.stringify(guest.languages[lang]) : null,
            legacy,
          } } : {}),
        };
        await persist({ ...data, revision, languages: { ...data.languages, [lang]: next } });
        // The durable marker makes cleanup safe to resume after a failed write.
        await finishGuestTransfer(lang);
      });
      if (!active) return;
      const server = canonicalStreaks(previous?.word_streaks ?? {});
      const write = await queue(async () => {
        const current = data.languages[lang]!;
        const { sending, ...entry } = current;
        const batch = sending && !acknowledged(sending, previous?.updated_at, server)
          ? combine(sending, entry) : { pending: entry.pending, clear: entry.clear };
        if (!batch.clear && !Object.keys(batch.pending).length) {
          if (sending || areWordStreaksDifferent(current.words, server)) {
            await persist({ ...data, languages: { ...data.languages, [lang]: { ...entry, words: server } } });
          } else if (snapshot.error) publish();
          return;
        }
        const words = apply(server, batch);
        const version = remote.nextVersion?.(previous);
        const submitted: Sending = {
          base: previous?.updated_at ?? null, ...(version ? { version } : {}), clear: batch.clear,
          pending: Object.fromEntries(Object.entries(batch.pending).map(([word, change]) =>
            [word, { ...change, value: words[word] ?? null }])),
        };
        // Persist the request boundary before sending it. New answers get
        // their own queue even while a previous request is still in flight.
        const next = { ...entry, sending: submitted, pending: {}, clear: 0 };
        await persist({ ...data, languages: { ...data.languages, [lang]: next } }, false);
        return { words, version };
      });
      if (!write || !active) return;
      const committed = await remote.compareAndSet(lang, previous, write.words, write.version);
      await queue(async () => {
        const { sending, ...current } = data.languages[lang]!;
        if (!committed) {
          // A confirmed conflict is never an acknowledgement, even when
          // another device just wrote exactly the score we had calculated.
          const next = { ...current, ...combine(sending!, current) };
          await persist({ ...data, languages: { ...data.languages, [lang]: next } }, false);
          return;
        }
        if (!active) return;
        const next = { ...current, words: apply(committed.word_streaks, current) };
        await persist({ ...data, languages: { ...data.languages, [lang]: next } });
        if (hasPending(next)) schedule(lang);
      });
      if (!committed) continue;
      return;
    }
    throw new Error("Word streaks changed on another device. Sync will retry.");
  }
  function sync(rawLang: string): Promise<void> {
    const lang = normalizeLang(rawLang);
    const existing = syncing.get(lang);
    if (existing) return existing;
    const timer = timers.get(lang);
    if (timer) clearTimeout(timer);
    timers.delete(lang);
    const work = syncWork(lang).catch(error => { report(error); schedule(lang); throw error; }).finally(() => syncing.delete(lang));
    syncing.set(lang, work);
    return work;
  }
  async function mutate<T>(rawLang: string, change: (words: WordStreaksForLang) => {
    words: WordStreaksForLang; result: T; steps?: Map<string, Step[]>;
  }, clear = false, touched: string[] = []): Promise<T> {
    const lang = normalizeLang(rawLang);
    try {
      return await queue(async () => {
        if (!active) throw new Error("Word-streak account is not active.");
        await loadLocal(lang);
        if (!active) throw new Error("Word-streak account is not active.");
        const entry = data.languages[lang]!;
        const changed = change(entry.words);
        // A repeated exposure returns the original map. Preserve pending edits
        // and the snapshot identity without serializing the entire vocabulary.
        if (!clear && !touched.length && changed.words === entry.words) return changed.result;
        if (Object.values(changed.words).some(value => !Number.isFinite(value))) throw new Error("Word streaks must be finite numbers.");
        const revision = data.revision + 1;
        const pending = { ...(clear ? {} : entry.pending) };
        if (remote && !clear) {
          const explicit = new Set(touched.map(wordFormKey));
          for (const word of new Set([...Object.keys(entry.words), ...Object.keys(changed.words), ...explicit])) {
            if (entry.words[word] === changed.words[word] && !explicit.has(word)) continue;
            const steps = changed.steps?.get(word);
            pending[word] = append(pending[word], { value: changed.words[word] ?? null, revision, ...(steps ? { steps } : {}) });
          }
        }
        const next = { ...entry, words: changed.words, pending: remote ? pending : {}, clear: remote ? (clear ? revision : entry.clear) : 0 };
        await persist({ ...data, revision, languages: { ...data.languages, [lang]: next } });
        if (hasPending(next)) schedule(lang);
        return changed.result;
      });
    } catch (error) { report(error); throw error; }
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start() { active = true; void queue(async () => { await init(); for (const [lang, entry] of Object.entries(data.languages)) if (hasPending(entry)) schedule(lang); }).catch(report); },
    stop() { active = false; for (const timer of timers.values()) clearTimeout(timer); timers.clear(); },
    async ensureUserWordStreaksForLang(rawLang: string) {
      const lang = normalizeLang(rawLang);
      try { await queue(() => loadLocal(lang)); } catch (error) { report(error); throw error; }
      if (remote) await sync(lang).catch(() => {});
    },
    async syncAll(state: "active" | "background" = "active") {
      if (!remote) return;
      await queue(init);
      const languages = Object.keys(data.languages).filter(lang =>
        state === "active" || hasPending(data.languages[lang]!));
      await Promise.all(languages.map(sync));
    },
    syncUserWordStreaks: sync,
    recordWordFormAttempts: (lang: string, attempts: readonly WordFormAttempt[]) => mutate(lang, current => {
      const results = firstAttemptResults(attempts);
      const { words, newWordForms } = gradeWordForms(current, results);
      const steps = new Map<string, Step[]>();
      for (const [key, result] of results) steps.set(key, [result]);
      return { words, result: newWordForms, steps };
    }),
    setUserWordStreaksToValue: (lang: string, words: string[], value: number) => mutate(lang, current => ({ words: setWordStreaksToValue(current, words, value), result: undefined }), false, words),
    setUserWordStreaksByDelta: (lang: string, deltas: { word: string; streakDelta: number }[]) => mutate(lang, current => {
      const steps = new Map<string, Step[]>();
      for (const { word, streakDelta } of deltas) {
        const key = wordFormKey(word);
        if (!steps.has(key)) steps.set(key, []);
        steps.get(key)!.push(streakDelta);
      }
      return { words: setWordStreaksByDelta(current, deltas), steps, result: undefined };
    }, false, deltas.map(item => item.word)),
    setUserWordStreaksToMin1: (lang: string, words: string[]) => mutate(lang, current => {
      const result = setWordStreaksToMin1(current, words);
      return { words: result.wordStreaks, result: result.newWords, steps: new Map<string, Step[]>(result.newWords.map(key => [key, ["exposure"]])) };
    }),
    deleteUserWordStreaks: (lang: string, words: string[]) => mutate(lang, current => ({ words: deleteWordStreaks(current, words), result: undefined }), false, words),
    deleteAllUserWordStreaksForLang: (lang: string) => mutate(lang, () => ({ words: {}, result: undefined }), true),
  };
}
