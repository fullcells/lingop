import { BE_API_GCLOUD_RUN_URL } from "./backend-api.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createLingoDataClient,
  type SupabaseLingoDataClient,
} from "./lingo-data-client.js";
import { BE_API_STAGING_URL } from "./backend-api.js";
import type { Localization } from "./misc.js";
import type { AnnotatedText } from "./annotation/types.js";
import type { TranslationRow } from "./translation/types.js";
import type { WordExplicitationsRow } from "./word-explicitations.js";
import { loadWordExplicitationsRows } from "./word-explicitations.js";
import type { SupabaseQueryLike, SupabaseQueryResult } from "./supabase.js";

type SupabaseWordExplicitationsQuery = SupabaseQueryLike;
type SupabaseWordExplicitationsQueryResult = SupabaseQueryResult;

function makeLocalization(): Localization {
  return {
    text: "hello",
    l10n_lang: "en",
    sourceContent: {
      owner_id: "owner-1",
      lang: "en",
      text: "hello",
      ref: { db: { table: "custom_sources", column: "text", id: 1 } },
    },
  };
}

function makeAnnotatedText(text: string): AnnotatedText {
  return {
    lang: "en",
    lang_text: text,
    tokens: [{ text, isWord: 1 }],
    containsGloss: false,
    containsPhonetics: false,
    ref: { db: { table: "custom_sources", column: "text", id: 1 } },
    owner_id: "user-1",
  };
}

function makeTranslationRow(id: number, overrides: Partial<TranslationRow> = {}): TranslationRow {
  return {
    id,
    source_lang: "en",
    source_text: `source-${id}`,
    target_lang: "th",
    target_text: `target-${id}`,
    owner_id: "owner-1",
    created_at: `2026-01-0${id}T00:00:00.000Z`,
    translator: "test",
    ref: { db: { table: "custom_sources", column: "text", id } },
    ...overrides,
  };
}

