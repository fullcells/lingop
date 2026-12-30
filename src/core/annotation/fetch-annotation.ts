import { AnnotationRequestError, annotationFailure, requestAnnotationJson, type AnnotationRequestOptions } from "./errors.js";
import { isAnnotatedText } from "./validation.js";
import type { BackendTarget } from "../backend-api.js";
import {
  contentRefFromLocalization,
  isJsonDeepEqual,
  isLocalizationDefinitelyFromPublicSource,
  type ContentReference,
  type Localization,
} from "../misc.js";
import callAnnotate_storedForOwner, { type AnnotateFetch } from "./api-client.js";
import { annotationColumns, convertAnnotatedEntryToAText } from "./converters.js";
import type { AnnotatedText, AnnotationEntry, AnnotationStorageFormat } from "./types.js";
import { getBEApiBaseUrl } from "../backend-api.js";
import { asSupabaseRuntimeClient, type SupabaseClientLike } from "../supabase.js";

const MAX_ANNOTATION_BATCH_SIZE = 10;
const ANNOTATION_BATCH_WINDOW_MS = 20;
const MAX_CONCURRENT_ANNOTATION_FETCHES = 2;

export type AnnotationCache = Record<string, Record<string, AnnotatedText[]>>;

export type AnnotationCacheRef = {
  current: AnnotationCache;
};

export type SupabaseAnnotationClient = SupabaseClientLike;

export type FetchAnnotationFetchResponse = {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
  json: () => Promise<unknown>;
};

export type FetchAnnotationFetch = (
  input: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
  },
) => Promise<FetchAnnotationFetchResponse>;

export type FetchAnnotationInput = {
  annotationReadFormat?: AnnotationStorageFormat | undefined;
  localization: Localization;
  annotationsByLangNTextCache: AnnotationCacheRef;
  supabaseClient?: SupabaseAnnotationClient;
  accessToken?: string;
  getAccessToken?: () => Promise<string | null | undefined>;
  fetchImpl?: FetchAnnotationFetch;
  annotateFetchImpl?: AnnotateFetch;
  backendTarget?: BackendTarget | undefined;
  useStagingBackend?: boolean | undefined;
};

type FetchAnnotationBatchItem = {
  annotationReadFormat?: AnnotationStorageFormat | undefined;
  localization: Localization;
  annotationsByLangNTextCache: AnnotationCacheRef;
  supabaseClient?: SupabaseAnnotationClient | undefined;
  accessToken?: string | undefined;
  getAccessToken?: (() => Promise<string | null | undefined>) | undefined;
  fetchImpl?: FetchAnnotationFetch | undefined;
  annotateFetchImpl?: AnnotateFetch | undefined;
  backendTarget?: BackendTarget | undefined;
  useStagingBackend?: boolean | undefined;
};

type QueuedFetchAnnotationRequest = FetchAnnotationBatchItem & {
  key: string;
  resolve: (value: AnnotatedText | null) => void;
  reject: (reason?: unknown) => void;
};

type AnnotationFetchState = FetchAnnotationBatchItem & {
  lang: string;
  text: string;
  ref: ContentReference | null;
  belongsToPublicSuperAdmin: boolean;
  output: AnnotatedText | null;
  fromCache: boolean;
  failure: AnnotationRequestError | null;
};

const queuedFetchAnnotationRequests: QueuedFetchAnnotationRequest[] = [];
// A cache belongs to one client. Never coalesce an owner lookup across clients.
const inflightByCache = new WeakMap<AnnotationCacheRef, Map<string, Promise<AnnotatedText | null>>>();
let queueFlushScheduled = false;
let activeAnnotationFetches = 0;

function keyFromLocalization(localization: Localization): string {
  return [
    localization.l10n_lang,
    localization.text,
    JSON.stringify(contentRefFromLocalization(localization)),
    JSON.stringify(localization.sourceContent),
  ].join("|");
}

function annotationTextMatchesState(
  annotatedText: AnnotatedText | null | undefined,
  state: AnnotationFetchState,
): annotatedText is AnnotatedText {
  return annotatedText?.lang_text === state.text;
}

