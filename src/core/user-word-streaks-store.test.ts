import { afterEach, expect, it, vi } from "vitest";
import { createWordStreaksStore, type WordStreaksStorage } from "./user-word-streaks-store.js";
import type { WordStreaksRemote } from "./user-word-streaks-remote.js";
import type { SBUserWordStreaks } from "./user-word-streaks.js";
function memory() {
  const values = new Map<string, string>();
  const storage: WordStreaksStorage = {
    getItem: vi.fn(async key => values.get(key) ?? null),
    setItem: vi.fn(async (key, value) => { values.set(key, value); }),
    removeItem: vi.fn(async key => { values.delete(key); }),
  };
  return { storage, values };
}
function server() {
  const rows = new Map<string, SBUserWordStreaks>();
  let sequence = 0;
  const remote: WordStreaksRemote = {
    read: vi.fn(async lang => rows.get(lang) ?? null),
    compareAndSet: vi.fn(async (lang, previous, words) => {
      if (rows.get(lang)?.updated_at !== previous?.updated_at) return null;
      const row = { user_id: "a", lang, word_streaks: { ...words }, updated_at: String(++sequence) };
      rows.set(lang, row);
      return row;
    }),
  };
  return { remote, rows };
}
const stores: ReturnType<typeof createWordStreaksStore>[] = [];
function store(options: Parameters<typeof createWordStreaksStore>[0]) {
  const value = createWordStreaksStore({ ...options, syncDelayMs: 60_000 });
  stores.push(value); value.start(); return value;
}
afterEach(() => { stores.forEach(value => value.stop()); stores.length = 0; vi.restoreAllMocks(); });

it("restores anonymous legacy words and saves every changed language before resolving", async () => {
  const { storage, values } = memory();
  values.set("USER_VOCAB_STREAKS_ja", JSON.stringify({ CAT: 2 }));
  const first = store({ storage });
  await first.setUserWordStreaksByDelta("ja", [{ word: "cat", streakDelta: 1 }]);
  await first.setUserWordStreaksToValue("yue", ["貓"], 5);
  first.stop();
  const second = store({ storage });
  await second.ensureUserWordStreaksForLang("ja");
  expect(second.getSnapshot().userWordStreaks).toEqual({ ja: { CAT: 3 }, yue: { 貓: 5 } });
});

it("registers each new word once and skips storage and notifications for repeat exposures", async () => {
  const { storage } = memory();
  const value = store({ storage });
  await value.setUserWordStreaksToValue("ja", ["駅"], 10);
  await value.setUserWordStreaksToValue("ja", ["雨"], 0);
  const listener = vi.fn();
  value.subscribe(listener);
  vi.mocked(storage.setItem).mockClear();
  expect(await value.setUserWordStreaksToMin1("ja", ["駅", "雨", "猫", "猫", "cat", "CAT"])).toEqual(["猫", "CAT"]);
  const before = value.getSnapshot();
  expect(before.userWordStreaks.ja).toEqual({ 駅: 10, 雨: 0, 猫: 1, CAT: 1 });
  for (let i = 0; i < 100; i++) {
    expect(await value.setUserWordStreaksToMin1("ja", ["猫", "駅", "雨", "cat"])).toEqual([]);
  }
  expect(await value.setUserWordStreaksToMin1("ja", [])).toEqual([]);
  expect(value.getSnapshot()).toBe(before);
  expect(storage.setItem).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledTimes(1);
});

