import { describe, expect, it, vi } from "vitest";
import {
  cleanEmojiForNoto,
  convertEmojiTextToBlackWhiteCompatibleEmojiText,
  generateEmoji,
  generateEmojiFromRows,
  loadEmojiData,
  preloadEmojiData,
  shouldBlackWhiteEmojiUseColorEmojiFont,
  shouldFlipEmoji,
  type EmojiDataCacheEntry,
  type EmojiDataStorage,
  type EmojiRow,
  type SupabaseEmojiClient,
} from "./emojify.js";
import type { SupabaseQueryLike, SupabaseQueryResult } from "./supabase.js";

type SupabaseEmojiQuery = SupabaseQueryLike;
type SupabaseEmojiQueryResult = SupabaseQueryResult;

const rows: EmojiRow[] = [
  { emoji: "👍", en_gloss: "GOOD" },
  { emoji: "🏃", en_gloss: "RUN" },
  { emoji: "…", en_gloss: "-ING" },
  { emoji: "🐕", en_gloss: "DOG" },
  { emoji: "👴", en_gloss: "OLD" },
  { emoji: "♂", en_gloss: "[MALE]" },
];

function makeQuery(
  resultForRange: (from: number | null, to: number | null) => SupabaseEmojiQueryResult,
): SupabaseEmojiQuery {
  let rangeFrom: number | null = null;
  let rangeTo: number | null = null;

  const query: SupabaseEmojiQuery = {
    order: vi.fn(() => query),
    range: vi.fn((from: number, to: number) => {
      rangeFrom = from;
      rangeTo = to;
      return query;
    }),
    then: (resolve, reject) =>
      Promise.resolve(resultForRange(rangeFrom, rangeTo)).then(resolve, reject),
  };

  return query;
}

function makeSupabaseClient(
  data: EmojiRow[],
  newestCreatedAt = "2026-09-18T00:00:00.000Z",
): {
  supabaseClient: SupabaseEmojiClient;
  select: ReturnType<typeof vi.fn>;
} {
  const select = vi.fn(
    (
      columns: string,
      options?: { count?: "exact"; head?: boolean },
    ): SupabaseEmojiQuery => {
      if (columns === "created_at") {
        return makeQuery(() => ({
          data:
            data.length > 0
              ? [{ created_at: newestCreatedAt }]
              : [],
          error: null,
          count: options?.count === "exact" ? data.length : null,
        }));
      }

      return makeQuery((from, to) => ({
        data:
          from === null || to === null
            ? data
            : data.slice(from, Math.min(to + 1, data.length)),
        error: null,
      }));
    },
  );

  return {
    supabaseClient: {
      from: vi.fn(() => ({ select })),
    },
    select,
  };
}

function makeMemoryStorage(): EmojiDataStorage {
  const entries = new Map<string, EmojiDataCacheEntry>();
  return {
    get: vi.fn(async (cacheKey) => entries.get(cacheKey) ?? null),
    set: vi.fn(async (cacheKey, entry) => {
      entries.set(cacheKey, structuredClone(entry));
    }),
  };
}