function getFetch(fetchImpl: FetchAnnotationFetch | undefined): FetchAnnotationFetch {
  if (fetchImpl) return fetchImpl;

  if (!globalThis.fetch) {
    throw new Error("A fetch implementation is required to call annotation APIs.");
  }

  return globalThis.fetch.bind(globalThis) as FetchAnnotationFetch;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Public lookups can generate and save a missing annotation. Only replay
// responses the processor explicitly identified as safe to retry.
async function fetchPublicAnnotations(send: () => Promise<FetchAnnotationFetchResponse>) {
  try {
    return await requestAnnotationJson(send);
  } catch (error) {
    if (!(error instanceof AnnotationRequestError) || error.code !== "ANNOTATION_UNAVAILABLE") throw error;
    await sleep(250);
    return requestAnnotationJson(send);
  }
}

function scheduleAnnotationQueueFlush(): void {
  if (queueFlushScheduled) return;
  queueFlushScheduled = true;
  setTimeout(() => {
    queueFlushScheduled = false;
    flushAnnotationQueue();
  }, ANNOTATION_BATCH_WINDOW_MS);
}

function flushAnnotationQueue(): void {
  while (
    activeAnnotationFetches < MAX_CONCURRENT_ANNOTATION_FETCHES &&
    queuedFetchAnnotationRequests.length > 0
  ) {
    const batch = queuedFetchAnnotationRequests.splice(0, MAX_ANNOTATION_BATCH_SIZE);

    if (queuedFetchAnnotationRequests.length > 20) {
      console.log(
        `(Remaining>20 Msg:) [fetchAnnotation queue] flushing batch size=${batch.length}, remaining=${queuedFetchAnnotationRequests.length}, active=${activeAnnotationFetches + 1}`,
      );
    }

    activeAnnotationFetches++;
    void processAnnotationBatch(batch);
  }
}

async function processAnnotationBatch(
  batch: QueuedFetchAnnotationRequest[],
): Promise<void> {
  try {
    const states = await fetchAnnotationStates(batch);
    batch.forEach((request, index) => {
      const state = states[index];
      if (state?.failure) request.reject(state.failure);
      else request.resolve(state?.output ?? null);
    });
  } catch (error) {
    batch.forEach((request) => request.reject(error));
  } finally {
    activeAnnotationFetches--;
    if (queuedFetchAnnotationRequests.length > 0) {
      scheduleAnnotationQueueFlush();
    }
  }
}

async function fetchAnnotationDataForState(
  state: AnnotationFetchState,
): Promise<AnnotationEntry[]> {
  const runtimeSupabaseClient = asSupabaseRuntimeClient(state.supabaseClient);
  if (!runtimeSupabaseClient) return [];

  let data: unknown[] | null | undefined;
  let finalError: unknown;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const query = runtimeSupabaseClient
      .from("annotations")
      .select(annotationColumns(state.annotationReadFormat))
      .eq("lang", state.lang)
      .eq("ref", JSON.stringify(state.ref))
      .eq("lang_text", state.text);

    const result = await query;
    if (!result.error) {
      data = result.data;
      finalError = undefined;
      break;
    }

    finalError = result.error;
    const code = (result.error as { code?: string }).code;
    if (code === "42501" || code === "PGRST301") throw new AnnotationRequestError("ANNOTATION_ACCESS");
    if (code === "42703" || code === "PGRST204") throw new AnnotationRequestError("ANNOTATION_INVALID");
    if (attempt < 3) {
      await sleep(250 * 2 ** (attempt - 1));
    }
  }

  if (finalError) throw finalError;
  return (data ?? []) as AnnotationEntry[];
}

async function getAccessTokenForState(
  state: AnnotationFetchState,
): Promise<string | null> {
  if (state.accessToken) return state.accessToken;
  if (state.getAccessToken) return (await state.getAccessToken()) ?? null;

  const session = await asSupabaseRuntimeClient(state.supabaseClient)?.auth?.getSession?.();
  return session?.data.session?.access_token ?? null;
}

export async function utilsFetchAnnotation(input: FetchAnnotationInput, options?: AnnotationRequestOptions): Promise<AnnotatedText | null> {
  try {
    return await queueAnnotation(input);
  } catch (error) {
    return annotationFailure(error, options);
  }
}