it("keeps a pending learnt change across repeated exposures and does not schedule a clean sync", async () => {
  vi.useFakeTimers();
  try {
    const { storage } = memory();
    const { remote, rows } = server();
    const value = store({ storage, remote, userID: "a" });
    await value.setUserWordStreaksToValue("yue", ["貓"], 10);
    await value.setUserWordStreaksToMin1("yue", ["貓"]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(rows.get("yue")?.word_streaks).toEqual({ 貓: 10 });
    vi.mocked(storage.setItem).mockClear();
    await value.setUserWordStreaksToMin1("yue", ["貓"]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(remote.read).toHaveBeenCalledTimes(1);
    expect(remote.compareAndSet).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});

it("flushes only pending languages on background and refreshes unchanged words without rewriting them", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  const value = store({ storage, remote, userID: "a" });
  await value.setUserWordStreaksToMin1("ja", ["猫"]);
  await value.syncAll();
  await value.setUserWordStreaksToMin1("yue", ["貓"]);
  vi.mocked(remote.read).mockClear();
  await value.syncAll("background");
  await value.syncAll("background");
  expect(remote.read).toHaveBeenCalledExactlyOnceWith("yue");
  expect(rows.get("yue")?.word_streaks).toEqual({ 貓: 1 });

  vi.mocked(storage.setItem).mockClear();
  const before = value.getSnapshot();
  await value.syncAll("active");
  expect(remote.read).toHaveBeenCalledTimes(3);
  expect(storage.setItem).not.toHaveBeenCalled();
  expect(value.getSnapshot()).toBe(before);
  rows.get("ja")!.word_streaks = { 猫: 10 };
  await value.syncAll("active");
  expect(value.getSnapshot().userWordStreaks.ja).toEqual({ 猫: 10 });
  expect(storage.setItem).toHaveBeenCalledOnce();
});

it("retains signed-in pending writes across offline failure and restart", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  vi.mocked(remote.read).mockRejectedValueOnce(new Error("offline"));
  const first = store({ storage, remote, userID: "a" });
  await first.setUserWordStreaksToValue("ja", ["cat"], 4);
  await expect(first.syncUserWordStreaks("ja")).rejects.toThrow("offline");
  expect(remote.compareAndSet).not.toHaveBeenCalled();
  first.stop();
  const second = store({ storage, remote, userID: "a" });
  await second.syncAll();
  expect(rows.get("ja")?.word_streaks).toEqual({ CAT: 4 });
  expect(second.getSnapshot().error).toBeNull();
});

it("merges changed words and retries a concurrent server update", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  rows.set("ja", { user_id: "a", lang: "ja", word_streaks: { DOG: 3 }, updated_at: "initial" });
  const save = remote.compareAndSet;
  vi.mocked(remote.compareAndSet).mockImplementationOnce(async (lang, previous, words) => {
    rows.set(lang, { ...rows.get(lang)!, word_streaks: { DOG: 3, BIRD: 7 }, updated_at: "other-device" });
    return null;
  });
  const value = store({ storage, remote, userID: "a" });
  await value.setUserWordStreaksToValue("ja", ["cat"], 4);
  await value.syncUserWordStreaks("ja");
  expect(rows.get("ja")?.word_streaks).toEqual({ CAT: 4, DOG: 3, BIRD: 7 });
  expect(save).toHaveBeenCalledTimes(2);
});

it("does not acknowledge a newer edit made while an older sync is in flight", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  let release!: () => void;
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const original = remote.compareAndSet;
  const implementation = vi.mocked(original).getMockImplementation()!;
  vi.mocked(original).mockImplementationOnce(async (...args) => { started(); await blocked; return implementation(...args); });
  const value = store({ storage, remote, userID: "a" });
  await value.setUserWordStreaksToValue("ja", ["cat"], 1);
  const syncing = value.syncUserWordStreaks("ja");
  await ready;
  await value.setUserWordStreaksToValue("ja", ["cat"], 2);
  release(); await syncing;
  expect(value.getSnapshot().userWordStreaks.ja).toEqual({ CAT: 2 });
  await value.syncUserWordStreaks("ja");
  expect(rows.get("ja")?.word_streaks).toEqual({ CAT: 2 });
});

it("keeps account caches isolated and rejects changes through an old account", async () => {
  const { storage } = memory();
  const first = store({ storage, userID: "a" });
  await first.setUserWordStreaksToValue("ja", ["private"], 1);
  first.stop();
  const second = store({ storage, userID: "b" });
  await second.ensureUserWordStreaksForLang("ja");
  expect(second.getSnapshot().userWordStreaks.ja).toEqual({});
  await expect(first.setUserWordStreaksToValue("ja", ["old"], 1)).rejects.toThrow("not active");
});

it("rejects failed storage writes without reporting progress as saved", async () => {
  const { storage } = memory();
  const value = store({ storage });
  await value.ensureUserWordStreaksForLang("ja");
  vi.mocked(storage.setItem).mockRejectedValueOnce(new Error("disk full"));
  await expect(value.setUserWordStreaksToValue("ja", ["cat"], 1)).rejects.toThrow("disk full");
  expect(value.getSnapshot().userWordStreaks.ja).toEqual({});
  expect(value.getSnapshot().error?.message).toBe("disk full");
  await value.setUserWordStreaksToValue("ja", ["cat"], 1);
  expect(value.getSnapshot().error).toBeNull();
});

it("persists deletes and reset-all without resurrecting remote words", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  rows.set("ja", { user_id: "a", lang: "ja", word_streaks: { CAT: 2, DOG: 4 }, updated_at: "initial" });
  const value = store({ storage, remote, userID: "a" });
  await value.deleteUserWordStreaks("ja", ["cat"]);
  await value.syncUserWordStreaks("ja");
  expect(rows.get("ja")?.word_streaks).toEqual({ DOG: 4 });
  await value.deleteAllUserWordStreaksForLang("ja");
  await value.syncUserWordStreaks("ja");
  expect(rows.get("ja")?.word_streaks).toEqual({});
});

