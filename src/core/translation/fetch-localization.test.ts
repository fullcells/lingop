import { BE_API_GCLOUD_RUN_URL } from "../backend-api.js";
import { describe, expect, it, vi } from "vitest";

import {
  BE_API_PRODUCTION_URL,
  BE_API_STAGING_URL,
} from "../backend-api.js";
import utilsFetchLocalization, {
  invalidateFetchLocalizationCache,
  type TranslationCacheRef,
} from "./fetch-localization.js";
import type { SupabaseTranslationClient, TranslationRow } from "./types.js";
import type { SourceContent } from "../misc.js";

function makeDbSourceContent(id = 1): SourceContent {
  return {
    owner_id: "owner-1",
    lang: "en",
    text: `source-${id}`,
    ref: {
      db: {
        table: "posts",
        column: "body",
        id,
      },
    },
  };
}

function makeFileSourceContent(text = "hello"): SourceContent {
  return {
    owner_id: "public-owner",
    lang: "en",
    text,
    ref: { file: "lingodex" },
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
    ref: {
      db: {
        table: "posts",
        column: "body",
        id,
      },
    },
    ...overrides,
  };
}

function makeCache(rows: TranslationRow[] = []): TranslationCacheRef {
  return { current: rows };
}

function makeSupabaseClient(
  data: unknown[],
  accessToken: string | null = "token-1",
): SupabaseTranslationClient {
  const query = {
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    then: (
      resolve: (value: { data: unknown[]; error: null }) => unknown,
      reject?: (reason?: unknown) => unknown,
    ) => Promise.resolve({ data, error: null }).then(resolve, reject),
  };

  return {
    from: vi.fn(() => ({
      select: vi.fn(() => query),
    })),
    auth: {
      getSession: vi.fn(async () => ({
        data: {
          session: accessToken ? { access_token: accessToken } : null,
        },
      })),
    },
  };
}