async function queueAnnotation({
  annotationReadFormat,
  localization,
  annotationsByLangNTextCache,
  supabaseClient,
  accessToken,
  getAccessToken,
  fetchImpl,
  annotateFetchImpl,
  backendTarget,
  useStagingBackend,
}: FetchAnnotationInput): Promise<AnnotatedText | null> {
  if (!localization) throw new AnnotationRequestError("ANNOTATION_INVALID");
  const inflightFetchAnnotationRequests = inflightByCache.get(annotationsByLangNTextCache) ?? new Map<string, Promise<AnnotatedText | null>>();
  inflightByCache.set(annotationsByLangNTextCache, inflightFetchAnnotationRequests);
  const key = JSON.stringify([getBEApiBaseUrl({ backendTarget, useStagingBackend }), annotationReadFormat ?? "legacy", accessToken, keyFromLocalization(localization)]);
  const existingRequest = inflightFetchAnnotationRequests.get(key);
  if (existingRequest) return existingRequest;

  const fetchPromise = new Promise<AnnotatedText | null>((resolve, reject) => {
    queuedFetchAnnotationRequests.push({
      key,
      annotationReadFormat,
      localization,
      annotationsByLangNTextCache,
      supabaseClient,
      accessToken,
      getAccessToken,
      fetchImpl,
      annotateFetchImpl,
      backendTarget,
      useStagingBackend,
      resolve,
      reject,
    });
    scheduleAnnotationQueueFlush();
  });

  inflightFetchAnnotationRequests.set(key, fetchPromise);
  const clear = () => inflightFetchAnnotationRequests.delete(key);
  void fetchPromise.then(clear, clear);

  return fetchPromise;
}

export async function fetchAnnotationsBatch({
  items,
}: {
  items: FetchAnnotationBatchItem[];
}): Promise<Array<AnnotatedText | null>> {
  return (await fetchAnnotationStates(items)).map(state => state.output);
}