describe("emojify", () => {
  it("generates exact and lemmatized emoji matches from rows", async () => {
    await expect(generateEmojiFromRows("good", rows)).resolves.toBe("👍");
    await expect(generateEmojiFromRows("dogs", rows)).resolves.toBe("🐕");
  });

  it("condenses infinitive to while retaining the dative and directional cues", async () => {
    const markerRows = [
      { en_gloss: "to", emoji: "≻" }, { en_gloss: "ᴅᴀᴛ", emoji: "≻" },
      { en_gloss: "ask", emoji: "»💬❓" }, { en_gloss: "station", emoji: "🚉" },
      { en_gloss: "partway", emoji: "→📍→" }, { en_gloss: "to board", emoji: "»↗𓊍🚍" },
    ];
    await expect(generateEmojiFromRows("to ask", markerRows)).resolves.toBe("»💬❓");
    await expect(generateEmojiFromRows("to board", markerRows)).resolves.toBe("»↗𓊍🚍");
    await expect(generateEmojiFromRows("to station", markerRows)).resolves.toBe("≻ 🚉");
    await expect(generateEmojiFromRows("ᴅᴀᴛ ask", markerRows)).resolves.toBe("≻ »💬❓");
    await expect(generateEmojiFromRows("to partway", markerRows)).resolves.toBe("≻ →📍→");
    await expect(generateEmojiFromRows("to ask", [
      { en_gloss: "to", emoji: "»" }, { en_gloss: "ask", emoji: "→💬❓" },
    ])).resolves.toBe("→💬❓");
  });

  it("handles slash groups and explicitations", async () => {
    await expect(generateEmojiFromRows("old [male] / running", rows)).resolves.toBe(
      "👴 [♂] / 🏃…",
    );
  });

  it("matches a phrase before emojifying a parenthesized note", async () => {
    const kinshipRows: EmojiRow[] = [
      { emoji: "【👶🏻➦🧓🏻】↥", en_gloss: "OLDER" },
      { emoji: "👬", en_gloss: "BROTHER" },
      { emoji: "👬↥", en_gloss: "OLDER BROTHER" },
      { emoji: "♔", en_gloss: "HONORIFIC" },
    ];

    await expect(generateEmojiFromRows("older brother", kinshipRows)).resolves.toBe(
      "👬↥",
    );
    await expect(
      generateEmojiFromRows("older brother (honorific)", kinshipRows),
    ).resolves.toBe("👬↥ (♔)");
  });

  it("splits slashes outside brackets and keeps notes with their phrase", async () => {
    const kinshipRows: EmojiRow[] = [
      { emoji: "👬↥", en_gloss: "OLDER BROTHER" },
      { emoji: "♔", en_gloss: "HONORIFIC / RESPECTFUL" },
      { emoji: "♔", en_gloss: "[HONORIFIC / RESPECTFUL]" },
      { emoji: "👬↧", en_gloss: "YOUNGER BROTHER" },
    ];

    await expect(
      generateEmojiFromRows(
        "older brother (honorific / respectful) / younger brother",
        kinshipRows,
      ),
    ).resolves.toBe("👬↥ (♔) / 👬↧");
    await expect(
      generateEmojiFromRows(
        "older brother [honorific / respectful] / younger brother",
        kinshipRows,
      ),
    ).resolves.toBe("👬↥ [♔] / 👬↧");
  });

  describe("embedded multiword matches", () => {
    const foodRows: EmojiRow[] = [
      { emoji: "🥤", en_gloss: "COLA" },
      { emoji: "🧊", en_gloss: "ICE" },
      { emoji: "🥛", en_gloss: "CREAM" },
      { emoji: "🍨", en_gloss: "ICE CREAM" },
      { emoji: "🛟", en_gloss: "FLOAT" },
      { emoji: "🍬", en_gloss: "SWEET" },
      { emoji: "➕", en_gloss: "AND" },
      { emoji: "🍋", en_gloss: "SOUR" },
      { emoji: "🍯🍋", en_gloss: "SWEET AND SOUR" },
      { emoji: "🐖", en_gloss: "PORK" },
    ];

    it.each([
      ["Cola ice cream float", "🥤 🍨 🛟"],
      ["Sweet and sour pork", "🍯🍋 🐖"],
      ["pork sweet and sour", "🐖 🍯🍋"],
      ["ice cream sweet and sour pork ice cream", "🍨 🍯🍋 🐖 🍨"],
      ["Cola ICE   CREAM\tfloat", "🥤 🍨 🛟"],
      ["Cola ice\u00a0cream float", "🥤 🍨 🛟"],
      ["Cola ice creams float", "🥤 🍨 🛟"],
      ["Cola ice-cream float", "🥤 🍨 🛟"],
      ["sweet-and-sour pork", "🍯🍋 🐖"],
    ])("keeps stored phrases intact in %s", async (text, expected) => {
      await expect(generateEmojiFromRows(text, foodRows)).resolves.toBe(expected);
    });

    it("prefers the whole gloss, then the longest phrase at the current position", async () => {
      const overlappingRows = [
        ...foodRows,
        { emoji: "🍹", en_gloss: "ICE CREAM FLOAT" },
      ];
      await expect(generateEmojiFromRows("Cola ice cream float", overlappingRows)).resolves.toBe("🥤 🍹");
      await expect(generateEmojiFromRows("Cola ice cream float", [
        ...overlappingRows, { emoji: "🍧", en_gloss: "COLA ICE CREAM FLOAT" },
      ])).resolves.toBe("🍧");
    });

    it("respects word boundaries and preserves alternatives and bracketed notes", async () => {
      await expect(generateEmojiFromRows("nice cream", foodRows)).resolves.toBe("🥛");
      await expect(generateEmojiFromRows("ice creamy", foodRows)).resolves.not.toContain("🍨");
      await expect(generateEmojiFromRows("ice / cream", foodRows)).resolves.toBe("🧊 / 🥛");
      await expect(generateEmojiFromRows("ice; cream", foodRows)).resolves.not.toContain("🍨");
      await expect(generateEmojiFromRows("Cola ice cream float / Sweet and sour pork (ice cream)", foodRows)).resolves.toBe("🥤 🍨 🛟 / 🍯🍋 🐖 (🍨)");
    });

    it("normalizes stored whitespace, retains first-row precedence, and falls back to word morphology", async () => {
      await expect(generateEmojiFromRows("Cola ice cream float", [
        { emoji: "🍦", en_gloss: " ice\tcream " }, ...foodRows,
      ])).resolves.toBe("🥤 🍦 🛟");
      await expect(generateEmojiFromRows("running ice cream", [...foodRows, ...rows])).resolves.toBe("🏃… 🍨");
    });

    it("matches phrases before checking their individual non-core words", async () => {
      const isNotCoreWord = vi.fn(async (_lang: string, word: string) => word.toLowerCase() === "and");
      await expect(generateEmojiFromRows("Sweet and sour pork", foodRows, { isNotCoreWord })).resolves.toBe("🍯🍋 🐖");
      expect(isNotCoreWord).not.toHaveBeenCalledWith("en", "and");
    });
  });

  it("indexes emoji rows instead of repeatedly scanning them", async () => {
    const indexedRows = [...rows];
    const find = vi.spyOn(indexedRows, "find");

    await expect(generateEmojiFromRows("good", indexedRows)).resolves.toBe("👍");
    await expect(generateEmojiFromRows("dogs", indexedRows)).resolves.toBe("🐕");

    expect(find).not.toHaveBeenCalled();
  });

  it("shares concurrent work and caches generated emoji results", async () => {
    const resultRows: EmojiRow[] = [{ emoji: "🐕", en_gloss: "DOG" }];
    let releaseCoreWordLookup: (() => void) | undefined;
    const coreWordLookupGate = new Promise<void>((resolve) => {
      releaseCoreWordLookup = resolve;
    });
    const isNotCoreWord = vi.fn(async () => {
      await coreWordLookupGate;
      return false;
    });

    const first = generateEmojiFromRows("dog friend", resultRows, {
      isNotCoreWord,
    });
    const second = generateEmojiFromRows("dog friend", resultRows, {
      isNotCoreWord,
    });
    releaseCoreWordLookup?.();

    await expect(Promise.all([first, second])).resolves.toEqual(["🐕", "🐕"]);
    const callsAfterFirstGeneration = isNotCoreWord.mock.calls.length;

    await expect(
      generateEmojiFromRows("dog friend", resultRows, { isNotCoreWord }),
    ).resolves.toBe("🐕");
    expect(isNotCoreWord).toHaveBeenCalledTimes(callsAfterFirstGeneration);
  });

  it("loads Supabase emoji data once", async () => {
    const { supabaseClient, select } = makeSupabaseClient(rows);

    await expect(loadEmojiData({ supabaseClient, forceRefresh: true })).resolves.toHaveLength(rows.length);
    await expect(generateEmoji("good", undefined, undefined, { supabaseClient })).resolves.toBe(
      "👍",
    );

    expect(select).toHaveBeenCalledTimes(2);
  });

  it("reuses a persistent emoji cache with a new client", async () => {
    const storage = makeMemoryStorage();
    const first = makeSupabaseClient(rows);
    const second = makeSupabaseClient(rows);

    await expect(
      preloadEmojiData({
        supabaseClient: first.supabaseClient,
        cacheKey: "test-project",
        forceRefresh: true,
        storage,
      }),
    ).resolves.toHaveLength(rows.length);
    await expect(
      preloadEmojiData({
        supabaseClient: second.supabaseClient,
        cacheKey: "test-project",
        storage,
      }),
    ).resolves.toHaveLength(rows.length);

    expect(first.select).toHaveBeenCalledTimes(2);
    expect(second.select).not.toHaveBeenCalled();
  });

  it("refreshes cached rows when the newest created_at changes", async () => {
    const storage = makeMemoryStorage();
    const cacheKey = "created-at-refresh-test";
    await storage.set(cacheKey, {
      schemaVersion: 3,
      rows: [{ emoji: "🧥", en_gloss: "COAT" }],
      revision: {
        count: 1,
        newestCreatedAt: "2026-09-17T00:00:00.000Z",
      },
      checkedAt: 0,
      refreshedAt: 0,
    });
    const latestRows = [{ emoji: "🥼", en_gloss: "coat" }];
    const latest = makeSupabaseClient(
      latestRows,
      "2026-09-18T00:00:00.000Z",
    );

    await expect(
      preloadEmojiData({
        supabaseClient: latest.supabaseClient,
        cacheKey,
        storage,
      }),
    ).resolves.toEqual([{ emoji: "🧥", en_gloss: "COAT" }]);
    await vi.waitFor(async () => {
      await expect(storage.get(cacheKey)).resolves.toMatchObject({
        rows: [{ emoji: "🥼", en_gloss: "COAT" }],
        revision: {
          count: 1,
          newestCreatedAt: "2026-09-18T00:00:00.000Z",
        },
      });
    });

    expect(latest.select).toHaveBeenCalledTimes(2);
  });

  it("reloads the pre-marker catalogue even when its row count and newest timestamp did not change", async () => {
    const storage = makeMemoryStorage();
    const cacheKey = "marker-catalogue-refresh";
    await storage.set(cacheKey, {
      schemaVersion: 2,
      rows: [{ emoji: "→💬❓", en_gloss: "ASK" }],
      revision: { count: 1, newestCreatedAt: "2026-09-18T00:00:00.000Z" },
      checkedAt: Date.now(),
      refreshedAt: Date.now(),
    });
    const updated = [{ emoji: "»💬❓", en_gloss: "ASK" }];
    const { supabaseClient } = makeSupabaseClient(updated);

    await expect(preloadEmojiData({ cacheKey, storage, supabaseClient })).resolves.toEqual(updated);
    await expect(storage.get(cacheKey)).resolves.toMatchObject({ schemaVersion: 3, rows: updated });
  });

  it("loads emoji batches concurrently", async () => {
    const manyRows = Array.from({ length: 2_001 }, (_, index) => ({
      emoji: "✅",
      en_gloss: `WORD ${index}`,
    }));
    let activeBatches = 0;
    let maxActiveBatches = 0;
    const select = vi.fn(
      (columns: string, options?: { count?: "exact" }): SupabaseEmojiQuery => {
        if (columns === "created_at") {
          return makeQuery(() => ({
            data: [{ created_at: "2026-09-18T00:00:00.000Z" }],
            error: null,
            count: options?.count === "exact" ? manyRows.length : null,
          }));
        }

        let rangeFrom = 0;
        let rangeTo = 0;
        const query: SupabaseEmojiQuery = {
          order: vi.fn(() => query),
          range: vi.fn((from: number, to: number) => {
            rangeFrom = from;
            rangeTo = to;
            return query;
          }),
          then: (resolve, reject) => {
            activeBatches += 1;
            maxActiveBatches = Math.max(maxActiveBatches, activeBatches);
            return new Promise<SupabaseEmojiQueryResult>((finish) => {
              setTimeout(() => {
                activeBatches -= 1;
                finish({
                  data: manyRows.slice(rangeFrom, rangeTo + 1),
                  error: null,
                });
              }, 5);
            }).then(resolve, reject);
          },
        };
        return query;
      },
    );
    const supabaseClient: SupabaseEmojiClient = {
      from: vi.fn(() => ({ select })),
    };

    await expect(
      loadEmojiData({
        supabaseClient,
        cacheKey: "parallel-test",
        forceRefresh: true,
        storage: null,
      }),
    ).resolves.toHaveLength(manyRows.length);
    expect(maxActiveBatches).toBeGreaterThan(1);
  });

  it("retries after an initial emoji data failure", async () => {
    let revisionAttempts = 0;
    const select = vi.fn(
      (columns: string, options?: { count?: "exact" }): SupabaseEmojiQuery => {
        if (columns === "created_at") {
          revisionAttempts += 1;
          return makeQuery(() =>
            revisionAttempts === 1
              ? { data: null, error: new Error("offline"), count: null }
              : {
                  data: [{ created_at: "2026-09-18T00:00:00.000Z" }],
                  error: null,
                  count: options?.count === "exact" ? rows.length : null,
                },
          );
        }
        return makeQuery((from, to) => ({
          data:
            from === null || to === null
              ? rows
              : rows.slice(from, Math.min(to + 1, rows.length)),
          error: null,
        }));
      },
    );
    const supabaseClient: SupabaseEmojiClient = {
      from: vi.fn(() => ({ select })),
    };
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      loadEmojiData({
        supabaseClient,
        cacheKey: "retry-test",
        storage: null,
      }),
    ).resolves.toEqual([]);
    await expect(
      loadEmojiData({
        supabaseClient,
        cacheKey: "retry-test",
        storage: null,
      }),
    ).resolves.toHaveLength(rows.length);

    expect(revisionAttempts).toBe(2);
    consoleError.mockRestore();
  });

  it("converts emoji text for black-white compatibility", () => {
    expect(convertEmojiTextToBlackWhiteCompatibleEmojiText("🔴 1️⃣")).toBe(
      "[🎨🍓]\u2009①",
    );
    expect(shouldBlackWhiteEmojiUseColorEmojiFont("👩‍🍼")).toBe(true);
    expect(cleanEmojiForNoto("5️⃣")).toBe("5⃣");
    expect(shouldFlipEmoji("🚗")).toBe("YES");
  });

  it("flips the added directional vehicles and animals", () => {
    for (const glyph of ["🏎️", "🚂", "🚅", "🚢", "🚁", "🐖", "🐄", "🐑", "🐓"]) {
      expect(shouldFlipEmoji(glyph), glyph).toBe("YES");
    }
  });

  it("flips people and animals that face left in every font", () => {
    for (const glyph of ["🧎", "🧎🏽‍♀️", "🧗", "⛷️", "🚵‍♂️", "🤺", "🐐", "🐪", "🐿️", "🐦‍⬛", "🐧"]) {
      expect(shouldFlipEmoji(glyph), glyph).toBe("YES");
    }
    expect(shouldFlipEmoji("🧎‍➡️")).toBe("NO");
  });

  it("flips only in Noto what faces right or straight ahead in Apple's font", () => {
    for (const glyph of ["🦎", "🐌", "🪱", "🪲"]) expect(shouldFlipEmoji(glyph), glyph).toBe("IF_NOTO");
  });

  it("inherits the bare emoji rule for presentation, tone and gender variants", () => {
    for (const glyph of ["🏍️", "🏍", "🕊️", "🕊", "⛹️", "⛹️‍♂️️", "⛹🏾‍♀️", "🚴‍♂️", "🏃🏻‍♀️", "🏊🏾‍♂️", "🐈‍⬛"]) {
      expect(shouldFlipEmoji(glyph), glyph).toBe("YES");
    }
    for (const glyph of ["🤾‍♂️", "🤾🏽‍♀️", "🤰🏽"]) {
      expect(shouldFlipEmoji(glyph), glyph).toBe("IF_NOTO");
    }
  });

  it("keeps writing hands and explicit right-facing sequences as drawn", () => {
    for (const glyph of ["✍️", "✍", "✍🏽", "🚶‍➡️", "🚶‍➡", "🏃🏾‍♀️‍➡️", "🧑‍🦯‍➡️", "🚆", "🚍", "🥾"]) {
      expect(shouldFlipEmoji(glyph), glyph).toBe("NO");
    }
  });

  it("flips both speaker glyphs only in Apple or Noto Color Emoji", () => {
    expect(shouldFlipEmoji("📣")).toBe("IF_APPLE_OR_NOTO_COLOR");
    expect(shouldFlipEmoji("📢")).toBe("IF_APPLE_OR_NOTO_COLOR");
  });
});