function makeWordExplicitationsQuery(
  resultForRange: (from: number | null, to: number | null) => SupabaseWordExplicitationsQueryResult,
): SupabaseWordExplicitationsQuery {
  let rangeFrom: number | null = null;
  let rangeTo: number | null = null;

  const query: SupabaseWordExplicitationsQuery = {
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

function makeWordExplicitationsSupabaseClient(
  data: WordExplicitationsRow[],
): { supabaseClient: SupabaseLingoDataClient; select: ReturnType<typeof vi.fn> } {
  const select = vi.fn(
    (
      _columns: string,
      options?: { count?: "exact"; head?: boolean },
    ): SupabaseWordExplicitationsQuery => {
      if (options?.head) {
        return makeWordExplicitationsQuery(() => ({
          data: null,
          error: null,
          count: data.length,
        }));
      }

      return makeWordExplicitationsQuery((from, to) => ({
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

describe("createLingoDataClient", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("separates lookup and replacement batches and never caches an incomplete preview", async () => {
    vi.useFakeTimers();
    const client = createLingoDataClient({
      supabaseClient: {
        from: vi.fn(),
        auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: "fixture" } } })) },
      },
    });
    const fetchImpl = vi.fn(async (_url: string, init: { body: string }) => ({
      ok: true, status: 200, text: async () => "",
      json: async () => ({
        ...(JSON.parse(init.body).regenerate ? { regenerated: true } : {}),
        annotatedTexts: [{ ...makeAnnotatedText("hello"), preview: true }],
      }),
    }));
    vi.stubGlobal("fetch", fetchImpl);
    const lookup = client.reGenOwnerAnnotation({ localization: makeLocalization(), skipDeletionOfExisting: true });
    const replace = client.reGenOwnerAnnotation({ localization: makeLocalization() });
    await vi.advanceTimersByTimeAsync(50);
    expect(await lookup).toMatchObject({ preview: true });
    expect(await replace).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(client.annotationsByLangNTextCache.current.en?.hello).toBeUndefined();
  });

  it.each([true, false])("never deletes before regenerating and requires acknowledgement (%s)", async confirmed => {
    vi.useFakeTimers();
    const from = vi.fn();
    const client = createLingoDataClient({
      supabaseClient: {
        from,
        auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: "token-1" } } })) },
      },
    });
    const fetchImpl = vi.fn(async (_url: string, init: { body: string }) => {
      expect(JSON.parse(init.body)).toMatchObject({ regenerate: true, texts: ["hello"] });
      return {
        ok: true, status: 200, text: async () => "",
        json: async () => ({
          ...(confirmed ? { regenerated: true } : {}),
          annotatedTexts: [makeAnnotatedText("hello")],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchImpl);
    const request = client.reGenOwnerAnnotation({ localization: makeLocalization() });
    await vi.advanceTimersByTimeAsync(50);
    expect(await request).toEqual(confirmed ? makeAnnotatedText("hello") : null);
    expect(from).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(!!client.annotationsByLangNTextCache.current.en?.hello).toBe(confirmed);
  });

  it.each([
    { selection: { useStagingBackend: true }, url: BE_API_STAGING_URL },
    { selection: { backendTarget: "gcloud-run" as const, useStagingBackend: true }, url: BE_API_GCLOUD_RUN_URL },
  ])("creates, dedupes, and session-caches transient annotations ($url)", async ({ selection, url }) => {
    const annotation: AnnotatedText = {
      ...makeAnnotatedText("สวัสดี"),
      lang: "th",
      ref: null,
      owner_id: null,
    };
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => "",
      json: async () => [annotation],
    }));
    vi.stubGlobal("fetch", fetchImpl);
    const getSession = vi.fn(async () => ({
      data: { session: { access_token: "token-1" } },
    }));
    const client = createLingoDataClient({
      ...selection,
      supabaseClient: { auth: { getSession } },
    });

    const firstRequest = client.createTransientAnnotation({
      lang: "TH",
      text: "สวัสดี",
    });
    const duplicateRequest = client.createTransientAnnotation({
      lang: "th",
      text: "สวัสดี",
    });

    await expect(Promise.all([firstRequest, duplicateRequest])).resolves.toEqual([
      annotation,
      annotation,
    ]);
    await expect(
      client.createTransientAnnotation({ lang: "th", text: "สวัสดี" }),
    ).resolves.toBe(annotation);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      `${url}/api/annotate-create-limited-anons`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-1",
        },
        body: JSON.stringify({ lang: "th", texts: ["สวัสดี"] }),
      },
    );
    expect(client.annotationsByLangNTextCache.current.th?.["สวัสดี"]).toEqual([
      annotation,
    ]);
  });

  it("loads Supabase auth and enabled subscription state into the client", async () => {
    const eqCalls: Array<[string, unknown]> = [];
    const supabaseClient: SupabaseLingoDataClient = {
      from: vi.fn((table: string) => {
        expect(table).toBe("users_info");
        return {
          select: vi.fn(() => {
            const query = {
              eq: vi.fn((column: string, value: unknown) => {
                eqCalls.push([column, value]);
                return query;
              }),
              then: (
                resolve: (value: {
                  data: Array<{ enabled_sub_prod: string }>;
                  error: null;
                }) => unknown,
              ) =>
                Promise.resolve(
                  resolve({
                    data: [{ enabled_sub_prod: "lingop-pro" }],
                    error: null,
                  }),
                ),
            };
            return query;
          }),
        };
      }),
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: { id: "user-1", email: "user@example.com" } },
        })),
      },
    };

    const client = createLingoDataClient({ supabaseClient });
    const authStateListener = vi.fn();
    const unsubscribe = client.subscribeAuthState(authStateListener);
    expect(client.signedInStatus).toBeNull();
    expect(client.enabledSubProd).toBeUndefined();

    await vi.waitFor(() => {
      expect(client.signedInStatus).toBe(true);
      expect(client.supabaseUserID).toBe("user-1");
      expect(client.userEmail).toBe("user@example.com");
      expect(client.enabledSubProd).toBe("lingop-pro");
    });
    expect(eqCalls).toContainEqual(["user_id", "user-1"]);
    expect(authStateListener).toHaveBeenCalled();
    unsubscribe();
  });

  it("dedupes simultaneous enabled subscription lookups for the same Supabase user", async () => {
    const eqCalls: Array<[string, unknown]> = [];
    let resolveLookup:
      | ((value: {
          data: Array<{ enabled_sub_prod: string }>;
          error: null;
        }) => void)
      | null = null;
    const lookupPromise = new Promise<{
      data: Array<{ enabled_sub_prod: string }>;
      error: null;
    }>((resolve) => {
      resolveLookup = resolve;
    });
    const supabaseClient: SupabaseLingoDataClient = {
      supabaseUrl: "https://example.supabase.co",
      from: vi.fn((table: string) => {
        expect(table).toBe("users_info");
        return {
          select: vi.fn(() => {
            const query = {
              eq: vi.fn((column: string, value: unknown) => {
                eqCalls.push([column, value]);
                return query;
              }),
              then: (
                resolve: (value: {
                  data: Array<{ enabled_sub_prod: string }>;
                  error: null;
                }) => unknown,
              ) => lookupPromise.then(resolve),
            };
            return query;
          }),
        };
      }),
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: { id: "user-dedupe", email: "user@example.com" } },
        })),
      },
    };

    const clientA = createLingoDataClient({ supabaseClient });
    const clientB = createLingoDataClient({ supabaseClient });

    await vi.waitFor(() => {
      expect(eqCalls).toEqual([["user_id", "user-dedupe"]]);
    });

    resolveLookup?.({
      data: [{ enabled_sub_prod: "lingop-pro" }],
      error: null,
    });

    await vi.waitFor(() => {
      expect(clientA.enabledSubProd).toBe("lingop-pro");
      expect(clientB.enabledSubProd).toBe("lingop-pro");
    });
    expect(supabaseClient.from).toHaveBeenCalledTimes(1);
  });

  it("updates auth details from Supabase auth state changes", async () => {
    let authStateChange:
      | ((
          event: string,
          session: { user: { id: string; email?: string | null } | null } | null,
        ) => void)
      | null = null;
    const supabaseClient: SupabaseLingoDataClient = {
      from: vi.fn(() => ({
        select: vi.fn(() => {
          const query = {
            eq: vi.fn(() => query),
            then: (
              resolve: (value: {
                data: Array<{ enabled_sub_prod: string | null }>;
                error: null;
              }) => unknown,
            ) =>
              Promise.resolve(
                resolve({
                  data: [{ enabled_sub_prod: "team-plan" }],
                  error: null,
                }),
              ),
          };
          return query;
        }),
      })),
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: null },
        })),
        onAuthStateChange: vi.fn((callback) => {
          authStateChange = callback;
          return {
            data: {
              subscription: {
                unsubscribe: vi.fn(),
              },
            },
          };
        }),
      },
    };

    const client = createLingoDataClient({ supabaseClient });

    await vi.waitFor(() => {
      expect(client.signedInStatus).toBe(false);
      expect(client.enabledSubProd).toBeNull();
    });

    authStateChange?.("SIGNED_IN", {
      user: { id: "user-2", email: "second@example.com" },
    });

    await vi.waitFor(() => {
      expect(client.signedInStatus).toBe(true);
      expect(client.supabaseUserID).toBe("user-2");
      expect(client.userEmail).toBe("second@example.com");
      expect(client.enabledSubProd).toBe("team-plan");
    });

    authStateChange?.("SIGNED_OUT", null);

    expect(client.signedInStatus).toBe(false);
    expect(client.supabaseUserID).toBeNull();
    expect(client.userEmail).toBeNull();
    expect(client.enabledSubProd).toBeNull();
  });

  it("loads word explicitations through the shared module cache", async () => {
    const { supabaseClient, select } = makeWordExplicitationsSupabaseClient([
      {
        id: 1,
        a_lang: "en",
        b_lang: "yue",
        a_word_sense: "good",
        a2b_explicitations: ["好"],
        b2a_explicitations: ["good"],
        b_word_sense: "好",
      },
    ]);
    const client = createLingoDataClient({ supabaseClient });

    await loadWordExplicitationsRows({ supabaseClient, forceRefresh: true });
    await expect(client.loadWordExplicitationsRows()).resolves.toHaveLength(1);
    await expect(
      client.getOneWayWordExplicitations({
        source_lang: "en",
        source_word: "GOOD",
        target_lang: "yue",
      }),
    ).resolves.toEqual({
      input: { source_lang: "en", source_word: "GOOD", target_lang: "yue" },
      rows: [{ id: 1, word_sense: "好", explicitations: ["good"] }],
      targetLangIsA: false,
    });

    expect(select).toHaveBeenCalledTimes(1);
  });

  it("reuses its owned Supabase client for word exposure methods", async () => {
    const insertedRows: Record<string, unknown>[] = [];

    function makeQuery(result: { data: unknown[]; error: null }) {
      const query = {
        eq: vi.fn(() => query),
        ilike: vi.fn(() => query),
        select: vi.fn(() => query),
        then: (
          resolve: (value: { data: unknown[]; error: null }) => unknown,
          reject: (reason: unknown) => unknown,
        ) => Promise.resolve(result).then(resolve, reject),
      };
      return query;
    }

    const supabaseClient: SupabaseLingoDataClient = {
      from: vi.fn((table: string) => {
        if (table === "users_info") {
          return {
            select: vi.fn(() =>
              makeQuery({
                data: [
                  {
                    user_id: "user-1",
                    stripe_id: null,
                    enabled_sub_prod: null,
                  },
                ],
                error: null,
              }),
            ),
          };
        }

        return {
          select: vi.fn(() => makeQuery({ data: [], error: null })),
          insert: vi.fn((row: Record<string, unknown>) => {
            insertedRows.push(row);
            return makeQuery({
              data: [
                {
                  id: 1,
                  ...row,
                  created_at: "2026-07-31T00:00:00.000Z",
                },
              ],
              error: null,
            });
          }),
        };
      }),
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: { id: "user-1", email: "user@example.com" } },
        })),
      },
    };
    const client = createLingoDataClient({ supabaseClient });

    await vi.waitFor(() => {
      expect(client.supabaseUserID).toBe("user-1");
    });
    await expect(
      client.createWordExposureRow({
        word_lang: "en",
        word: "Obama",
        user_gloss_lang: "yue",
        user_gloss: "奧巴馬",
        position: "Biography, opening paragraph",
      }),
    ).resolves.toMatchObject({
      user_id: "user-1",
      word: "Obama",
      position: "Biography, opening paragraph",
    });
    expect(insertedRows[0]).toMatchObject({
      user_id: "user-1",
      word: "Obama",
      position: "Biography, opening paragraph",
    });
  });

  it("regenerates translated segment annotations with the derived localization ref", async () => {
    vi.useFakeTimers();

    const expectedRef = {
      db: {
        table: "translations",
        column: "target_text",
        id: 123,
        line_idx: 4,
        seg_idx: 1,
      },
    };
    const requestBodies: unknown[] = [];
    const fetchImpl = vi.fn(async (_input: string, init: { body: string }) => {
      requestBodies.push(JSON.parse(init.body));

      return {
        ok: true,
        status: 200,
        text: async () => "",
        json: async () => ({
          langHasPhonetics: false,
          annotatedTexts: [
            {
              ...makeAnnotatedText("สวัสดี"),
              lang: "th",
              ref: expectedRef,
            },
          ],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchImpl);

    const client = createLingoDataClient({
      supabaseClient: {
        from: vi.fn(() => ({
          select: vi.fn(() => {
            const query = {
              eq: vi.fn(() => query),
              then: (
                resolve: (value: { data: []; error: null }) => unknown,
              ) => Promise.resolve(resolve({ data: [], error: null })),
            };
            return query;
          }),
          update: vi.fn(),
          delete: vi.fn(),
        })),
        auth: {
          getSession: vi.fn(async () => ({
            data: { session: { access_token: "token-1" } },
          })),
        },
      },
    });
    const request = client.reGenOwnerAnnotation({
      localization: {
        text: "สวัสดี",
        l10n_lang: "th",
        translationRow: makeTranslationRow(123),
        sourceContent: {
          owner_id: "owner-1",
          lang: "en",
          text: "hello",
          ref: {
            db: {
              table: "custom_sources",
              column: "text",
              id: 1,
              line_idx: 4,
              seg_idx: 1,
            },
          },
        },
      },
      skipDeletionOfExisting: true,
    });

    await vi.advanceTimersByTimeAsync(50);
    await expect(request).resolves.toEqual({
      ...makeAnnotatedText("สวัสดี"),
      lang: "th",
      ref: expectedRef,
    });
    expect(requestBodies).toContainEqual({
      lang: "th",
      texts: ["สวัสดี"],
      ref: expectedRef,
    });
  });

  it("updates translation cache rows by id and sorts newest first", () => {
    const client = createLingoDataClient();
    const older = makeTranslationRow(1, {
      created_at: "2026-01-01T00:00:00.000Z",
      target_text: "old",
    });
    const newer = makeTranslationRow(2, {
      created_at: "2026-01-02T00:00:00.000Z",
      target_text: "new",
    });
    const replacement = makeTranslationRow(1, {
      created_at: "2026-01-03T00:00:00.000Z",
      target_text: "updated",
    });

    client.updateTranslationsCaches([older, newer]);
    client.updateTranslationsCaches([replacement]);

    expect(client.translationsCache.current).toEqual([replacement, newer]);
  });

  it("tracks translation cache dates by source content", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-03T04:05:06.000Z"));

    const client = createLingoDataClient();
    const sourceContent = makeLocalization().sourceContent;

    expect(client.getT9nCacheDateBySC(sourceContent)).toBeNull();

    client._updateT9nCacheDatesBySCs([sourceContent]);

    expect(client.getT9nCacheDateBySC(sourceContent)).toBe(
      "2026-02-03T04:05:06.000Z",
    );
  });

  it.each([
    { selection: { useStagingBackend: true }, url: BE_API_STAGING_URL },
    { selection: { backendTarget: "gcloud-run" as const, useStagingBackend: true }, url: BE_API_GCLOUD_RUN_URL },
  ])("creates, dedupes, and session-caches transient translations ($url)", async ({ selection, url }) => {
    let resolveFetch:
      | ((response: {
          ok: true;
          status: 200;
          text: () => Promise<string>;
          json: () => Promise<unknown>;
        }) => void)
      | null = null;
    const fetchImpl = vi.fn(
      () =>
        new Promise<{
          ok: true;
          status: 200;
          text: () => Promise<string>;
          json: () => Promise<unknown>;
        }>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchImpl);
    const client = createLingoDataClient({ ...selection });

    const firstRequest = client.createTransientTranslation({
      sourceLang: "EN",
      sourceText: "hello",
      targetLang: "TH",
    });
    const duplicateRequest = client.createTransientTranslation({
      sourceLang: "en",
      sourceText: "hello",
      targetLang: "th",
    });

    expect(firstRequest).toBe(duplicateRequest);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    expect(fetchImpl).toHaveBeenCalledWith(
      `${url}/api/translate-create-limited-anon`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source_lang: "en",
          target_lang: "th",
          source_text: "hello",
        }),
      },
    );

    resolveFetch?.({
      ok: true,
      status: 200,
      text: async () => "",
      json: async () => ({
        target_text: "sawatdee",
        translator: "MODEL_B",
      }),
    });

    const expectedLocalization: Localization = {
      text: "sawatdee",
      l10n_lang: "th",
      sourceContent: {
        owner_id: null,
        lang: "en",
        text: "hello",
        ref: null,
      },
    };
    await expect(firstRequest).resolves.toEqual(expectedLocalization);
    await expect(duplicateRequest).resolves.toEqual(expectedLocalization);
    await expect(
      client.createTransientTranslation({
        sourceLang: "en",
        sourceText: "hello",
        targetLang: "th",
      }),
    ).resolves.toBe(await firstRequest);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("propagates a safe 413 through the shared transient cache and permits retry", async () => {
    const response = new Response("private text", { status: 413 });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchImpl = vi.fn(async () => Response.json({ target_text: "tea", translator: "test" }))
      .mockResolvedValueOnce(response);
    vi.stubGlobal("fetch", fetchImpl);
    const input = { sourceLang: "fr", sourceText: "thé", targetLang: "en" };
    const client = createLingoDataClient();
    try {
      const first = client.createTransientTranslation(input);
      expect(client.createTransientTranslation(input)).toBe(first);
      await expect(first).rejects.toMatchObject({
        code: "TRANSLATION_INPUT_TOO_LONG", message: "Translation input too long.",
      });
      expect(response.bodyUsed).toBe(false);
      expect(log).not.toHaveBeenCalled();
      await expect(client.createTransientTranslation(input)).resolves.toMatchObject({ text: "tea" });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    } finally {
      log.mockRestore();
    }
  });

  it("retries failed translations and keeps successful results local to each client", async () => {
    const error = new Error("offline");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchImpl = vi.fn(async () => Response.json({ target_text: "tea", translator: "test" }))
      .mockRejectedValueOnce(error);
    vi.stubGlobal("fetch", fetchImpl);
    const input = { sourceLang: "fr", sourceText: "thé", targetLang: "en" };
    const client = createLingoDataClient();
    try {
      await expect(client.createTransientTranslation(input)).resolves.toBeNull();
      expect(log).toHaveBeenCalledWith("callTranslateCreateLimitedAnon failed", error);
      const success = await client.createTransientTranslation(input);
      expect(success?.text).toBe("tea");
      await expect(client.createTransientTranslation(input)).resolves.toBe(success);
      await expect(createLingoDataClient().createTransientTranslation(input)).resolves.toEqual(success);
      expect(fetchImpl).toHaveBeenCalledTimes(3);
    } finally {
      log.mockRestore();
    }
  });

  it("creates anonymous Oral-to-Signed and Signed-to-Oral translations through the shared endpoint", async () => {
    const fetchImpl = vi.fn(async (_input: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as Record<string, unknown>;
      if ("source_text" in body) {
        return {
          ok: true,
          status: 200,
          text: async () => "",
          json: async () => ({
            direction: "oral-to-signed",
            source_lang: "en",
            target_lang: "jsl",
            source_text: "tea",
            search_language: "en",
            signword_source_languages: ["jsl", "kvk"],
            tokens: [
              {
                type: "sign_word",
                sign_word_id: 101,
                sign_lang: "kvk",
                glosses: [{ gloss: "TEA", gloss_lang: "en", position: 0 }],
                search_query: "tea",
                from_related_sign_language: true,
              },
            ],
            signword_ids: [101],
            translator: "AI:OPENAI:test+SIGNWORDS",
            warnings: [],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => "",
        json: async () => ({
          direction: "signed-to-oral",
          source_lang: "jsl",
          target_lang: "en",
          source_signword_ids: [101],
          source_sign_words: [
            {
              id: 101,
              sign_lang: "kvk",
              glosses: [{ gloss: "TEA", gloss_lang: "en", position: 0 }],
              from_related_sign_language: true,
            },
          ],
          target_text: "tea",
          translator: "AI:OPENAI:test+SIGNWORDS",
          warnings: [],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchImpl);
    const client = createLingoDataClient();

    const oral = { sourceLang: "EN", sourceText: "tea", targetLang: "JSL" };
    const signed = { sourceLang: "JSL", sourceSignWordIds: [101], targetLang: "EN" };
    const toSigned = client.createOralToSignedTranslation(oral);
    const toOral = client.createSignedToOralTranslation(signed);
    expect(client.createOralToSignedTranslation({ ...oral, sourceLang: " en " })).toBe(toSigned);
    expect(client.createSignedToOralTranslation({ ...signed, sourceSignWordIds: [101] })).toBe(toOral);
    await expect(toSigned).resolves.toMatchObject({
      direction: "oral-to-signed",
      targetLang: "jsl",
      signWordIds: [101],
    });
    await expect(toOral).resolves.toMatchObject({
      direction: "signed-to-oral",
      targetText: "tea",
    });
    await expect(client.createOralToSignedTranslation(oral)).resolves.toBe(await toSigned);
    await expect(client.createSignedToOralTranslation(signed)).resolves.toBe(await toOral);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(url).toMatch(/\/api\/translate-create-limited-anon$/);
      expect(init.headers).toEqual({ "Content-Type": "application/json" });
    }
  });

  it("retranslates by translation id and refreshes the cached row", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-04T05:06:07.000Z"));

    const original = makeTranslationRow(1, {
      target_text: "before",
      created_at: "2026-01-01T00:00:00.000Z",
      translator: "OLD_MODEL",
    });
    const updated = makeTranslationRow(1, {
      target_text: "after",
      created_at: "2026-03-04T05:06:07.000Z",
      translator: "NEW_MODEL",
    });
    const fetchImpl = vi.fn(async (input: string, init: { body: string }) => {
      expect(input.toString()).toMatch(/\/api\/translate-create-limited-anon$/);
      expect(JSON.parse(init.body)).toEqual({
        source_lang: "en",
        target_lang: "th",
        source_text: "source-1",
      });

      return {
        ok: true,
        status: 200,
        text: async () => "",
        json: async () => ({
          target_text: "after",
          translator: "NEW_MODEL",
        }),
      };
    });
    vi.stubGlobal("fetch", fetchImpl);
    const updateValues: Record<string, unknown>[] = [];

    const client = createLingoDataClient({
      supabaseClient: {
        from: vi.fn(() => ({
          select: vi.fn(() => {
            const query = {
              eq: vi.fn(() => query),
              then: (
                resolve: (value: { data: []; error: null }) => unknown,
              ) => Promise.resolve(resolve({ data: [], error: null })),
            };
            return query;
          }),
          update: vi.fn((values: Record<string, unknown>) => {
            updateValues.push(values);
            const query = {
              eq: vi.fn(() => query),
              select: vi.fn(async () => ({ data: [updated], error: null })),
            };
            return query;
          }),
          delete: vi.fn(),
        })),
        auth: {
          getSession: vi.fn(async () => ({
            data: { session: { access_token: "token-1" } },
          })),
        },
      },
    });
    client.updateTranslationsCaches([original]);

    await expect(client.retranslate({ id: 1 })).resolves.toEqual(updated);
    expect(updateValues).toEqual([
      {
        target_text: "after",
        created_at: "2026-03-04T05:06:07.000Z",
        translator: "NEW_MODEL",
      },
    ]);
    expect(client.translationsCache.current[0]).toEqual(updated);
    expect(
      client.getT9nCacheDateBySC({
        owner_id: updated.owner_id,
        lang: updated.source_lang,
        text: updated.source_text,
        ref: updated.ref,
      }),
    ).toBe(
      "2026-03-04T05:06:07.000Z",
    );
  });

  it("updates a translation with a human edit and marks the translator as USER", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-05T06:07:08.000Z"));

    const original = makeTranslationRow(1, {
      target_text: "before",
      created_at: "2026-01-01T00:00:00.000Z",
      translator: "MODEL_A",
    });
    const backendRow = makeTranslationRow(1, {
      target_text: "edited by human",
      created_at: "2026-04-05T06:07:08.000Z",
      translator: "MODEL_A",
    });
    const updateValues: Record<string, unknown>[] = [];

    const client = createLingoDataClient({
      supabaseClient: {
        from: vi.fn(() => ({
          select: vi.fn(() => {
            const query = {
              eq: vi.fn(() => query),
              then: (
                resolve: (value: { data: []; error: null }) => unknown,
              ) => Promise.resolve(resolve({ data: [], error: null })),
            };
            return query;
          }),
          update: vi.fn((values: Record<string, unknown>) => {
            updateValues.push(values);
            const query = {
              eq: vi.fn(() => query),
              select: vi.fn(async () => ({
                data: [{ ...backendRow, translator: "USER" }],
                error: null,
              })),
            };
            return query;
          }),
          delete: vi.fn(),
        })),
        auth: {
          getSession: vi.fn(async () => ({
            data: { session: { access_token: "token-1" } },
          })),
        },
      },
    });
    client.updateTranslationsCaches([original]);

    await expect(
      client.updateTranslationWithHumanEdit({
        id: 1,
        targetText: "edited by human",
      }),
    ).resolves.toEqual({
      ...backendRow,
      translator: "USER",
    });
    expect(updateValues).toEqual([
      {
        target_text: "edited by human",
        created_at: "2026-04-05T06:07:08.000Z",
        translator: "USER",
      },
    ]);
    expect(client.translationsCache.current[0]).toEqual({
      ...backendRow,
      translator: "USER",
    });
    expect(
      client.getT9nCacheDateBySC({
        owner_id: backendRow.owner_id,
        lang: backendRow.source_lang,
        text: backendRow.source_text,
        ref: backendRow.ref,
      }),
    ).toBe(
      "2026-04-05T06:07:08.000Z",
    );
  });

  it("fetches localization through the owned translation cache", async () => {
    const sourceContent = {
      owner_id: "owner-1",
      lang: "en",
      text: "source-1",
      ref: { db: { table: "custom_sources", column: "text", id: 1 } },
    } as const;
    const translation = makeTranslationRow(1, {
      target_text: "translated from cache",
    });
    const client = createLingoDataClient();
    client.updateTranslationsCaches([translation]);

    await expect(
      client.fetchLocalization({
        l10n_lang: "th",
        sourceContent,
      }),
    ).resolves.toEqual({
      text: "translated from cache",
      l10n_lang: "th",
      sourceContent,
      translationRow: translation,
    });
  });

  it("passes retryAfterFailure through to public localization requests", async () => {
    const sourceContent = {
      owner_id: "public-owner",
      lang: "en",
      text: "client retry after failure",
      ref: { file: "lingodex" },
    } as const;
    const translation = makeTranslationRow(30, {
      source_text: sourceContent.text,
      target_text: "client retry translated",
      owner_id: "public-owner",
      ref: { file: "lingodex" },
    });
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => "",
        json: async () => translation,
      });
    vi.stubGlobal("fetch", fetchImpl);
    const client = createLingoDataClient();
    const input = { l10n_lang: "th", sourceContent, isPublic: true, retryAfterFailure: true };

    await expect(client.fetchLocalization(input)).rejects.toThrow("Failed to fetch");
    await expect(client.fetchLocalization(input)).resolves.toMatchObject({
      text: "client retry translated",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("invalidates cached localization promises after translation edits", async () => {
    const sourceContent = {
      owner_id: "owner-1",
      lang: "en",
      text: "source-invalidation",
      ref: { db: { table: "custom_sources", column: "text", id: 99 } },
    } as const;
    const original = makeTranslationRow(99, {
      source_text: "source-invalidation",
      target_text: "before edit",
      translator: "MODEL_A",
    });
    const updated = makeTranslationRow(99, {
      source_text: "source-invalidation",
      target_text: "after edit",
      created_at: "2026-05-01T00:00:00.000Z",
      translator: "MODEL_B",
    });
    const fetchImpl = vi.fn(async (input: string, init: { body: string }) => {
      if (input.toString().endsWith("/api/translate-create-limited-anon")) {
        expect(JSON.parse(init.body)).toEqual({
          source_lang: "en",
          target_lang: "th",
          source_text: "source-invalidation",
        });
        return {
          ok: true,
          status: 200,
          text: async () => "",
          json: async () => ({
            target_text: "after edit",
            translator: "MODEL_B",
          }),
        };
      }

      throw new Error(`Unexpected fetch call: ${input.toString()}`);
    });
    vi.stubGlobal("fetch", fetchImpl);

    const client = createLingoDataClient({
      supabaseClient: {
        from: vi.fn(() => ({
          select: vi.fn(() => {
            const query = {
              eq: vi.fn(() => query),
              then: (
                resolve: (value: { data: []; error: null }) => unknown,
              ) => Promise.resolve(resolve({ data: [], error: null })),
            };
            return query;
          }),
          update: vi.fn(() => {
            const query = {
              eq: vi.fn(() => query),
              select: vi.fn(async () => ({ data: [updated], error: null })),
            };
            return query;
          }),
          delete: vi.fn(),
        })),
        auth: {
          getSession: vi.fn(async () => ({
            data: { session: { access_token: "token-1" } },
          })),
        },
      },
    });
    client.updateTranslationsCaches([original]);

    await expect(
      client.fetchLocalization({
        l10n_lang: "th",
        sourceContent,
      }),
    ).resolves.toEqual({
      text: "before edit",
      l10n_lang: "th",
      sourceContent,
      translationRow: original,
    });

    await expect(client.retranslate({ id: 99 })).resolves.toEqual(updated);

    await expect(
      client.fetchLocalization({
        l10n_lang: "th",
        sourceContent,
      }),
    ).resolves.toEqual({
      text: "after edit",
      l10n_lang: "th",
      sourceContent,
      translationRow: updated,
    });
  });
});

describe("transient text limits", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("rejects over-limit transient translations and annotations without a request", async () => {
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = createLingoDataClient({ useStagingBackend: true });

    await expect(client.createTransientTranslation({
      sourceLang: "en",
      sourceText: Array.from({ length: 101 }, () => "word").join(" "),
      targetLang: "fr",
    })).resolves.toBeNull();
    await expect(client.createTransientAnnotation({
      lang: "en",
      text: Array.from({ length: 251 }, () => "word").join("\n"),
    })).resolves.toBeNull();
    // A run without spaces counts as one word; the character backstop applies.
    await expect(client.createTransientTranslation({
      sourceLang: "en",
      sourceText: "x".repeat(2001),
      targetLang: "fr",
    })).resolves.toBeNull();

    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