async function fetchAnnotationStates(items: FetchAnnotationBatchItem[]): Promise<AnnotationFetchState[]> {
  if (items.length > MAX_ANNOTATION_BATCH_SIZE) {
    console.warn(
      `_fetchAnnotation received ${items.length} items; expected max ${MAX_ANNOTATION_BATCH_SIZE}. Only processing first ${MAX_ANNOTATION_BATCH_SIZE}.`,
    );
    items = items.slice(0, MAX_ANNOTATION_BATCH_SIZE);
  }

  const states: AnnotationFetchState[] = items.map((item) => {
    const { localization } = item;
    if (localization.text.trim() !== localization.text) {
      console.warn(
        `_fa: Text has whitespace at start/end. BE /annotate historically struggles with this case. Trim upstream where possible. Text: "${localization.text}"`,
      );
    }

    const ref = contentRefFromLocalization(localization);
    return {
      ...item,
      lang: localization.l10n_lang,
      text: localization.text,
      ref,
      belongsToPublicSuperAdmin: isLocalizationDefinitelyFromPublicSource(localization),
      output: null,
      fromCache: false,
      failure: ref ? null : new AnnotationRequestError("ANNOTATION_INVALID"),
    };
  });

  // A. Check annotation cache.
  for (const state of states) {
    if (state.failure || !state.ref) continue;

    const cachedATexts =
      state.annotationsByLangNTextCache.current[state.lang]?.[state.text]?.filter(item => !item.preview) ?? [];
    if (!cachedATexts.length) continue;

    const cachedATextWithRef =
      cachedATexts.find((annotatedText) =>
        annotationTextMatchesState(annotatedText, state) &&
        isJsonDeepEqual(annotatedText.ref ?? {}, state.ref),
      ) ?? null;

    if (cachedATextWithRef) {
      state.output = cachedATextWithRef;
      state.fromCache = true;
      continue;
    }

    // The same Thai text can have different reviewed readings in a lesson,
    // a WORDS entry and a transient translation. Keep each reference intact.
    if (state.belongsToPublicSuperAdmin && state.lang !== "th") {
      state.output = cachedATexts.find((annotatedText) =>
        annotationTextMatchesState(annotatedText, state),
      ) ?? null;
      state.fromCache = !!state.output;
    }
  }

  // B. Fetch public annotations for known public source content.
  const publicAnnotationGroups = new Map<
    string,
    { lang: string; ref: ContentReference; states: AnnotationFetchState[] }
  >();

  for (const state of states) {
    if (state.failure || state.output || !state.ref) continue;
    if (!state.belongsToPublicSuperAdmin) continue;

    const key = JSON.stringify([getBEApiBaseUrl(state), state.lang, state.ref]);
    let group = publicAnnotationGroups.get(key);
    if (!group) {
      group = { lang: state.lang, ref: state.ref, states: [] };
      publicAnnotationGroups.set(key, group);
    }
    group.states.push(state);
  }

  await Promise.all(
    Array.from(publicAnnotationGroups.values()).map(async ({ lang, ref, states: group }) => {
      const firstState = group[0];
      if (!firstState) return;

      const input = {
        lang,
        ref,
        file_texts: group.map((state) => state.text),
      };

      try {
        const requestFetch = getFetch(firstState.fetchImpl);
        const publicATexts = await fetchPublicAnnotations(() => requestFetch(
          `${getBEApiBaseUrl(firstState)}/api/annotate-get-public`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          },
        ));
        if (!Array.isArray(publicATexts) || publicATexts.some(item => item !== null && !isAnnotatedText(item))) {
          throw new AnnotationRequestError("ANNOTATION_INVALID");
        }
        for (const state of group) {
          state.output =
            publicATexts.find((annotatedText) =>
              annotationTextMatchesState(annotatedText, state),
            ) ?? null;
        }
      } catch (error) {
        for (const state of group) {
          state.failure = error instanceof AnnotationRequestError ? error : new AnnotationRequestError("ANNOTATION_UNAVAILABLE");
        }
      }
    }),
  );

  // C. Check Supabase annotations table by ref.
  const statesToCheck = states.filter((state) => !state.failure && !state.output);
  await Promise.all(
    statesToCheck.map(async (state) => {
      try {
        // For the signed-in owner's own Thai content, let the batched owner
        // endpoint read the row and supply legacy gaps in one request. Other
        // readers still use the RLS-bound table, including shared documents.
        if (state.lang === "th" && !state.belongsToPublicSuperAdmin &&
            !state.accessToken && !state.getAccessToken) {
          const owner = state.localization.translationRow?.owner_id ?? state.localization.sourceContent.owner_id;
          if (owner) {
            const result = await asSupabaseRuntimeClient(state.supabaseClient)?.auth?.getSession?.()
              .catch(() => null);
            const session = result?.data.session;
            if (session?.user?.id === owner && session.access_token) {
              state.accessToken = session.access_token;
              return;
            }
          }
        }
        const fetchedAnnotationEntries = await fetchAnnotationDataForState(state);
        const fetchedAnnotatedTexts = fetchedAnnotationEntries
          .map((entry) => convertAnnotatedEntryToAText(entry, state.annotationReadFormat));
        if (fetchedAnnotatedTexts.some(item => item === null)) {
          // An incompatible row is not a cache miss. Never regenerate over it.
          state.failure = new AnnotationRequestError("ANNOTATION_INVALID");
          return;
        }

        state.output =
          fetchedAnnotatedTexts.find((annotatedText) =>
            annotationTextMatchesState(annotatedText, state),
          ) ?? null;
      } catch (error) {
        state.failure = error instanceof AnnotationRequestError ? error : new AnnotationRequestError("ANNOTATION_UNAVAILABLE");
      }
    }),
  );

  // D. Generate owner annotations through the backend.
  const incompleteStates = states.filter((state) => !state.failure && !state.output);
  if (incompleteStates.length > 0) {
    await Promise.allSettled(
      incompleteStates.map(async (state) => {
        try {
          const accessToken = await getAccessTokenForState(state);
          if (!accessToken || !state.ref) throw new AnnotationRequestError("ANNOTATION_ACCESS");

          const annotateInput = {
            lang: state.localization.l10n_lang,
            text: state.localization.text,
            ref: state.ref,
            accessToken,
          };

          state.output = await callAnnotate_storedForOwner({
            ...annotateInput,
            ...(state.annotateFetchImpl ? { fetchImpl: state.annotateFetchImpl } : {}),
            ...(state.backendTarget === undefined ? {} : { backendTarget: state.backendTarget }),
            ...(state.useStagingBackend === undefined
              ? {}
              : { useStagingBackend: state.useStagingBackend }),
          });
        } catch (error) {
          state.failure = error instanceof AnnotationRequestError ? error : new AnnotationRequestError("ANNOTATION_UNAVAILABLE");
        }
      }),
    );
  }

  // E. Update cache with newly fetched/generated annotations.
  for (const state of states) {
    if (!state.output || state.output.preview || state.fromCache || !state.ref) continue;

    state.annotationsByLangNTextCache.current[state.lang] ??= {};
    state.annotationsByLangNTextCache.current[state.lang]![state.text] ??= [];

    const cachedTexts = state.annotationsByLangNTextCache.current[state.lang]![state.text]!;
    const alreadyCached = cachedTexts.some((annotatedText) =>
      !annotatedText.preview && isJsonDeepEqual(annotatedText.ref ?? {}, state.ref),
    );

    if (!alreadyCached) {
      cachedTexts.push(state.output);
    }
  }

  // F. Output annotations in the same order as requested.
  return states;
}

export default utilsFetchAnnotation;
