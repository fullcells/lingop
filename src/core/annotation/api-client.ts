import type { BackendTarget } from "../backend-api.js";
import type { AnnotatedText } from "./types.js";
import { AnnotationRequestError, requestAnnotationJson } from "./errors.js";
import { checkedAnnotationBatch, isAnnotatedText } from "./validation.js";
import { isJsonDeepEqual } from "../misc.js";
import { getBEApiBaseUrl } from "../backend-api.js";

const ANNOTATE_BATCH_WAIT_MS = 50;
const ANNOTATE_API_MAX_TEXTS = 10;

export type AnnotateFetchResponse = {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
  json: () => Promise<unknown>;
};

export type AnnotateFetch = (
  input: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
  },
) => Promise<AnnotateFetchResponse>;

type AnnotateRequest = {
  text: string;
  resolve: (value: AnnotatedText) => void;
  reject: (reason?: unknown) => void;
};

type AnnotateBatch = {
  regenerate: boolean;
  apiBaseUrl: string;
  accessToken: string;
  fetchImpl: AnnotateFetch;
  lang: string;
  ref: unknown;
  requests: AnnotateRequest[];
};

export type AnnotateAPIOutput = {
  langHasPhonetics: boolean;
  annotatedTexts: AnnotatedText[];
};

export type CallAnnotateStoredForOwnerInput = {
  /** Request a guarded replacement without first deleting the saved annotation. */
  regenerate?: boolean;
  lang: string;
  ref: unknown;
  text: string;
  accessToken: string;
  backendTarget?: BackendTarget | undefined;
  useStagingBackend?: boolean | undefined;
  fetchImpl?: AnnotateFetch;
};

export type CallAnnotateCreateLimitedAnonsInput = {
  lang: string;
  texts: string[];
  accessToken?: string;
  backendTarget?: BackendTarget | undefined;
  useStagingBackend?: boolean | undefined;
  fetchImpl?: AnnotateFetch;
};

const inflightRequests: Record<string, Promise<AnnotatedText> | undefined> = {};
const batches: Record<string, AnnotateBatch | undefined> = {};
const batchTimers: Record<string, ReturnType<typeof setTimeout> | undefined> = {};

function normalizeApiBaseUrl(apiBaseUrl: string): string {
  return apiBaseUrl.replace(/\/+$/, "");
}

function getFetch(fetchImpl: AnnotateFetch | undefined): AnnotateFetch {
  if (fetchImpl) return fetchImpl;

  if (!globalThis.fetch) {
    throw new Error("A fetch implementation is required to call /api/annotate.");
  }

  return globalThis.fetch.bind(globalThis) as AnnotateFetch;
}

function getBatchKey({
  apiBaseUrl,
  accessToken,
  lang,
  ref,
}: {
  apiBaseUrl: string;
  accessToken: string;
  lang: string;
  ref: unknown;
}): string {
  return [apiBaseUrl, accessToken, lang, JSON.stringify(ref)].join(":");
}

function parseLimitedAnonAnnotations(data: unknown): AnnotatedText[] {
  if (!Array.isArray(data) || !data.every(isAnnotatedText)) {
    throw new Error(
      "External /annotate-create-limited-anons returned malformed data.",
    );
  }
  return data;
}

async function readErrorResponse(res: AnnotateFetchResponse): Promise<unknown> {
  try {
    const rawText = await res.text();

    try {
      return JSON.parse(rawText) as unknown;
    } catch {
      return rawText;
    }
  } catch {
    return "(could not read response body)";
  }
}

