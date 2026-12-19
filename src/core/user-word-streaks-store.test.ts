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
