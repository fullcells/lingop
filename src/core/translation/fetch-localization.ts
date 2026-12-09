import type { BackendTarget } from "../backend-api.js";
import {
  ilike,
  isReferenceDB,
  isReferenceFile,
  isSourceContentDefinitelyPublic,
  type Localization,
  type SourceContent,
} from "../misc.js";
import callTranslate_storeForOwner from "./api-client.js";
import callSBSelectTranslationsByRef from "./select-translations-by-ref.js";
import type {
  SupabaseTranslationClient,
  TranslationRow,
} from "./types.js";
import { isTranslationRow } from "./validators.js";
import { getBEApiBaseUrl } from "../backend-api.js";
import { asSupabaseRuntimeClient, type SupabaseRuntimeClient } from "../supabase.js";

const TRANSLATION_COLUMNS =
  "id, source_lang, source_text, target_lang, target_text, owner_id, created_at, translator, ref";

export type TranslationCache = TranslationRow[];

export type TranslationCacheRef = {
  current: TranslationRow[];
};

export type FetchLocalizationFetchResponse = {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
  json: () => Promise<unknown>;
};

export type FetchLocalizationFetch = (
  input: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
  },
) => Promise<FetchLocalizationFetchResponse>;

export type FetchLocalizationInput = {
  l10n_lang: string;
  sourceContent: SourceContent;
  // FUTURE Cleanup: remove isPublic from fetchLocalization, similarly to fetchAnnotation.
  isPublic?: boolean;
  translationsCache: TranslationCacheRef;
  supabaseClient?: SupabaseTranslationClient;
  fetchImpl?: FetchLocalizationFetch;
  backendTarget?: BackendTarget | undefined;
  useStagingBackend?: boolean | undefined;
  /**
   * When true, a request that resolves to null or rejects is dropped from the shared
   * request cache once it settles, so the next call for the same content fetches again.
   * By default every result, failures included, is kept for the runtime's lifetime.
   * Concurrent calls still share one request either way.
   */
  retryAfterFailure?: boolean | undefined;
};

const inflightFetchLocalizationRequests = new Map<string, Promise<Localization | null>>();

export function getFetchLocalizationCacheKey({
  l10n_lang,
  sourceContent,
  backendTarget,
  useStagingBackend,
}: Pick<FetchLocalizationInput, "l10n_lang" | "sourceContent" | "backendTarget" | "useStagingBackend">): string {
  return [
    getBEApiBaseUrl({ backendTarget, useStagingBackend }),
    l10n_lang,
    sourceContent.lang,
    sourceContent.text,
    JSON.stringify(sourceContent.ref),
  ].join("|");
}

export function invalidateFetchLocalizationCache({
  l10n_lang,
  sourceContent,
  backendTarget,
  useStagingBackend,
}: Pick<FetchLocalizationInput, "l10n_lang" | "sourceContent" | "backendTarget" | "useStagingBackend">): void {
  // Existing callers invalidate shared database content across every backend.
  // An explicit selection can narrow the invalidation to one target.
  const targets: BackendTarget[] = backendTarget !== undefined
    ? [backendTarget]
    : useStagingBackend !== undefined
      ? [useStagingBackend ? "staging" : "production"]
      : ["production", "staging", "gcloud-run"];
  for (const target of targets) {
    inflightFetchLocalizationRequests.delete(getFetchLocalizationCacheKey({
      l10n_lang, sourceContent, backendTarget: target,
    }));
  }
}

function getFetch(fetchImpl: FetchLocalizationFetch | undefined): FetchLocalizationFetch {
  if (fetchImpl) return fetchImpl;

  if (!globalThis.fetch) {
    throw new Error("A fetch implementation is required to fetch public localizations.");
  }

  return globalThis.fetch.bind(globalThis) as FetchLocalizationFetch;
}

async function readFailedResponse(res: FetchLocalizationFetchResponse): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    try {
      return await res.text();
    } catch {
      return "(could not read response body)";
    }
  }
}