async function callAnnotateApi({
  regenerate,
  apiBaseUrl,
  accessToken,
  fetchImpl,
  lang,
  texts,
  ref,
}: {
  apiBaseUrl: string;
  accessToken: string;
  fetchImpl: AnnotateFetch;
  lang: string;
  texts: string[];
  ref: unknown;
  regenerate: boolean;
}): Promise<AnnotateAPIOutput> {
  for (const text of texts) {
    if (text.trim() !== text) {
      console.warn(
        `_caa: Text has whitespace at start/end. BE /annotate historically struggles with this case; trim upstream where possible. Text: "${text}"`,
      );
    }
  }

  const body = await requestAnnotationJson(() => fetchImpl(`${apiBaseUrl}/api/annotate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      lang, texts, ref,
      ...(regenerate ? { regenerate: true } : {}),
    }),
  }));
  const result = body as Partial<AnnotateAPIOutput> & { regenerated?: boolean };
  if (regenerate && result?.regenerated !== true) {
    throw new AnnotationRequestError("ANNOTATION_SAVE_UNCONFIRMED");
  }
  const annotatedTexts = checkedAnnotationBatch(body, lang, texts, !regenerate);
  if (ref !== undefined && annotatedTexts.some(row => !isJsonDeepEqual(row.ref, ref))) {
    throw new AnnotationRequestError("ANNOTATION_SAVE_UNCONFIRMED");
  }
  return { annotatedTexts, langHasPhonetics: result.langHasPhonetics ?? false };
}

/** Creates non-reference-backed annotations through the limited anonymous API. */
export async function callAnnotateCreateLimitedAnons({
  lang,
  texts,
  accessToken,
  backendTarget,
  useStagingBackend,
  fetchImpl,
}: CallAnnotateCreateLimitedAnonsInput): Promise<AnnotatedText[]> {
  if (texts.length === 0) return [];

  for (const text of texts) {
    if (text.trim() !== text) {
      console.warn(
        `Text has whitespace at start/end. The annotation backend may struggle with this case. Text: "${text}"`,
      );
    }
  }

  const apiBaseUrl = normalizeApiBaseUrl(
    getBEApiBaseUrl({ backendTarget, useStagingBackend }),
  );
  const requestFetch = getFetch(fetchImpl);
  const endpoint = `${apiBaseUrl}/api/annotate-create-limited-anons`;
  const res = await requestFetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify({ lang, texts }),
  });

  if (!res.ok) {
    const errorData = await readErrorResponse(res);
    const prefix = res.status === 429 ? "Too many requests to" : "External";
    throw new Error(
      `${prefix} /annotate-create-limited-anons (HTTP ${res.status}). Data: ${JSON.stringify(errorData)}`,
    );
  }

  return parseLimitedAnonAnnotations(await res.json());
}

async function flushBatch(batchKey: string): Promise<void> {
  const batch = batches[batchKey];
  if (!batch) return;

  delete batches[batchKey];

  const timer = batchTimers[batchKey];
  if (timer) {
    clearTimeout(timer);
    delete batchTimers[batchKey];
  }

  if (batch.requests.length === 0) return;

  const waiting = new Map<string, AnnotateRequest[]>();
  for (const request of batch.requests) {
    const group = waiting.get(request.text) ?? [];
    group.push(request);
    waiting.set(request.text, group);
  }
  const uniqueTexts = Array.from(waiting.keys());
  // Each chunk commits independently. Never tell the caller a confirmed
  // chunk failed just because a subsequent request lost its response.
  for (let index = 0; index < uniqueTexts.length; index += ANNOTATE_API_MAX_TEXTS) {
    const chunk = uniqueTexts.slice(index, index + ANNOTATE_API_MAX_TEXTS);
    try {
      const result = await callAnnotateApi({ ...batch, texts: chunk });
      for (const item of result.annotatedTexts) {
        for (const request of waiting.get(item.lang_text)!) request.resolve(item);
      }
    } catch (error) {
      for (const text of chunk) {
        for (const request of waiting.get(text)!) request.reject(error);
      }
      // Avoid submitting further writes after a failure. These requests
      // definitely did not run, even when the preceding outcome is unknown.
      for (const text of uniqueTexts.slice(index + chunk.length)) {
        for (const request of waiting.get(text)!) {
          request.reject(new AnnotationRequestError("ANNOTATION_UNAVAILABLE"));
        }
      }
      return;
    }
  }
}

export async function callAnnotate_storedForOwner({
  regenerate = false,
  lang,
  ref,
  text,
  accessToken,
  backendTarget,
  useStagingBackend,
  fetchImpl,
}: CallAnnotateStoredForOwnerInput): Promise<AnnotatedText> {
  const normalizedApiBaseUrl = normalizeApiBaseUrl(
    getBEApiBaseUrl({ backendTarget, useStagingBackend }),
  );
  const requestFetch = getFetch(fetchImpl);
  const batchKey = (regenerate ? "replace:" : "lookup:") + getBatchKey({
    apiBaseUrl: normalizedApiBaseUrl,
    accessToken,
    lang,
    ref,
  });
  const requestKey = `${batchKey}:${text}`;
  const existingRequest = inflightRequests[requestKey];

  if (existingRequest) return existingRequest;

  const request = new Promise<AnnotatedText>((resolve, reject) => {
    const existingBatch = batches[batchKey];

    if (existingBatch) {
      existingBatch.requests.push({ text, resolve, reject });
      return;
    }

    batches[batchKey] = {
      regenerate,
      apiBaseUrl: normalizedApiBaseUrl,
      accessToken,
      fetchImpl: requestFetch,
      lang,
      ref,
      requests: [{ text, resolve, reject }],
    };
    batchTimers[batchKey] = setTimeout(() => {
      void flushBatch(batchKey);
    }, ANNOTATE_BATCH_WAIT_MS);
  });

  inflightRequests[requestKey] = request;
  request.then(
    () => {
      delete inflightRequests[requestKey];
    },
    () => {
      delete inflightRequests[requestKey];
    },
  );

  return request;
}

export default callAnnotate_storedForOwner;
