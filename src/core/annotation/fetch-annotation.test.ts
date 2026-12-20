import { describe, expect, it, vi } from "vitest";

import {
  fetchAnnotationsBatch,
  type FetchAnnotationFetch,
  type SupabaseAnnotationClient,
} from "./fetch-annotation.js";
import type { SupabaseQueryLike, SupabaseQueryResult } from "../supabase.js";
import type { AnnotatedText, AnnotationEntry } from "./types.js";
import type { Localization } from "../misc.js";
import { BE_API_PRODUCTION_URL } from "../backend-api.js";

type SupabaseAnnotationQuery = SupabaseQueryLike;
type SupabaseAnnotationQueryResult = SupabaseQueryResult;

function makeLocalization(overrides: Partial<Localization> = {}): Localization {
  return {
    text: "hello",
    l10n_lang: "en",
    sourceContent: {
      owner_id: null,
      lang: "en",
      text: "hello",
      ref: { db: { table: "custom_sources", column: "text", id: 1 } },
    },
    ...overrides,
  };
}

function makeAnnotatedText(text: string, ref: unknown): AnnotatedText {
  return {
    lang: "en",
    lang_text: text,
    tokens: [{ text, isWord: 1 }],
    containsGloss: false,
    containsPhonetics: false,
    ref,
    owner_id: null,
  };
}

function makeAnnotationEntry(text: string, ref: unknown): AnnotationEntry {
  return {
    lang: "en",
    lang_text: text,
    lang_tokens: {
      texts: [text],
      isWordList: [1],
    },
    ref,
    owner_id: null,
  };
}

function makeSupabaseClient(
  data: AnnotationEntry[],
  eqCalls: Array<[string, unknown]> = [],
): SupabaseAnnotationClient {
  const result: SupabaseAnnotationQueryResult = { data, error: null };

  return {
    from: vi.fn(() => ({
      select: vi.fn(() => {
        const query: SupabaseAnnotationQuery = {
          eq: vi.fn((column: string, value: unknown) => {
            eqCalls.push([column, value]);
            return query;
          }),
          then: (onfulfilled, onrejected) =>
            Promise.resolve(result).then(onfulfilled, onrejected),
        };
        return query;
      }),
    })),
  };
}