function translationMatchesSource({
  translation,
  sourceContent,
  target_lang,
  isRefDbId,
  isRefFile,
}: {
  translation: TranslationRow;
  sourceContent: SourceContent;
  target_lang: string;
  isRefDbId: boolean;
  isRefFile: boolean;
}): boolean {
  const { lang: source_lang, text: source_text, ref, owner_id } = sourceContent;

  if (translation.source_lang !== source_lang) return false;
  if (translation.target_lang !== target_lang) return false;
  if (translation.owner_id !== owner_id) return false;
  if (translation.source_text !== source_text) return false;

  if (isRefFile && !translation.ref?.file) return false;

  if (isRefDbId) {
    const translationRef = translation.ref?.db;
    const sourceRef = isReferenceDB(ref) ? ref.db : undefined;

    if (
      translationRef?.id !== sourceRef?.id ||
      translationRef?.column !== sourceRef?.column ||
      translationRef?.table !== sourceRef?.table
    ) {
      return false;
    }
  }

  return true;
}

function sortNewestTranslationsFirst(rows: TranslationRow[]): TranslationRow[] {
  return [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

async function fetchPublicTranslation({
  sourceContent,
  target_lang,
  fetchImpl,
  backendTarget,
  useStagingBackend,
}: {
  sourceContent: SourceContent;
  target_lang: string;
  fetchImpl?: FetchLocalizationFetch | undefined;
  backendTarget?: BackendTarget | undefined;
  useStagingBackend?: boolean | undefined;
}): Promise<TranslationRow | null> {
  const requestFetch = getFetch(fetchImpl);
  const { lang: source_lang, text: source_text, ref } = sourceContent;

  const res = await requestFetch(
    `${getBEApiBaseUrl({
      backendTarget,
      useStagingBackend: useStagingBackend ?? false,
    })}/api/translate-get-public`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ref,
        source_lang,
        target_lang,
        file_text: source_text,
      }),
    },
  );

  if (!res.ok) {
    console.error(
      `Lingoprocessor /translate-get-public failed. HTTP ${res.status} - Data: ${JSON.stringify(
        await readFailedResponse(res),
      )}`,
    );
    return null;
  }

  const publicTranslation = await res.json();
  if (!isTranslationRow(publicTranslation)) {
    console.error("Invalid public translation row:", publicTranslation);
    return null;
  }

  return publicTranslation;
}

async function fetchFileRefTranslations({
  supabaseClient,
  sourceContent,
  target_lang,
}: {
  supabaseClient: SupabaseRuntimeClient;
  sourceContent: SourceContent;
  target_lang: string;
}): Promise<TranslationRow[] | null> {
  const { owner_id, lang: source_lang, text: source_text, ref } = sourceContent;
  const { data, error } = await supabaseClient
    .from("translations")
    .select(TRANSLATION_COLUMNS)
    .eq("owner_id", owner_id)
    .eq("source_lang", source_lang)
    .eq("target_lang", target_lang)
    .eq("ref", JSON.stringify(ref))
    .eq("source_text", source_text);

  if (error) {
    console.error("Error getting sb data where isRefFile:", error, "SourceContent:", sourceContent);
    return null;
  }

  return data?.filter(isTranslationRow) ?? [];
}

async function getAccessToken({
  supabaseClient,
}: {
  supabaseClient?: SupabaseTranslationClient | undefined;
}): Promise<string | null> {
  const session = await asSupabaseRuntimeClient(supabaseClient)?.auth?.getSession?.();
  return session?.data.session?.access_token ?? null;
}