it("transfers guest progress into a durable account queue before clearing the guest copy", async () => {
  const { storage, values } = memory();
  values.set("USER_VOCAB_STREAKS_ja", JSON.stringify({ CAT: 3 }));
  const { remote, rows } = server();
  vi.mocked(remote.compareAndSet).mockRejectedValueOnce(new Error("offline"));
  const value = store({ storage, remote, userID: "a" });
  await expect(value.syncUserWordStreaks("ja")).rejects.toThrow("offline");
  expect(value.getSnapshot().userWordStreaks.ja).toEqual({ CAT: 3 });
  expect(values.has("USER_VOCAB_STREAKS_ja")).toBe(false);
  value.stop();
  const restored = store({ storage, remote, userID: "a" });
  await restored.syncAll();
  expect(rows.get("ja")?.word_streaks).toEqual({ CAT: 3 });
});

it("does not replace unreadable saved data with an empty record", async () => {
  const { storage, values } = memory();
  values.set("LINGOP_WORD_STREAKS_V1:default:anonymous", "broken");
  const value = store({ storage });
  await expect(value.setUserWordStreaksToValue("ja", ["cat"], 1)).rejects.toThrow();
  expect(values.get("LINGOP_WORD_STREAKS_V1:default:anonymous")).toBe("broken");
});

it("does not reduce an existing server streak when marking an uncached word seen", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  rows.set("ja", { user_id: "a", lang: "ja", word_streaks: { CAT: 9 }, updated_at: "initial" });
  const value = store({ storage, remote, userID: "a" });
  await value.setUserWordStreaksToMin1("ja", ["cat"]);
  await value.syncUserWordStreaks("ja");
  expect(rows.get("ja")?.word_streaks).toEqual({ CAT: 9 });
});

it("retries an uncertain successful write without applying a local delta twice", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  const implementation = vi.mocked(remote.compareAndSet).getMockImplementation()!;
  vi.mocked(remote.compareAndSet).mockImplementationOnce(async (...args) => {
    await implementation(...args);
    throw new Error("response lost");
  });
  const value = store({ storage, remote, userID: "a" });
  await value.setUserWordStreaksByDelta("ja", [{ word: "cat", streakDelta: 2 }]);
  await expect(value.syncUserWordStreaks("ja")).rejects.toThrow("response lost");
  value.stop();
  const restored = store({ storage, remote, userID: "a" });
  await restored.syncAll();
  expect(rows.get("ja")?.word_streaks).toEqual({ CAT: 2 });
});

it("automatically retries pending work after a failed sync", async () => {
  vi.useFakeTimers();
  try {
    const { storage } = memory();
    const { remote, rows } = server();
    vi.mocked(remote.read).mockRejectedValueOnce(new Error("offline"));
    const value = store({ storage, remote, userID: "a" });
    await value.setUserWordStreaksToValue("ja", ["cat"], 2);
    await expect(value.syncUserWordStreaks("ja")).rejects.toThrow("offline");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(rows.get("ja")?.word_streaks).toEqual({ CAT: 2 });
    value.stop();
  } finally { vi.useRealTimers(); }
});

it("resumes guest cleanup after interruption without losing the account copy", async () => {
  const { storage, values } = memory();
  values.set("USER_VOCAB_STREAKS_ja", JSON.stringify({ CAT: 3 }));
  const { remote, rows } = server();
  vi.mocked(storage.removeItem).mockRejectedValueOnce(new Error("interrupted"));
  const first = store({ storage, remote, userID: "a" });
  await expect(first.syncUserWordStreaks("ja")).rejects.toThrow("interrupted");
  first.stop();
  const restored = store({ storage, remote, userID: "a" });
  await restored.syncAll();
  expect(values.has("USER_VOCAB_STREAKS_ja")).toBe(false);
  expect(rows.get("ja")?.word_streaks).toEqual({ CAT: 3 });
});