describe("utilsFetchLocalization", () => {
  it("returns source text for a same-language localization without a reference", async () => {
    const sourceContent: SourceContent = {
      owner_id: null,
      lang: "en",
      text: "temporary source",
      ref: null,
    };

    await expect(
      utilsFetchLocalization({
        l10n_lang: "EN",
        sourceContent,
        translationsCache: makeCache(),
      }),
    ).resolves.toEqual({
      text: sourceContent.text,
      l10n_lang: "EN",
      sourceContent,
    });
  });

  it("returns null for a cross-language localization without a reference", async () => {
    const sourceContent: SourceContent = {
      owner_id: null,
      lang: "en",
      text: "temporary source",
      ref: null,
    };

    await expect(
      utilsFetchLocalization({
        l10n_lang: "th",
        sourceContent,
        translationsCache: makeCache(),
      }),
    ).resolves.toBeNull();
  });

  it("returns source text when target language matches source language", async () => {
    const sourceContent = makeDbSourceContent();

    await expect(
      utilsFetchLocalization({
        l10n_lang: "EN",
        sourceContent,
        translationsCache: makeCache(),
      }),
    ).resolves.toEqual({
      text: sourceContent.text,
      l10n_lang: "EN",
      sourceContent,
    });
  });

  it("returns newest matching translation from cache and keeps cache sorted", async () => {
    const sourceContent = makeDbSourceContent(1);
    const older = makeTranslationRow(1, {
      target_text: "older",
      created_at: "2026-01-01T00:00:00.000Z",
    });
    const newer = makeTranslationRow(2, {
      source_text: "source-1",
      target_text: "newer",
      created_at: "2026-01-02T00:00:00.000Z",
      ref: older.ref,
    });
    const cache = makeCache([older, newer]);

    await expect(
      utilsFetchLocalization({
        l10n_lang: "th",
        sourceContent,
        translationsCache: cache,
      }),
    ).resolves.toMatchObject({
      text: "newer",
      translationRow: newer,
    });
    expect(cache.current.map((row) => row.id)).toEqual([2, 1]);
  });

  it("fetches public translations with caller-provided fetch", async () => {
    const sourceContent = makeFileSourceContent("hello");
    const publicTranslation = makeTranslationRow(10, {
      source_text: "hello",
      target_text: "sawasdee",
      owner_id: "public-owner",
      ref: { file: "lingodex" },
    });
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => "",
      json: async () => publicTranslation,
    }));

    await expect(
      utilsFetchLocalization({
        l10n_lang: "th",
        sourceContent,
        translationsCache: makeCache(),
        fetchImpl,
      }),
    ).resolves.toMatchObject({
      text: "sawasdee",
      translationRow: publicTranslation,
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      `${BE_API_PRODUCTION_URL}/api/translate-get-public`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          ref: sourceContent.ref,
          source_lang: "en",
          target_lang: "th",
          file_text: "hello",
        }),
      }),
    );
  });

  it("uses Supabase lookup for db refs and updates cache", async () => {
    const sourceContent = makeDbSourceContent(3);
    const translation = makeTranslationRow(3);
    const cache = makeCache();

    await expect(
      utilsFetchLocalization({
        l10n_lang: "th",
        sourceContent,
        translationsCache: cache,
        supabaseClient: makeSupabaseClient([translation]),
      }),
    ).resolves.toMatchObject({
      text: "target-3",
      translationRow: translation,
    });
    expect(cache.current).toEqual([translation]);
  });

  it("generates owner translations through the backend when cache and Supabase miss", async () => {
    const sourceContent = makeDbSourceContent(4);
    const generatedTranslation = makeTranslationRow(4, {
      target_text: "generated",
    });
    const cache = makeCache();
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => "",
      json: async () => [generatedTranslation],
    }));

    await expect(
      utilsFetchLocalization({
        l10n_lang: "th",
        sourceContent,
        translationsCache: cache,
        supabaseClient: makeSupabaseClient([]),
        fetchImpl,
      }),
    ).resolves.toMatchObject({
      text: "generated",
      translationRow: generatedTranslation,
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      `${BE_API_PRODUCTION_URL}/api/translate`,
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer token-1",
        },
        body: JSON.stringify({
          source_lang: "en",
          target_lang: "th",
          source_texts: ["source-4"],
          refs: [sourceContent.ref],
          options: [],
        }),
      }),
    );
    expect(cache.current).toEqual([generatedTranslation]);
  });

  it("generates a new translation when the db ref only returns stale source text", async () => {
    const sourceContent = makeDbSourceContent(6);
    const staleTranslation = makeTranslationRow(60, {
      source_text: "old source text",
      target_text: "stale translation",
      ref: sourceContent.ref,
    });
    const generatedTranslation = makeTranslationRow(6, {
      target_text: "fresh translation",
    });
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => "",
      json: async () => [generatedTranslation],
    }));

    await expect(
      utilsFetchLocalization({
        l10n_lang: "th",
        sourceContent,
        translationsCache: makeCache(),
        supabaseClient: makeSupabaseClient([staleTranslation]),
        fetchImpl,
      }),
    ).resolves.toMatchObject({
      text: "fresh translation",
      translationRow: generatedTranslation,
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it.each([
    { selection: { useStagingBackend: true }, url: BE_API_STAGING_URL },
    { selection: { backendTarget: "gcloud-run" as const, useStagingBackend: true }, url: BE_API_GCLOUD_RUN_URL },
  ])("uses staging backend for generated owner translations when requested ($url)", async ({ selection, url }) => {
    const sourceContent = makeDbSourceContent(5);
    const generatedTranslation = makeTranslationRow(5);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => "",
      json: async () => [generatedTranslation],
    }));

    await expect(
      utilsFetchLocalization({
        l10n_lang: "th",
        sourceContent,
        translationsCache: makeCache(),
        supabaseClient: makeSupabaseClient([]),
        fetchImpl,
        ...selection,
      }),
    ).resolves.toMatchObject({
      translationRow: generatedTranslation,
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${url}/api/translate`);
  });

  describe("failed public requests", () => {
    function makePublicTranslation(text: string): TranslationRow {
      return makeTranslationRow(20, {
        source_text: text,
        target_text: `${text} (th)`,
        owner_id: "public-owner",
        ref: { file: "lingodex" },
      });
    }

    function okResponse(row: TranslationRow) {
      return { ok: true, status: 200, text: async () => "", json: async () => row };
    }

    const failedResponse = {
      ok: false,
      status: 503,
      text: async () => "unavailable",
      json: async () => ({ error: "unavailable" }),
    };

    it("keeps a failed result cached by default", async () => {
      const sourceContent = makeFileSourceContent("cached failure");
      const fetchImpl = vi.fn()
        .mockResolvedValueOnce(failedResponse)
        .mockResolvedValueOnce(okResponse(makePublicTranslation("cached failure")));
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      const input = { l10n_lang: "th", sourceContent, translationsCache: makeCache(), fetchImpl };

      await expect(utilsFetchLocalization(input)).resolves.toBeNull();
      await expect(utilsFetchLocalization(input)).resolves.toBeNull();
      expect(fetchImpl).toHaveBeenCalledOnce();
      consoleError.mockRestore();
    });

    it("fetches again after an HTTP failure when retryAfterFailure is set", async () => {
      const sourceContent = makeFileSourceContent("retry http failure");
      const translation = makePublicTranslation("retry http failure");
      const fetchImpl = vi.fn()
        .mockResolvedValueOnce(failedResponse)
        .mockResolvedValueOnce(okResponse(translation));
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      const input = {
        l10n_lang: "th",
        sourceContent,
        translationsCache: makeCache(),
        fetchImpl,
        retryAfterFailure: true,
      };

      await expect(utilsFetchLocalization(input)).resolves.toBeNull();
      await expect(utilsFetchLocalization(input)).resolves.toMatchObject({
        text: "retry http failure (th)",
        translationRow: translation,
      });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      consoleError.mockRestore();
    });

    it("fetches again after a network error when retryAfterFailure is set", async () => {
      const sourceContent = makeFileSourceContent("retry network error");
      const translation = makePublicTranslation("retry network error");
      const fetchImpl = vi.fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(okResponse(translation));
      const input = {
        l10n_lang: "th",
        sourceContent,
        translationsCache: makeCache(),
        fetchImpl,
        retryAfterFailure: true,
      };

      await expect(utilsFetchLocalization(input)).rejects.toThrow("Failed to fetch");
      await expect(utilsFetchLocalization(input)).resolves.toMatchObject({
        translationRow: translation,
      });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    });

    it("keeps a successful result cached and shares concurrent requests when retryAfterFailure is set", async () => {
      const sourceContent = makeFileSourceContent("retry success");
      const translation = makePublicTranslation("retry success");
      const fetchImpl = vi.fn(async () => okResponse(translation));
      // A fresh caller cache each time, so only the shared request cache can avoid a refetch.
      const call = () => utilsFetchLocalization({
        l10n_lang: "th",
        sourceContent,
        translationsCache: makeCache(),
        fetchImpl,
        retryAfterFailure: true,
      });

      const [first, second] = await Promise.all([call(), call()]);
      expect(first).toMatchObject({ translationRow: translation });
      expect(second).toBe(first);
      await expect(call()).resolves.toBe(first);
      expect(fetchImpl).toHaveBeenCalledOnce();
    });

    it("shares one failed request between concurrent callers before retrying", async () => {
      const sourceContent = makeFileSourceContent("retry concurrent failure");
      const translation = makePublicTranslation("retry concurrent failure");
      const fetchImpl = vi.fn()
        .mockResolvedValueOnce(failedResponse)
        .mockResolvedValueOnce(okResponse(translation));
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      const call = () => utilsFetchLocalization({
        l10n_lang: "th",
        sourceContent,
        translationsCache: makeCache(),
        fetchImpl,
        retryAfterFailure: true,
      });

      await expect(Promise.all([call(), call()])).resolves.toEqual([null, null]);
      expect(fetchImpl).toHaveBeenCalledOnce();
      await expect(call()).resolves.toMatchObject({ translationRow: translation });
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      consoleError.mockRestore();
    });

    it("lets invalidateFetchLocalizationCache clear a cached failure", async () => {
      const sourceContent = makeFileSourceContent("invalidate failure");
      const translation = makePublicTranslation("invalidate failure");
      const fetchImpl = vi.fn()
        .mockResolvedValueOnce(failedResponse)
        .mockResolvedValueOnce(okResponse(translation));
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      const input = { l10n_lang: "th", sourceContent, translationsCache: makeCache(), fetchImpl };

      await expect(utilsFetchLocalization(input)).resolves.toBeNull();
      invalidateFetchLocalizationCache({ l10n_lang: "th", sourceContent });
      await expect(utilsFetchLocalization(input)).resolves.toMatchObject({ translationRow: translation });
      consoleError.mockRestore();
    });
  });
});