describe("fetchAnnotationsBatch", () => {
  it("keeps Thai readings scoped to the lesson, including a cached unresolved word", async () => {
    const text = "ชุดเดรส";
    const ref = { db: { table: "translations", column: "target_text", id: 123 } };
    const lesson = { ...makeAnnotatedText(text, ref), lang: "th" };
    const reviewed = { ...lesson, ref: { file: "WORDS" }, containsPhonetics: true,
      tokens: [{ text, isWord: 1, phoneticToken: [[text, "reviewed"]] }] } satisfies AnnotatedText;
    const fetchImpl = vi.fn<FetchAnnotationFetch>(async () => ({
      ok: true, status: 200, text: async () => "", json: async () => [lesson],
    }));
    const request = {
      localization: makeLocalization({
        text, l10n_lang: "th", translationRow: { id: 123 },
        sourceContent: { owner_id: null, lang: "en", text: "dress", ref: { file: "lingodex" } },
      }),
      annotationsByLangNTextCache: { current: { th: { [text]: [reviewed] } } },
      fetchImpl,
    };
    for (let i = 0; i < 2; i++) {
      expect(await fetchAnnotationsBatch({ items: [request] })).toEqual([lesson]);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(request.annotationsByLangNTextCache.current.th[text]).toEqual([reviewed, lesson]);
  });

  it("reads one's own Thai rows through the batched backend and caches the resulting readings", async () => {
    const ref = { db: { table: "custom_sources", column: "text", id: 1 } };
    const from = vi.fn();
    const supabaseClient = { from, auth: { getSession: async () => ({
      data: { session: { user: { id: "owner" }, access_token: "fixture" } },
    }) } };
    const annotations = ["ไทย", "ห้อง"].map((text): AnnotatedText => ({
      ...makeAnnotatedText(text, ref), lang: "th", owner_id: "owner", containsPhonetics: true,
      tokens: [{ text, isWord: 1, phoneticToken: [[text, "supplied"]] }],
    }));
    const annotateFetchImpl = vi.fn<FetchAnnotationFetch>(async () => ({
      ok: true, status: 200, text: async () => "",
      json: async () => ({ langHasPhonetics: true, annotatedTexts: annotations }),
    }));
    const items = annotations.map(({ lang_text: text }) => ({
      localization: makeLocalization({ text, l10n_lang: "th",
        sourceContent: { owner_id: "owner", lang: "th", text, ref } }),
      annotationsByLangNTextCache: { current: {} }, supabaseClient, annotateFetchImpl,
    }));
    expect(await fetchAnnotationsBatch({ items })).toEqual(annotations);
    expect(await fetchAnnotationsBatch({ items })).toEqual(annotations);
    expect(from).not.toHaveBeenCalled();
    expect(annotateFetchImpl).toHaveBeenCalledTimes(1);
  });

  it("returns a matching annotation from caller cache", async () => {
    const ref = { db: { table: "custom_sources", column: "text", id: 1 } };
    const cachedText = makeAnnotatedText("hello", ref);

    const results = await fetchAnnotationsBatch({
      items: [
        {
          localization: makeLocalization(),
          annotationsByLangNTextCache: {
            current: {
              en: {
                hello: [cachedText],
              },
            },
          },
        },
      ],
    });

    expect(results).toEqual([cachedText]);
  });

  it("uses the public annotation endpoint for public source content", async () => {
    const ref = { file: "lingodex" as const };
    const publicText = makeAnnotatedText("hello", ref);
    const fetchImpl = vi.fn<FetchAnnotationFetch>(async () => ({
      ok: true,
      status: 200,
      text: async () => "",
      json: async () => [publicText],
    }));

    const results = await fetchAnnotationsBatch({
      items: [
        {
          localization: makeLocalization({
            sourceContent: {
              owner_id: null,
              lang: "en",
              text: "hello",
              ref,
            },
          }),
          annotationsByLangNTextCache: { current: {} },
          fetchImpl,
        },
      ],
    });

    expect(results).toEqual([publicText]);
    expect(fetchImpl).toHaveBeenCalledWith(
      `${BE_API_PRODUCTION_URL}/api/annotate-get-public`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          lang: "en",
          ref,
          file_texts: ["hello"],
        }),
      }),
    );
  });

  it("uses a caller-provided Supabase client for annotation table lookup", async () => {
    const ref = { db: { table: "custom_sources", column: "text", id: 1 } };
    const entry = makeAnnotationEntry("hello", ref);
    const eqCalls: Array<[string, unknown]> = [];

    const results = await fetchAnnotationsBatch({
      items: [
        {
          localization: makeLocalization(),
          annotationsByLangNTextCache: { current: {} },
          supabaseClient: makeSupabaseClient([entry], eqCalls),
        },
      ],
    });

    expect(results).toEqual([makeAnnotatedText("hello", ref)]);
    expect(eqCalls).toContainEqual(["lang_text", "hello"]);
  });

  it("ignores stale Supabase annotations whose text no longer matches", async () => {
    const ref = { db: { table: "custom_sources", column: "text", id: 1 } };
    const staleEntry = makeAnnotationEntry("old hello", ref);

    const results = await fetchAnnotationsBatch({
      items: [
        {
          localization: makeLocalization(),
          annotationsByLangNTextCache: { current: {} },
          // Defensively verify returned rows too, in case a client or endpoint
          // does not apply the lang_text filter as expected.
          supabaseClient: makeSupabaseClient([staleEntry]),
        },
      ],
    });

    expect(results).toEqual([null]);
  });

  it("matches public annotation responses by text instead of array position", async () => {
    const ref = { file: "lingodex" as const };
    const hello = makeAnnotatedText("hello", ref);
    const goodbye = makeAnnotatedText("goodbye", ref);
    const fetchImpl = vi.fn<FetchAnnotationFetch>(async () => ({
      ok: true,
      status: 200,
      text: async () => "",
      json: async () => [goodbye, hello],
    }));

    const results = await fetchAnnotationsBatch({
      items: [
        {
          localization: makeLocalization({
            sourceContent: {
              owner_id: null,
              lang: "en",
              text: "hello",
              ref,
            },
          }),
          annotationsByLangNTextCache: { current: {} },
          fetchImpl,
        },
        {
          localization: makeLocalization({
            text: "goodbye",
            sourceContent: {
              owner_id: null,
              lang: "en",
              text: "goodbye",
              ref,
            },
          }),
          annotationsByLangNTextCache: { current: {} },
          fetchImpl,
        },
      ],
    });

    expect(results).toEqual([hello, goodbye]);
  });

  it("looks up translated segment annotations with preserved segment coordinates", async () => {
    const ref = {
      db: {
        table: "translations",
        column: "target_text",
        id: 123,
        line_idx: 4,
        seg_idx: 1,
      },
    };
    const entry = makeAnnotationEntry("สวัสดี", ref);
    const eqCalls: Array<[string, unknown]> = [];

    const results = await fetchAnnotationsBatch({
      items: [
        {
          localization: makeLocalization({
            text: "สวัสดี",
            l10n_lang: "th",
            translationRow: { id: 123 },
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
          }),
          annotationsByLangNTextCache: { current: {} },
          supabaseClient: makeSupabaseClient([entry], eqCalls),
        },
      ],
    });

    expect(results).toEqual([makeAnnotatedText("สวัสดี", ref)]);
    expect(eqCalls).toContainEqual(["ref", JSON.stringify(ref)]);
  });
});