it("grades first attempts against the latest snapshot and preserves concurrent encounters", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  const value = store({ storage, remote, userID: "a" });
  await value.setUserWordStreaksToValue("es", ["rojo", "rojas"], 100);
  await value.syncUserWordStreaks("es");
  const attempts = [
    { wordForm: "rojas", result: "incorrect" },
    { wordForm: "ROJAS", result: "correct" },
    { wordForm: "rojo", result: "exposure" },
    { wordForm: "roja", result: "exposure" },
  ] as const;
  expect(await value.recordWordFormAttempts("es", attempts)).toEqual(["ROJA"]);
  expect(value.getSnapshot().userWordStreaks.es).toEqual({ ROJAS: 95, ROJO: 100, ROJA: 1 });
  const previous = rows.get("es")!;
  rows.set("es", { ...previous, updated_at: "other", word_streaks: { ...previous.word_streaks, ROJA: 12 } });
  await value.syncUserWordStreaks("es");
  expect(rows.get("es")?.word_streaks).toEqual({ ROJAS: 95, ROJO: 100, ROJA: 12 });
});

it("normalizes legacy, guest and remote aliases, and grades one canonical form per answer", async () => {
  const { storage, values } = memory();
  values.set("USER_VOCAB_STREAKS_es", JSON.stringify({ "hablo\u0301": 10, HABLÓ: 3, HABLO: 4 }));
  const guest = store({ storage });
  await guest.ensureUserWordStreaksForLang("es");
  expect(guest.getSnapshot().userWordStreaks.es).toEqual({ HABLÓ: 10, HABLO: 4 });
  guest.stop();
  const { remote, rows } = server();
  const a = store({ storage, remote, userID: "a" });
  await a.ensureUserWordStreaksForLang("es");
  expect(rows.get("es")?.word_streaks).toEqual({ HABLÓ: 10, HABLO: 4 });
  rows.set("es", { user_id: "a", lang: "es", word_streaks: { "hablo\u0301": 12, HABLO: 4, HABLÓ: 3 }, updated_at: "2" });
  await a.syncUserWordStreaks("es");
  expect(await a.recordWordFormAttempts("es", [
    { wordForm: "habló", result: "correct" }, { wordForm: "HABLO\u0301", result: "incorrect" },
  ])).toEqual([]);
  await a.syncUserWordStreaks("es");
  expect(rows.get("es")?.word_streaks).toEqual({ HABLÓ: 7, HABLO: 4 });
  await a.deleteUserWordStreaks("es", ["hablo\u0301"]);
  await a.syncUserWordStreaks("es");
  expect(rows.get("es")?.word_streaks).toEqual({ HABLO: 4 });
});

it("upgrades old V1 pending edits without resurrecting an older duplicate", async () => {
  const { storage, values } = memory();
  values.set("LINGOP_WORD_STREAKS_V1:default:user:a", JSON.stringify({
    version: 1, revision: 3, languages: { es: { clear: 0, guestImported: true,
      words: { HABLÓ: 90, "hablo\u0301": 85, "si\u0301": 10 },
      pending: { "hablo\u0301": { value: 85, revision: 2 }, HABLÓ: { value: 90, revision: 1 }, SÍ: { value: null, revision: 3 } },
    } },
  }));
  const { remote, rows } = server();
  const a = store({ storage, userID: "a", remote });
  await a.syncAll();
  expect(rows.get("es")?.word_streaks).toEqual({ HABLÓ: 85 });
  expect(a.getSnapshot().userWordStreaks.es).toEqual({ HABLÓ: 85 });
});

for (const [first, second, start, expected] of [
  ["correct", "correct", 95, 97],
  ["incorrect", "incorrect", 95, 85],
  ["correct", "incorrect", 50, 46],
  ["incorrect", "correct", 50, 46],
  ["correct", "correct", 99, 100],
  ["incorrect", "incorrect", 7, 1],
  ["correct", "correct", undefined, 2],
  ["exposure", "exposure", undefined, 1],
] as const) {
  it(`merges two devices grading the same spelling from ${start}: ${first}, ${second}`, async () => {
    const { remote, rows } = server();
    if (start !== undefined) rows.set("es", { user_id: "a", lang: "es", word_streaks: { HABLÓ: start, HABLO: 18 }, updated_at: "initial" });
    const devices = [memory(), memory()].map(({ storage }) => store({ storage, userID: "a", remote }));
    await Promise.all(devices.map(d => d.ensureUserWordStreaksForLang("es")));
    await Promise.all(devices.map((d, i) => d.recordWordFormAttempts("es", [
      { wordForm: i ? "hablo\u0301" : "HABLÓ", result: i ? second : first },
    ])));
    await Promise.all(devices.map(d => d.syncAll()));
    expect(remote.compareAndSet).toHaveBeenCalledTimes(3);
    const result = start === undefined ? { HABLÓ: expected } : { HABLÓ: expected, HABLO: 18 };
    expect(rows.get("es")?.word_streaks).toEqual(result);
    await Promise.all(devices.map(d => d.syncAll()));
    for (const d of devices) expect(d.getSnapshot().userWordStreaks.es).toEqual(result);
  });
}

