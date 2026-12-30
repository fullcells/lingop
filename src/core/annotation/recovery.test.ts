import { afterEach, describe, expect, it, vi } from "vitest";
import { createLingoDataClient } from "../lingo-data-client.js";
import { annotationErrorFromResponse, AnnotationRequestError, callAnnotate_storedForOwner } from "./index.js";
import { utilsFetchAnnotation } from "./fetch-annotation.js";
import type { AnnotatedText } from "./types.js";

const ref = { db: { table: "custom_sources", column: "text", id: 7 } };
const shared = { file: "lingodex" as const };
const localization = {
  text: "hello", l10n_lang: "en",
  sourceContent: { lang: "en", text: "hello", owner_id: "fixture", ref },
};
const value: AnnotatedText = {
  lang: "en", lang_text: "hello", ref, owner_id: "fixture",
  tokens: [{ text: "hello", isWord: 1, gloss: "hi" }],
  containsGloss: true, containsPhonetics: false,
};
const stored = {
  id: 3, lang: "en", lang_text: "hello", ref, owner_id: "fixture",
  lang_tokens: { texts: ["hello"], isWordList: [1] },
  lang_gloss: ["hi"], lang_phonetics_2: null,
};
const strict = { throwOnError: true };
const input = { lang: "en", items: [{ id: 3, lang_text: "hello" }] };
function client() {
  return createLingoDataClient({
    supabaseClient: {
      auth: { getSession: async () => ({ data: { session: { access_token: "test" } } }) },
      from: vi.fn(() => { throw Error("unexpected database call"); }),
    },
  });
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("annotation recovery", () => {
  it.each([
    [401, undefined, "ANNOTATION_ACCESS"], [403, undefined, "ANNOTATION_ACCESS"],
    [409, undefined, "ANNOTATION_CONFLICT"], [429, undefined, "ANNOTATION_RATE_LIMITED"],
    [503, "ANNOTATION_UNAVAILABLE", "ANNOTATION_UNAVAILABLE"],
    [503, "ANNOTATION_SAVE_UNCONFIRMED", "ANNOTATION_SAVE_UNCONFIRMED"],
    [502, undefined, "ANNOTATION_SAVE_UNCONFIRMED"],
    [400, undefined, "ANNOTATION_INVALID"],
  ] as const)("exposes stable errors for HTTP %i and %s", async (status, code, expected) => {
    const error = await annotationErrorFromResponse(Response.json({ code, error: "private detail" }, { status }));
    expect(error).toBeInstanceOf(AnnotationRequestError);
    expect(error).toMatchObject({ code: expected, status });
    expect(error.message).not.toContain("private detail");
  });

  it("preserves nullable calls and lets the editor opt into conflicts without sending options", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.fn(async (_url: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body))).toEqual(input);
      return Response.json({ error: "changed" }, { status: 409 });
    });
    vi.stubGlobal("fetch", send);
    const editor = client();
    await expect(editor.reAnnotateWithExistingData(input)).resolves.toBeNull();
    await expect(editor.reAnnotateWithExistingData(input, strict)).rejects.toMatchObject({ code: "ANNOTATION_CONFLICT" });
    expect(send).toHaveBeenCalledTimes(2);
    expect(editor.annotationsByLangNTextCache.current).toEqual({});
  });

  it("does not cache any of a partial, mismatched or ambiguous replacement", async () => {
    const editor = client();
    const batch = { lang: "en", items: [...input.items, { id: 4, lang_text: "world" }] };
    const second = { ...stored, id: 4, lang_text: "world", lang_tokens: { texts: ["world"], isWordList: [1] } };
    const send = vi.fn()
      .mockRejectedValueOnce(Error("network after commit"))
      .mockResolvedValueOnce(Response.json([stored]))
      .mockResolvedValueOnce(Response.json([stored,stored]))
      .mockResolvedValueOnce(Response.json([stored,{ ...second, lang_text: "mismatch" }]))
      .mockResolvedValueOnce(Response.json([stored,{ ...second, preview: true }]))
      .mockResolvedValueOnce(Response.json([second,stored]));
    vi.stubGlobal("fetch", send);
    for (let attempt = 1; attempt <= 5; attempt++) {
      await expect(editor.reAnnotateWithExistingData(batch, strict)).rejects.toMatchObject({ code: "ANNOTATION_SAVE_UNCONFIRMED" });
      expect(editor.annotationsByLangNTextCache.current).toEqual({});
      expect(send).toHaveBeenCalledTimes(attempt);
    }
    await expect(editor.reAnnotateWithExistingData(batch, strict)).resolves.toEqual([second,stored]);
    expect(editor.annotationsByLangNTextCache.current.en?.hello).toEqual([value]);
  });

  it("shares the request across strict and legacy callers, without replaying an uncertain regeneration", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.fn(async () => Response.json({ code: "ANNOTATION_SAVE_UNCONFIRMED" }, { status: 503 }));
    vi.stubGlobal("fetch", send);
    const editor = client();
    editor.annotationsByLangNTextCache.current.en = { hello: [value] };
    await Promise.all([
      expect(editor.reGenOwnerAnnotation({ localization })).resolves.toBeNull(),
      expect(editor.reGenOwnerAnnotation({ localization }, strict)).rejects.toMatchObject({ code: "ANNOTATION_SAVE_UNCONFIRMED" }),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(editor.annotationsByLangNTextCache.current.en.hello).toEqual([value]);
  });

  it("does not report an earlier committed chunk as failed or submit a later chunk", async () => {
    const send = vi.fn(async (_url: string, init: { body: string }) => {
      const { texts } = JSON.parse(init.body) as { texts: string[] };
      if (texts[0] === "10") return Response.json({}, { status: 409 });
      return Response.json({ regenerated: true, annotatedTexts: texts.map(lang_text => ({ ...value, lang_text })) });
    });
    const outcomes = await Promise.allSettled(Array.from({ length: 21 }, (_, i) =>
      callAnnotate_storedForOwner({ lang: "en", text: String(i), ref, accessToken: "test", regenerate: true, fetchImpl: send }),
    ));
    expect(send).toHaveBeenCalledTimes(2);
    expect(outcomes.slice(0,10).every(item => item.status === "fulfilled")).toBe(true);
    expect(outcomes[10]).toMatchObject({ status: "rejected", reason: { code: "ANNOTATION_CONFLICT" } });
    expect(outcomes[20]).toMatchObject({ status: "rejected", reason: { code: "ANNOTATION_UNAVAILABLE" } });
  });

  it("only retries explicit temporary failures and never reuses a preview", async () => {
    const publicValue = { ...value, ref: shared };
    const send = vi.fn()
      .mockResolvedValueOnce(Response.json({ code: "ANNOTATION_UNAVAILABLE" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json([{ ...publicValue, preview: true }]))
      .mockResolvedValueOnce(Response.json([publicValue]));
    const args = {
      localization: { ...localization, sourceContent: { ...localization.sourceContent, ref: shared } },
      annotationsByLangNTextCache: { current: {} }, fetchImpl: send,
    };
    await expect(utilsFetchAnnotation(args, strict)).resolves.toMatchObject({ preview: true });
    expect(args.annotationsByLangNTextCache.current).toEqual({});
    await expect(utilsFetchAnnotation(args, strict)).resolves.toEqual(publicValue);
    await expect(utilsFetchAnnotation(args, strict)).resolves.toEqual(publicValue);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("surfaces an uncertain public save once and allows a subsequent fresh lookup", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.fn()
      .mockResolvedValueOnce(new Response("proxy error", { status: 502 }))
      .mockResolvedValueOnce(Response.json([{ ...value, ref: shared }]));
    vi.stubGlobal("fetch", send);
    const consumer = client();
    const request = { localization: { ...localization, sourceContent: { ...localization.sourceContent, ref: shared } } };
    await Promise.all([
      expect(consumer.fetchAnnotation(request)).resolves.toBeNull(),
      expect(consumer.fetchAnnotation(request, strict)).rejects.toMatchObject({ code: "ANNOTATION_SAVE_UNCONFIRMED" }),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    await expect(consumer.fetchAnnotation(request, strict)).resolves.toMatchObject({ lang_text: "hello" });
    expect(send).toHaveBeenCalledTimes(2);
  });
});