async function _fetchLocalization2({
  l10n_lang,
  sourceContent,
  isPublic = false,
  translationsCache,
  supabaseClient,
  fetchImpl,
  backendTarget,
  useStagingBackend,
}: FetchLocalizationInput): Promise<Localization | null> {
  const runtimeSupabaseClient = asSupabaseRuntimeClient(supabaseClient);
  const { lang: source_lang, text: source_text, ref, owner_id } = sourceContent;
  const target_lang = l10n_lang;
  const sourceContentIsPublic = isPublic || isSourceContentDefinitelyPublic(sourceContent);

  // 0. If target language matches source language, no translation is needed.
  if (ilike(sourceContent.lang, l10n_lang)) {
    return { text: sourceContent.text, l10n_lang, sourceContent };
  }

  // 1. Check ref validity.
  const dbRef = isReferenceDB(ref) && ref.db.id && ref.db.table && ref.db.column
    ? ref
    : null;
  const fileRef = isReferenceFile(ref) && ref.file ? ref : null;
  const isRefDbId = dbRef !== null;
  const isRefFile = fileRef !== null;

  if (!isRefDbId && !isRefFile) {
    console.warn("No valid ref found in sourceContent", sourceContent);
    return null;
  }

  // A. Check caller-owned translation cache.
  let translations = translationsCache.current.filter((translation) =>
    translationMatchesSource({
      translation,
      sourceContent,
      target_lang,
      isRefDbId,
      isRefFile,
    }),
  );

  // B. Generate public translation if this is known public content.
  if (translations.length === 0 && sourceContentIsPublic) {
    const publicTranslation = await fetchPublicTranslation({
      sourceContent,
      target_lang,
      ...(fetchImpl ? { fetchImpl } : {}),
      ...(backendTarget === undefined ? {} : { backendTarget }),
      ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
    });
    if (publicTranslation) translations.push(publicTranslation);
  }

  // C. Check Supabase. This currently covers RefDbId and RefFile lookups.
  if (translations.length === 0) {
    if (!runtimeSupabaseClient) {
      console.error("utilsFetchLocalization requires a Supabase client for translation lookup.");
      return null;
    }

    // TODO: merge db and file approaches, using public-data-host for owner_id where isRefFile.
    if (dbRef) {
      const { db } = dbRef;
      const { data, error } = await callSBSelectTranslationsByRef({
        supabaseClient: runtimeSupabaseClient,
        owner_id,
        source_lang,
        source_text,
        target_lang,
        db_table: db.table,
        db_column: db.column,
        dbIds: [db.id],
      });

      if (error) {
        console.error("Error getting sb data via callSBSelectTranslationsByRef:", error);
        return null;
      }

      translations = (data ?? []).filter((translation) =>
        translationMatchesSource({
          translation,
          sourceContent,
          target_lang,
          isRefDbId,
          isRefFile,
        }),
      );
    }

    if (isRefFile) {
      const fileRefTranslations = await fetchFileRefTranslations({
        supabaseClient: runtimeSupabaseClient,
        sourceContent,
        target_lang,
      });

      if (!fileRefTranslations) return null;
      translations = fileRefTranslations;
    }
  }

  // D. If owner_id is provided and content is not public, call the backend to
  // generate translation. The backend call should automatically debit user
  // credits and fail if the user does not have enough credits.
  if (translations.length === 0 && owner_id && !sourceContentIsPublic) {
    const accessToken = await getAccessToken({ supabaseClient });
    if (!accessToken) {
      console.error("utilsFetchLocalization requires an access token to generate owner translations.");
      return null;
    }

    try {
      translations = await callTranslate_storeForOwner({
        source_lang,
        source_text,
        target_lang,
        ref,
        accessToken,
        ...(fetchImpl ? { fetchImpl } : {}),
        ...(backendTarget === undefined ? {} : { backendTarget }),
        ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
      });
    } catch (error) {
      console.error("callTranslate_storeForOwner failed", error);
      return null;
    }
  }

  // 2. Output and cache newest translation.
  if (translations.length === 0) return null;

  translations = sortNewestTranslationsFirst(translations);
  translationsCache.current = sortNewestTranslationsFirst([
    ...translationsCache.current,
    ...translations.filter(
      (row) => !translationsCache.current.some((cached) => cached.id === row.id),
    ),
  ]);

  const newestTranslation = translations[0];
  if (!newestTranslation) return null;

  return {
    text: newestTranslation.target_text,
    l10n_lang,
    sourceContent,
    translationRow: newestTranslation,
  };
}

export default async function utilsFetchLocalization(
  input: FetchLocalizationInput,
): Promise<Localization | null> {
  // TEMP in-flight requests wrapper, until translations/localizations can be
  // properly abstracted to utils.
  const key = getFetchLocalizationCacheKey(input);

  let request = inflightFetchLocalizationRequests.get(key);
  if (!request) {
    request = _fetchLocalization2(input);
    inflightFetchLocalizationRequests.set(key, request);
  }

  // By default keep this promise cached for the tab/runtime lifetime, matching legacy
  // behavior, even when it failed.
  if (!input.retryAfterFailure) return request;

  let localization: Localization | null = null;
  try {
    localization = await request;
    return localization;
  } finally {
    // A failed public request (HTTP error, network error or invalid row) resolves to null
    // or rejects. Forget it so the next call can recover, unless it was already replaced.
    if (localization === null && inflightFetchLocalizationRequests.get(key) === request) {
      inflightFetchLocalizationRequests.delete(key);
    }
  }
}