it("rebases offline deltas in order, respecting caps and subsequent manual actions", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  const seed = (n: number) => rows.set("en", { user_id: "a", lang: "en", word_streaks: { WENT: n, GO: 10 }, updated_at: "v" + n });
  seed(80);
  const first = store({ storage, remote, userID: "a" });
  await first.ensureUserWordStreaksForLang("en");
  await first.setUserWordStreaksByDelta("en", [{ word: "went", streakDelta: 5 }, { word: "went", streakDelta: -3 }]);
  await first.recordWordFormAttempts("en", [{ wordForm: "went", result: "incorrect" }]);
  first.stop();
  seed(99);
  const restarted = store({ storage, remote, userID: "a" });
  await restarted.syncAll();
  expect(rows.get("en")?.word_streaks).toEqual({ WENT: 92, GO: 10 });
  await restarted.setUserWordStreaksToValue("en", ["went"], 10);
  await restarted.recordWordFormAttempts("en", [{ wordForm: "went", result: "correct" }]);
  seed(30);
  await restarted.syncAll();
  expect(rows.get("en")?.word_streaks.WENT).toBe(11);
  await restarted.deleteUserWordStreaks("en", ["went"]);
  seed(40);
  await restarted.syncAll();
  expect(rows.get("en")?.word_streaks).toEqual({ GO: 10 });
});

it("does not replay an acknowledged miss after a lost response and a second offline recall", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  rows.set("en", { user_id: "a", lang: "en", word_streaks: { WENT: 35 }, updated_at: "initial" });
  remote.nextVersion = () => "2026-01-01T00:00:00.123400Z";
  const original = vi.mocked(remote.compareAndSet).getMockImplementation()!;
  vi.mocked(remote.compareAndSet).mockImplementationOnce(async (...args) => {
    const saved = await original(...args);
    saved!.updated_at = "2026-01-01T00:00:00.1234+00:00";
    throw new Error("lost response");
  });
  const a = store({ storage, remote, userID: "a" });
  await a.ensureUserWordStreaksForLang("en");
  await a.recordWordFormAttempts("en", [{ wordForm: "went", result: "incorrect" }]);
  await expect(a.syncAll()).rejects.toThrow("lost response");
  await a.recordWordFormAttempts("en", [{ wordForm: "went", result: "correct" }]);
  a.stop();
  const restart = store({ storage, remote, userID: "a" });
  await restart.syncAll();
  expect(rows.get("en")?.word_streaks).toEqual({ WENT: 31 });
});

it("keeps a second miss made while an earlier relative write is in flight", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  rows.set("es", { user_id: "a", lang: "es", word_streaks: { ROJAS: 25 }, updated_at: "initial" });
  const a = store({ storage, remote, userID: "a" });
  await a.ensureUserWordStreaksForLang("es");
  const miss = () => a.recordWordFormAttempts("es", [{ wordForm: "rojas", result: "incorrect" }]);
  const original = vi.mocked(remote.compareAndSet).getMockImplementation()!;
  vi.mocked(remote.compareAndSet).mockImplementationOnce(async (...args) => {
    await miss();
    return original(...args);
  });
  await miss();
  await a.syncAll();
  expect(rows.get("es")?.word_streaks.ROJAS).toBe(20);
  expect(a.getSnapshot().userWordStreaks.es?.ROJAS).toBe(15);
  await a.syncAll();
  expect(rows.get("es")?.word_streaks.ROJAS).toBe(15);
});

it("never acknowledges another device's equal score after a failed request with a different timestamp", async () => {
  const { storage } = memory();
  const { remote, rows } = server();
  rows.set("en", { user_id: "a", lang: "en", word_streaks: { WENT: 95 }, updated_at: "initial" });
  remote.nextVersion = () => "2026-01-01T00:00:00.123400Z";
  const a = store({ storage, remote, userID: "a" });
  await a.ensureUserWordStreaksForLang("en");
  await a.recordWordFormAttempts("en", [{ wordForm: "went", result: "correct" }]);
  vi.mocked(remote.compareAndSet).mockRejectedValueOnce(new Error("disconnected"));
  await expect(a.syncAll()).rejects.toThrow("disconnected");
  rows.set("en", { user_id: "a", lang: "en", word_streaks: { WENT: 96 }, updated_at: "2026-01-01T00:00:00.123401+00:00" });
  await a.syncAll();
  expect(rows.get("en")?.word_streaks).toEqual({ WENT: 97 });
});
