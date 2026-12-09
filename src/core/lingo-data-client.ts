import type { BackendTarget } from "./backend-api.js";
import { getBEApiBaseUrl } from "./backend-api.js";
import {
  contentRefFromLocalization,
  isJsonDeepEqual,
  isReferenceDB,
  type Localization,
  type SourceContent,
} from "./misc.js";
import callAnnotate_storedForOwner, {
  callAnnotateCreateLimitedAnons,
} from "./annotation/api-client.js";
import { convertAnnotatedEntryToAText } from "./annotation/converters.js";
import {
  utilsFetchAnnotation,
  type AnnotationCacheRef,
  type FetchAnnotationFetch,
  type FetchAnnotationFetchResponse,
} from "./annotation/fetch-annotation.js";
import type { AnnotatedText, AnnotationEntry } from "./annotation/types.js";
import utilsFetchLocalization, {
  invalidateFetchLocalizationCache,
  type TranslationCacheRef,
} from "./translation/fetch-localization.js";
import { callTranslateCreateLimitedAnon } from "./translation/api-client.js";
import { checkTransientTextLength } from "./language/transient-text-limits.js";
import {
  callTranslateOralToSignedLimitedAnon,
  callTranslateSignedToOralLimitedAnon,
  type OralToSignedTranslation,
  type SignedToOralTranslation,
} from "./translation/sign-language-api-client.js";
import type { TranslationRow } from "./translation/types.js";
import { isTranslationRow } from "./translation/validators.js";
import {
  getOneWayWordExplicitations,
  loadWordExplicitationsRows,
  type OneWayWordExplicitations,
  type WordExplicitationsRow,
} from "./word-explicitations.js";
import {
  generateEmoji,
  traceEmoji,
  loadEmojiData,
  preloadEmojiData,
  type EmojiRow,
  type EmojiTrace,
  type IsNotCoreWord,
} from "./emojify.js";
import {
  fetchAndGenGloss,
  getSBWordsForLangDir,
  getSBWordsForWords,
  isNotCoreWord,
  loadNonCoreWords,
  refreshCoreSBWordsCache,
  type GlossOutputData,
  type SBWordRow2,
} from "./sb-words.js";
import {
  getHancharDecomposition,
  type HancharDecomposition,
} from "./hanchar-decomposition.js";
import {
  asSupabaseRuntimeClient,
  type SupabaseClientLike,
  type SupabaseQueryLike,
} from "./supabase.js";
import {
  addWORDExposureNow as addWORDExposureNowWithSupabase,
  createWordExposureRow as createWordExposureRowWithSupabase,
  deleteWORDExposureRow as deleteWORDExposureRowWithSupabase,
  getWORDExposureRow as getWORDExposureRowWithSupabase,
  type SBUserWordExposure,
} from "./user-word-exposures.js";
import {
  getDescendantL10nsOfWordLists,
  loadSBCacheWordListsForLang,
  loadWordListMetaData,
  loadWordLists,
  type SBCacheWordListL10nWordsRow,
  type SBWordListRow,
  type WordListMeta,
} from "./word-lists.js";
import {
  clearWordListsV3Cache,
  getDescendantL10nsOfWordListsV3,
  getWordListL10nV3,
  loadWordListMetaDataV3,
  loadWordListsV3,
  type SBWordListV3Row,
  type WordListV3,
  type WordListV3Id,
  type WordListsV3ReadOptions,
  type WordListsV3TraversalOptions,
} from "./word-lists-v3.js";
import {
  clearWordScoresCache,
  getWordScores,
  loadWordScoreKeys,
  type WordScoreKey,
  type WordScoresByWord,
  type WordScoresReadOptions,
} from "./word-scores.js";

const emojiCoreWordResolvers = new WeakMap<object, IsNotCoreWord>();

function getEmojiCoreWordResolver(
  supabaseClient: NonNullable<ReturnType<typeof asSupabaseRuntimeClient>>,
): IsNotCoreWord {
  const cachedResolver = emojiCoreWordResolvers.get(supabaseClient);
  if (cachedResolver) return cachedResolver;

  const resolver: IsNotCoreWord = (word_lang, word, gloss) =>
    isNotCoreWord(word_lang, word, gloss, { supabaseClient });
  emojiCoreWordResolvers.set(supabaseClient, resolver);
  return resolver;
}

export type { AnnotationCache, AnnotationCacheRef } from "./annotation/fetch-annotation.js";
export type {
  TranslationCache,
  TranslationCacheRef,
} from "./translation/fetch-localization.js";

export type AnnotationRow = AnnotationEntry & {
  id?: number;
  created_at?: string;
  [key: string]: unknown;
};

export type APIInputReAnnotate = {
  [key: string]: unknown;
};

export type SupabaseLingoDataClient = SupabaseClientLike;

export type CreateLingoDataClientOptions = {
  supabaseClient?: SupabaseLingoDataClient;
  backendTarget?: BackendTarget | undefined;
  useStagingBackend?: boolean | undefined;
};

export type LingoDataClientAuthState = {
  supabaseUserID: string | null;
  userEmail: string | null;
  signedInStatus: boolean | null;
  enabledSubProd: string | null | undefined;
};

export type EmojiTracingClient = {
  /** Inspect contributing Supabase entries on demand; normal generation is unchanged. */
  traceEmoji(en_gloss: string, study_word?: string, study_lang?: string): Promise<EmojiTrace>;
};

export type LingoDataClient = {
  /** Current authenticated Supabase user id, or null while loading/signed out. */
  readonly supabaseUserID: string | null;
  /** Current authenticated Supabase user email, or null while loading/signed out. */
  readonly userEmail: string | null;
  /** True when signed in, false when signed out, null while auth is loading. */
  readonly signedInStatus: boolean | null;
  /** Current users_info.enabled_sub_prod value; undefined until first lookup completes. */
  readonly enabledSubProd: string | null | undefined;
  /** Reloads users_info.enabled_sub_prod for the current Supabase user. */
  refreshEnabledSubProd(): Promise<string | null>;
  /** Subscribes to authentication or entitlement changes on this client. */
  subscribeAuthState(listener: () => void): () => void;
  translationsCache: TranslationCacheRef;
  t9nCacheDatesBySC: Record<string, string>;
  /** Reads or generates the newest localization for a source/target language pair. */
  fetchLocalization(input: {
    l10n_lang: string;
    sourceContent: SourceContent;
    isPublic?: boolean;
    /** Fetch again on the next call after a null or failed result, instead of caching it. */
    retryAfterFailure?: boolean;
  }): Promise<Localization | null>;
  /**
   * Creates and session-caches a localization that has no persistent content
   * reference. Resolves null when `sourceText` exceeds
   * `TRANSIENT_TEXT_LIMITS.input`; callers should check it first.
   */
  createTransientTranslation(input: {
    sourceLang: string;
    sourceText: string;
    targetLang: string;
  }): Promise<Localization | null>;
  /** Translates Oral Language text into an ordered SignWord/fingerspelling sequence. */
  createOralToSignedTranslation(input: {
    sourceLang: string;
    sourceText: string;
    targetLang: string;
  }): Promise<OralToSignedTranslation | null>;
  /** Translates an ordered SignWord ID sequence into natural Oral Language text. */
  createSignedToOralTranslation(input: {
    sourceLang: string;
    sourceSignWordIds: number[];
    targetLang: string;
  }): Promise<SignedToOralTranslation | null>;
  /** Merges translation rows into the owned cache and keeps newest rows first. */
  updateTranslationsCaches(sbTranslationRows: TranslationRow[]): void;
  /** Returns the last cache timestamp recorded for the given source content. */
  getT9nCacheDateBySC(sourceContent: SourceContent): string | null;
  /** Updates cache timestamps for one or more source content entries. */
  _updateT9nCacheDatesBySCs(sourceContents: SourceContent[]): void;
  /** Re-runs translation generation for an existing translation row id. */
  retranslate(input: { id: number }): Promise<TranslationRow | null>;
  /**
   * Persists a human-edited translation, updates its cache entry, and marks the
   * translator as USER.
   */
  updateTranslationWithHumanEdit(
    input: { id: number; targetText: string },
  ): Promise<TranslationRow | null>;
  annotationsByLangNTextCache: AnnotationCacheRef;
  /** Reads or generates annotation data for a localization. */
  fetchAnnotation(input: { localization: Localization }): Promise<AnnotatedText | null>;
  /**
   * Creates and session-caches an annotation that has no persistent content
   * reference. Resolves null when `text` exceeds `TRANSIENT_TEXT_LIMITS.annotation`.
   */
  createTransientAnnotation(input: {
    lang: string;
    text: string;
  }): Promise<AnnotatedText | null>;
  /** Rebuilds owner-scoped annotation data and refreshes the annotation cache. */
  reGenOwnerAnnotation(
    input: { localization: Localization; skipDeletionOfExisting?: boolean },
  ): Promise<AnnotatedText | null>;
  /** Re-runs backend annotation generation using existing stored annotation data. */
  reAnnotateWithExistingData(
    input: APIInputReAnnotate,
  ): Promise<AnnotationRow[] | null>;
  /** Loads and caches Supabase word_explicitations rows. */
  loadWordExplicitationsRows(): Promise<WordExplicitationsRow[]>;
  /** Returns source-to-target word explicitations using the shared row cache. */
  getOneWayWordExplicitations(input: {
    source_lang: string;
    source_word: string;
    target_lang: string;
  }): Promise<OneWayWordExplicitations>;
  /** Loads and caches public Supabase word-list source rows. */
  loadWordLists(): Promise<SBWordListRow[]>;
  /** Returns word-list metadata derived from the cached source rows. */
  loadWordListMetaData(): Promise<WordListMeta[]>;
  /** Loads and caches public localized word-list rows for one language. */
  loadSBCacheWordListsForLang(
    lang: string,
  ): Promise<SBCacheWordListL10nWordsRow[]>;
  /** Returns localized words from the requested lists and every descendant. */
  getDescendantL10nsOfWordLists(
    wordListPks: string[],
    focusLang: string,
  ): Promise<string[]>;
  /** Loads the v3 catalog for all languages, using IDs instead of legacy titles. */
  loadWordListMetaDataV3(options?: WordListsV3ReadOptions): Promise<SBWordListV3Row[]>;
  /** Loads one language's v3 lists, ordered words, and sublist relationships. */
  loadWordListsV3(lang: string, options?: WordListsV3ReadOptions): Promise<WordListV3[]>;
  /** Resolves a v3 list's related-language counterpart; missing counterparts return null. */
  getWordListL10nV3(listId: WordListV3Id, lang: string, options?: WordListsV3ReadOptions): Promise<WordListV3 | null>;
  /** Collects unique words from the target language's own v3 hierarchy. */
  getDescendantL10nsOfWordListsV3(
    listIds: readonly WordListV3Id[],
    lang: string,
    options?: WordListsV3ReadOptions & WordListsV3TraversalOptions,
  ): Promise<string[]>;
  /** Invalidates all v3 reads associated with this client's Supabase instance. */
  clearWordListsV3Cache(): void;
  /** Loads public scoring methods, including their preferred sort direction. */
  loadWordScoreKeys(options?: WordScoresReadOptions): Promise<WordScoreKey[]>;
  /** Exact word-score lookups, batched and cached across overlapping word lists. */
  getWordScores(words: readonly string[], lang: string, scoreKeyId: number, options?: WordScoresReadOptions): Promise<WordScoresByWord>;
  /** Invalidates this Supabase client's scoring methods and word scores after edits. */
  clearWordScoresCache(): void;
  /** Loads and caches Supabase emoji rows. */
  loadEmojiData(): Promise<EmojiRow[]>;
  /** Warms emoji rows and the supporting non-core-word cache. */
  preloadEmojiData(): Promise<EmojiRow[]>;
  /** Generates emoji text for an English gloss using the shared emoji row cache. */
  generateEmoji(
    en_gloss: string,
    study_word?: string,
    study_lang?: string,
  ): Promise<string | null>;
  /** Generates emoji text for unique English glosses in one shared batch. */
  generateEmojis(
    en_glosses: readonly string[],
  ): Promise<Record<string, string | null>>;
  /** Optional for compatibility with consumer-provided client implementations. */
  traceEmoji?: EmojiTracingClient["traceEmoji"];
  /** Checks whether a word should be treated as non-core using the shared SBWords cache. */
  isNotCoreWord(word_lang: string, word: string, gloss?: string): Promise<boolean>;
  /** Loads cached SBWords for a word/gloss language direction. */
  getSBWordsForLangDir(word_lang: string, gloss_lang: string): Promise<SBWordRow2[]>;
  getSBWordsForWords(word_lang: string, gloss_lang: string, words: readonly string[]): Promise<SBWordRow2[]>;
  /** Clears and reloads cached core SBWords for a word/gloss language direction. */
  refreshCoreSBWordsCache(word_lang: string, gloss_lang: string): Promise<void>;
  /** Fetches or generates a one-word translation/gloss using explicitations and SBWords. */
  fetchAndGenGloss(input: {
    source_lang: string;
    source_word: string;
    target_lang: string;
    /** Resolve existing words/explicitations without generating an SBWord on a miss. */
    generateIfMissing?: boolean;
  }): Promise<GlossOutputData | null>;
  /** Returns one character's canonical component tree and available readings. */
  getHancharDecomposition(literal: string): Promise<HancharDecomposition | null>;
  /** Creates a case-insensitively unique word exposure, preserving display casing. */
  createWordExposureRow(input: {
    word_lang: string;
    word: string;
    user_gloss_lang: string;
    user_gloss: string;
    position?: string | null;
  }): Promise<SBUserWordExposure | null>;
  /** Records an exposure now and retains at most 10 newest-first timestamps. */
  addWORDExposureNow(input: {
    word_lang: string;
    word: string;
    user_gloss_lang: string;
  }): Promise<SBUserWordExposure | null>;
  /** Deletes a word exposure using its full case-insensitive identity. */
  deleteWORDExposureRow(input: {
    word_lang: string;
    word: string;
    user_gloss_lang: string;
  }): Promise<boolean>;
  /** Returns the newest-created case-insensitive word match, or null. */
  getWORDExposureRow(input: {
    word_lang: string;
    word: string;
  }): Promise<SBUserWordExposure | null>;
};

function createAnnotationCacheRef(): AnnotationCacheRef {
  return { current: {} };
}

function createTranslationCacheRef(): TranslationCacheRef {
  return { current: [] };
}

function createAuthState(): LingoDataClientAuthState {
  return {
    supabaseUserID: null,
    userEmail: null,
    signedInStatus: null,
    enabledSubProd: undefined,
  };
}

type EnabledSubProdLookupResult = {
  enabledSubProd: string | null;
  error?: unknown;
};

const enabledSubProdLookupInflight = new Map<string, Promise<EnabledSubProdLookupResult>>();
const enabledSubProdLookupRecent = new Map<
  string,
  { expiresAt: number; result: EnabledSubProdLookupResult }
>();
const enabledSubProdLookupRecentMs = 5_000;

function hasDbRefId(ref: Localization["sourceContent"]["ref"]): boolean {
  return isReferenceDB(ref) && ref.db.id != null;
}

function errorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }

  return JSON.stringify(error);
}

function getSupabaseClientCacheKey(
  supabaseClient: NonNullable<ReturnType<typeof asSupabaseRuntimeClient>>,
): string | null {
  const candidate = supabaseClient as {
    supabaseUrl?: unknown;
    rest?: { url?: unknown };
  };
  const url = candidate.supabaseUrl ?? candidate.rest?.url;
  return typeof url === "string" ? url : null;
}

async function loadEnabledSubProdForUser({
  supabaseClient,
  supabaseUserID,
  allowRecentCache,
}: {
  supabaseClient: NonNullable<ReturnType<typeof asSupabaseRuntimeClient>>;
  supabaseUserID: string;
  allowRecentCache: boolean;
}): Promise<EnabledSubProdLookupResult> {
  const clientCacheKey = getSupabaseClientCacheKey(supabaseClient);
  const cacheKey = clientCacheKey ? `${clientCacheKey}|${supabaseUserID}` : null;
  const now = Date.now();
  const recent = cacheKey ? enabledSubProdLookupRecent.get(cacheKey) : undefined;
  if (allowRecentCache && recent && recent.expiresAt > now) {
    return recent.result;
  }

  const inflight = cacheKey ? enabledSubProdLookupInflight.get(cacheKey) : undefined;
  if (inflight) return inflight;

  const lookup = (async (): Promise<EnabledSubProdLookupResult> => {
    const { data, error } = await supabaseClient
      .from("users_info")
      .select("user_id, stripe_id, enabled_sub_prod")
      .eq("user_id", supabaseUserID);

    if (error) {
      console.error("Supabase users_info select error:", errorMessage(error));
      return { enabledSubProd: null, error };
    }

    const rows = Array.isArray(data) ? data : [];
    const row = rows[0];
    const enabledSubProd =
      row &&
      typeof row === "object" &&
      "enabled_sub_prod" in row &&
      (typeof row.enabled_sub_prod === "string" || row.enabled_sub_prod === null)
        ? row.enabled_sub_prod
        : null;

    return { enabledSubProd };
  })();

  if (cacheKey) enabledSubProdLookupInflight.set(cacheKey, lookup);

  try {
    const result = await lookup;
    if (cacheKey && !result.error) {
      enabledSubProdLookupRecent.set(cacheKey, {
        expiresAt: Date.now() + enabledSubProdLookupRecentMs,
        result,
      });
    }
    return result;
  } finally {
    if (cacheKey) enabledSubProdLookupInflight.delete(cacheKey);
  }
}

function getFetch(): FetchAnnotationFetch {
  if (!globalThis.fetch) {
    throw new Error("A fetch implementation is required to call Lingo data APIs.");
  }

  return globalThis.fetch.bind(globalThis) as FetchAnnotationFetch;
}

async function resolveAccessToken({
  supabaseClient,
}: {
  supabaseClient?: SupabaseLingoDataClient | undefined;
}): Promise<string | null> {
  const session = await asSupabaseRuntimeClient(supabaseClient)?.auth?.getSession?.();
  return session?.data.session?.access_token ?? null;
}

async function resolveSupabaseUserID({
  supabaseClient,
}: {
  supabaseClient?: SupabaseLingoDataClient | undefined;
}): Promise<string | null> {
  const userResult = await asSupabaseRuntimeClient(supabaseClient)?.auth?.getUser?.();
  return userResult?.data.user?.id ?? null;
}

function sourceContentFromTranslationRow(translation: TranslationRow): SourceContent {
  return {
    owner_id: translation.owner_id,
    lang: translation.source_lang,
    text: translation.source_text,
    ref: translation.ref,
  };
}

function invalidateLocalizationForTranslationRow(translation: TranslationRow): void {
  invalidateFetchLocalizationCache({
    l10n_lang: translation.target_lang,
    sourceContent: sourceContentFromTranslationRow(translation),
  });
}

function upsertAnnotationCache({
  cacheRef,
  annotation,
  insertAtFront,
}: {
  cacheRef: AnnotationCacheRef;
  annotation: AnnotatedText;
  insertAtFront: boolean;
}): void {
  const { lang, lang_text: text, ref } = annotation;
  cacheRef.current[lang] ??= {};
  cacheRef.current[lang]![text] ??= [];

  const cachedTexts = cacheRef.current[lang]![text]!;
  const existingIndex = cachedTexts.findIndex((cachedAnnotation) =>
    isJsonDeepEqual(cachedAnnotation.ref ?? {}, ref ?? {}),
  );

  if (existingIndex >= 0) {
    cachedTexts.splice(existingIndex, 1);
  }

  if (insertAtFront) {
    cachedTexts.unshift(annotation);
  } else {
    cachedTexts.push(annotation);
  }
}

async function readFailedResponse(
  res: FetchAnnotationFetchResponse,
): Promise<unknown> {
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

function isTranslationRowArray(data: unknown): data is TranslationRow[] {
  return Array.isArray(data) && data.every(isTranslationRow);
}

export function createLingoDataClient(options: CreateLingoDataClientOptions = {}): LingoDataClient & EmojiTracingClient {
  const client = createManagedLingoDataClient(options);
  client.startAuth();
  return client;
}

/** @internal React starts auth only after a render commits. */
export function createManagedLingoDataClient({
  supabaseClient,
  backendTarget,
  useStagingBackend,
}: CreateLingoDataClientOptions = {}): LingoDataClient & EmojiTracingClient & { startAuth(): () => void } {
  const runtimeSupabaseClient = asSupabaseRuntimeClient(supabaseClient);
  const emojiCacheKey = runtimeSupabaseClient
    ? getSupabaseClientCacheKey(runtimeSupabaseClient) ?? "default"
    : "default";
  const emojiCoreWordResolver = runtimeSupabaseClient
    ? getEmojiCoreWordResolver(runtimeSupabaseClient)
    : undefined;
  const annotationsByLangNTextCache = createAnnotationCacheRef();
  const transientAnnotationRequests = new Map<
    string,
    Promise<AnnotatedText | null>
  >();
  const transientTranslations = new Map<string, Localization>();
  const transientTranslationRequests = new Map<
    string,
    Promise<Localization | null>
  >();
  const oralToSignedTranslations = new Map<string, OralToSignedTranslation>();
  const oralToSignedTranslationRequests = new Map<
    string,
    Promise<OralToSignedTranslation | null>
  >();
  const signedToOralTranslations = new Map<string, SignedToOralTranslation>();
  const signedToOralTranslationRequests = new Map<
    string,
    Promise<SignedToOralTranslation | null>
  >();
  const translationsCache = createTranslationCacheRef();
  const t9nCacheDatesBySC: Record<string, string> = {};
  const authState = createAuthState();
  const authStateListeners = new Set<() => void>();
  const hancharDecompositionCache = new Map<string, HancharDecomposition>();
  const hancharDecompositionRequests = new Map<
    string,
    Promise<HancharDecomposition | null>
  >();

  function notifyAuthStateListeners(): void {
    for (const listener of authStateListeners) listener();
  }

  function setEnabledSubProd(
    enabledSubProd: string | null | undefined,
  ): void {
    if (authState.enabledSubProd === enabledSubProd) return;
    authState.enabledSubProd = enabledSubProd;
    notifyAuthStateListeners();
  }

  function setAuthUser(
    user: { id: string; email?: string | null } | null | undefined,
  ): void {
    const nextSupabaseUserID = user?.id ?? null;
    const nextUserEmail = user?.email ?? null;
    const nextSignedInStatus = !!user;
    const nextEnabledSubProd = !user
      ? null
      : authState.supabaseUserID !== nextSupabaseUserID
        ? undefined
        : authState.enabledSubProd;
    const didChange =
      authState.supabaseUserID !== nextSupabaseUserID ||
      authState.userEmail !== nextUserEmail ||
      authState.signedInStatus !== nextSignedInStatus ||
      authState.enabledSubProd !== nextEnabledSubProd;

    authState.supabaseUserID = nextSupabaseUserID;
    authState.userEmail = nextUserEmail;
    authState.signedInStatus = nextSignedInStatus;
    authState.enabledSubProd = nextEnabledSubProd;
    if (didChange) notifyAuthStateListeners();
  }

  async function refreshEnabledSubProd({
    allowRecentCache = false,
  }: { allowRecentCache?: boolean } = {}): Promise<string | null> {
    if (!runtimeSupabaseClient || !authState.supabaseUserID) {
      setEnabledSubProd(null);
      return null;
    }

    const supabaseUserID = authState.supabaseUserID;
    const { enabledSubProd, error } = await loadEnabledSubProdForUser({
      supabaseClient: runtimeSupabaseClient,
      supabaseUserID,
      allowRecentCache,
    });

    if (authState.supabaseUserID !== supabaseUserID) {
      return authState.enabledSubProd ?? null;
    }

    if (error) return authState.enabledSubProd ?? null;

    setEnabledSubProd(enabledSubProd);
    return enabledSubProd;
  }

  function subscribeAuthState(listener: () => void): () => void {
    authStateListeners.add(listener);
    return () => authStateListeners.delete(listener);
  }

  const auth = runtimeSupabaseClient?.auth;
  async function readUser() {
    return (await auth?.getUser?.())?.data.user ?? null;
  }
  let pendingUser: ReturnType<typeof readUser> | undefined;

  function startAuth(): () => void {
    let active = true;
    let receivedEvent = false;
    if (!runtimeSupabaseClient) {
      setAuthUser(null);
      return () => {};
    }

    const request = pendingUser ??= readUser();
    void request.then(async user => {
      if (!active || receivedEvent) return;
      setAuthUser(user);
      if (user) await refreshEnabledSubProd({ allowRecentCache: true });
    }).catch(error => {
      if (!active || receivedEvent) return;
      console.error("Error getting Supabase user:", error);
      setAuthUser(null);
    }).finally(() => {
      if (pendingUser === request) pendingUser = undefined;
    });

    const registration = auth?.onAuthStateChange?.((_event, session) => {
      if (!active) return;
      receivedEvent = true;
      pendingUser = undefined;
      setAuthUser(session?.user ?? null);
      if (session?.user) void refreshEnabledSubProd({ allowRecentCache: true });
    });
    return () => {
      active = false;
      const subscription = registration?.data?.subscription ?? registration?.subscription;
      subscription?.unsubscribe?.();
    };
  }

  function getSourceContentKey(sourceContent: SourceContent): string {
    const { owner_id, lang, text, ref } = sourceContent;
    return [lang, text, JSON.stringify(ref), owner_id]
      .filter((value) => value != null)
      .join("|");
  }

  async function fetchLocalization({
    l10n_lang,
    sourceContent,
    isPublic = false,
    retryAfterFailure = false,
  }: {
    l10n_lang: string;
    sourceContent: SourceContent;
    isPublic?: boolean;
    retryAfterFailure?: boolean;
  }): Promise<Localization | null> {
    return utilsFetchLocalization({
      l10n_lang,
      sourceContent,
      isPublic,
      retryAfterFailure,
      translationsCache,
      ...(runtimeSupabaseClient
        ? {
            supabaseClient:
              runtimeSupabaseClient as NonNullable<
                Parameters<typeof utilsFetchLocalization>[0]["supabaseClient"]
              >,
          }
        : {}),
      ...(backendTarget === undefined ? {} : { backendTarget }),
      ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
    });
  }

  function createTransientTranslation({
    sourceLang,
    sourceText,
    targetLang,
  }: {
    sourceLang: string;
    sourceText: string;
    targetLang: string;
  }): Promise<Localization | null> {
    const normalizedSourceLang = sourceLang.trim().toLowerCase();
    const normalizedTargetLang = targetLang.trim().toLowerCase();
    if (!normalizedSourceLang || !normalizedTargetLang || !sourceText.trim()) {
      console.error(
        "createTransientTranslation requires source and target languages and non-empty text.",
      );
      return Promise.resolve(null);
    }
    const lengthCheck = checkTransientTextLength({
      lang: normalizedSourceLang,
      text: sourceText,
      kind: "input",
    });
    if (!lengthCheck.ok) {
      console.error(
        `createTransientTranslation text exceeds the input limit (${lengthCheck.exceeded}).`,
        lengthCheck,
      );
      return Promise.resolve(null);
    }

    const requestKey = JSON.stringify([
      normalizedSourceLang,
      sourceText,
      normalizedTargetLang,
    ]);
    const cachedLocalization = transientTranslations.get(requestKey);
    if (cachedLocalization) return Promise.resolve(cachedLocalization);

    const existingRequest = transientTranslationRequests.get(requestKey);
    if (existingRequest) return existingRequest;

    const request = (async (): Promise<Localization | null> => {
      try {
        const accessToken = await resolveAccessToken({
          supabaseClient: runtimeSupabaseClient,
        });
        const generated = await callTranslateCreateLimitedAnon({
          source_lang: normalizedSourceLang,
          source_text: sourceText,
          target_lang: normalizedTargetLang,
          ...(accessToken ? { accessToken } : {}),
          ...(backendTarget === undefined ? {} : { backendTarget }),
          ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
        });
        const localization: Localization = {
          text: generated.targetText,
          l10n_lang: normalizedTargetLang,
          sourceContent: {
            owner_id: null,
            lang: normalizedSourceLang,
            text: sourceText,
            ref: null,
          },
        };

        transientTranslations.set(requestKey, localization);
        return localization;
      } catch (error) {
        console.error("callTranslateCreateLimitedAnon failed", error);
        return null;
      } finally {
        transientTranslationRequests.delete(requestKey);
      }
    })();

    transientTranslationRequests.set(requestKey, request);
    return request;
  }

  function createOralToSignedTranslation({
    sourceLang,
    sourceText,
    targetLang,
  }: {
    sourceLang: string;
    sourceText: string;
    targetLang: string;
  }): Promise<OralToSignedTranslation | null> {
    const normalizedSourceLang = sourceLang.trim().toLowerCase();
    const normalizedTargetLang = targetLang.trim().toLowerCase();
    if (!normalizedSourceLang || !normalizedTargetLang || !sourceText.trim()) {
      console.error(
        "createOralToSignedTranslation requires source and target languages and non-empty text.",
      );
      return Promise.resolve(null);
    }

    const requestKey = JSON.stringify([
      normalizedSourceLang,
      sourceText,
      normalizedTargetLang,
    ]);
    const cached = oralToSignedTranslations.get(requestKey);
    if (cached) return Promise.resolve(cached);
    const existingRequest = oralToSignedTranslationRequests.get(requestKey);
    if (existingRequest) return existingRequest;

    const request = (async (): Promise<OralToSignedTranslation | null> => {
      try {
        const accessToken = await resolveAccessToken({
          supabaseClient: runtimeSupabaseClient,
        });
        const translation = await callTranslateOralToSignedLimitedAnon({
          source_lang: normalizedSourceLang,
          source_text: sourceText,
          target_lang: normalizedTargetLang,
          ...(accessToken ? { accessToken } : {}),
          ...(backendTarget === undefined ? {} : { backendTarget }),
          ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
        });
        oralToSignedTranslations.set(requestKey, translation);
        return translation;
      } catch (error) {
        console.error("callTranslateOralToSignedLimitedAnon failed", error);
        return null;
      } finally {
        oralToSignedTranslationRequests.delete(requestKey);
      }
    })();

    oralToSignedTranslationRequests.set(requestKey, request);
    return request;
  }

  function createSignedToOralTranslation({
    sourceLang,
    sourceSignWordIds,
    targetLang,
  }: {
    sourceLang: string;
    sourceSignWordIds: number[];
    targetLang: string;
  }): Promise<SignedToOralTranslation | null> {
    const normalizedSourceLang = sourceLang.trim().toLowerCase();
    const normalizedTargetLang = targetLang.trim().toLowerCase();
    if (
      !normalizedSourceLang ||
      !normalizedTargetLang ||
      sourceSignWordIds.length === 0 ||
      !sourceSignWordIds.every((id) => Number.isSafeInteger(id) && id > 0)
    ) {
      console.error(
        "createSignedToOralTranslation requires source and target languages and positive SignWord IDs.",
      );
      return Promise.resolve(null);
    }

    const requestKey = JSON.stringify([
      normalizedSourceLang,
      sourceSignWordIds,
      normalizedTargetLang,
    ]);
    const cached = signedToOralTranslations.get(requestKey);
    if (cached) return Promise.resolve(cached);
    const existingRequest = signedToOralTranslationRequests.get(requestKey);
    if (existingRequest) return existingRequest;

    const request = (async (): Promise<SignedToOralTranslation | null> => {
      try {
        const accessToken = await resolveAccessToken({
          supabaseClient: runtimeSupabaseClient,
        });
        const translation = await callTranslateSignedToOralLimitedAnon({
          source_lang: normalizedSourceLang,
          source_signword_ids: sourceSignWordIds,
          target_lang: normalizedTargetLang,
          ...(accessToken ? { accessToken } : {}),
          ...(backendTarget === undefined ? {} : { backendTarget }),
          ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
        });
        signedToOralTranslations.set(requestKey, translation);
        return translation;
      } catch (error) {
        console.error("callTranslateSignedToOralLimitedAnon failed", error);
        return null;
      } finally {
        signedToOralTranslationRequests.delete(requestKey);
      }
    })();

    signedToOralTranslationRequests.set(requestKey, request);
    return request;
  }

  function updateTranslationsCaches(sbTranslationRows: TranslationRow[]): void {
    const cacheMap = new Map(translationsCache.current.map((row) => [row.id, row]));

    for (const row of sbTranslationRows) {
      cacheMap.set(row.id, row);
    }

    translationsCache.current = Array.from(cacheMap.values()).sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
  }

  function getT9nCacheDateBySC(sourceContent: SourceContent): string | null {
    return t9nCacheDatesBySC[getSourceContentKey(sourceContent)] ?? null;
  }

  function _updateT9nCacheDatesBySCs(sourceContents: SourceContent[]): void {
    const now = new Date().toISOString();
    for (const sourceContent of sourceContents) {
      t9nCacheDatesBySC[getSourceContentKey(sourceContent)] = now;
    }
  }

  async function updateTranslationRow({
    existingRow,
    targetText,
    translator,
  }: {
    existingRow: TranslationRow;
    targetText: string;
    translator: string;
  }): Promise<TranslationRow | null> {
    if (!runtimeSupabaseClient) {
      console.error("A Supabase client is required to update translations.");
      return null;
    }

    const updatedAt = new Date().toISOString();
    const optimisticRow: TranslationRow = {
      ...existingRow,
      target_text: targetText,
      created_at: updatedAt,
      translator,
    };

    const { data, error } = await runtimeSupabaseClient
      .from("translations")
      .update({
        target_text: targetText,
        created_at: updatedAt,
        translator,
      })
      .eq("id", existingRow.id)
      .select(
        "id, source_lang, source_text, target_lang, target_text, owner_id, created_at, translator, ref",
      );

    if (error) {
      console.error("Supabase update error:", errorMessage(error));
      return null;
    }

    const rows = isTranslationRowArray(data) ? data : [];
    return rows[0] ?? optimisticRow;
  }

  async function getTranslationRowById(id: number): Promise<TranslationRow | null> {
    const cached = translationsCache.current.find((row) => row.id === id);
    if (cached) return cached;

    if (!runtimeSupabaseClient) {
      console.error("A Supabase client is required to load uncached translations by id.");
      return null;
    }

    const { data, error } = await runtimeSupabaseClient
      .from("translations")
      .select(
        "id, source_lang, source_text, target_lang, target_text, owner_id, created_at, translator, ref",
      )
      .eq("id", id);

    if (error) {
      console.error("Supabase select error:", errorMessage(error));
      return null;
    }

    const rows = isTranslationRowArray(data) ? data : [];
    const row = rows[0] ?? null;
    if (row) updateTranslationsCaches([row]);
    return row;
  }

  async function retranslate({ id }: { id: number }): Promise<TranslationRow | null> {
    const existingRow = await getTranslationRowById(id);
    if (!existingRow) {
      console.error(`Could not find translation row ${id} for retranslation.`);
      return null;
    }

    const resolvedAccessToken = await resolveAccessToken({
      supabaseClient: runtimeSupabaseClient,
    });
    if (!resolvedAccessToken) {
      console.error("retranslate requires an access token.");
      return null;
    }

    try {
      const generated = await callTranslateCreateLimitedAnon({
        source_lang: existingRow.source_lang,
        source_text: existingRow.source_text,
        target_lang: existingRow.target_lang,
        accessToken: resolvedAccessToken,
        ...(backendTarget === undefined ? {} : { backendTarget }),
        ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
      });
      const row = await updateTranslationRow({
        existingRow,
        targetText: generated.targetText,
        translator: generated.translator,
      });
      if (!row) return null;

      updateTranslationsCaches([row]);
      invalidateLocalizationForTranslationRow(row);
      _updateT9nCacheDatesBySCs([sourceContentFromTranslationRow(row)]);
      return row;
    } catch (error) {
      console.error("callTranslateCreateLimitedAnon failed", error);
      return null;
    }
  }

  async function updateTranslationWithHumanEdit({
    id,
    targetText,
  }: {
    id: number;
    targetText: string;
  }): Promise<TranslationRow | null> {
    const existingRow = await getTranslationRowById(id);
    if (!existingRow) {
      console.error(`Could not find translation row ${id} for human edit.`);
      return null;
    }

    try {
      const row = await updateTranslationRow({
        existingRow,
        targetText,
        translator: "USER",
      });
      if (!row) return null;

      updateTranslationsCaches([row]);
      invalidateLocalizationForTranslationRow(row);
      _updateT9nCacheDatesBySCs([sourceContentFromTranslationRow(row)]);
      return row;
    } catch (error) {
      console.error("updateTranslationWithHumanEdit failed", error);
      return null;
    }
  }

  async function fetchAnnotation({
    localization,
  }: {
    localization: Localization;
  }): Promise<AnnotatedText | null> {
    return utilsFetchAnnotation({
      localization,
      annotationsByLangNTextCache,
      ...(runtimeSupabaseClient
        ? {
            supabaseClient: runtimeSupabaseClient,
          }
        : {}),
      ...(backendTarget === undefined ? {} : { backendTarget }),
      ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
    });
  }

  function createTransientAnnotation({
    lang,
    text,
  }: {
    lang: string;
    text: string;
  }): Promise<AnnotatedText | null> {
    const normalizedLang = lang.trim().toLowerCase();
    if (!normalizedLang || !text.trim()) {
      console.error("createTransientAnnotation requires a language and non-empty text.");
      return Promise.resolve(null);
    }
    const lengthCheck = checkTransientTextLength({
      lang: normalizedLang,
      text,
      kind: "annotation",
    });
    if (!lengthCheck.ok) {
      console.error(
        `createTransientAnnotation text exceeds the annotation limit (${lengthCheck.exceeded}).`,
        lengthCheck,
      );
      return Promise.resolve(null);
    }

    const cachedAnnotation =
      annotationsByLangNTextCache.current[normalizedLang]?.[text]?.find(
        (annotation) => annotation.ref == null,
      );
    if (cachedAnnotation) return Promise.resolve(cachedAnnotation);

    const requestKey = JSON.stringify([normalizedLang, text]);
    const existingRequest = transientAnnotationRequests.get(requestKey);
    if (existingRequest) return existingRequest;

    const request = (async (): Promise<AnnotatedText | null> => {
      try {
        const accessToken = await resolveAccessToken({
          supabaseClient: runtimeSupabaseClient,
        });
        const annotations = await callAnnotateCreateLimitedAnons({
          lang: normalizedLang,
          texts: [text],
          ...(accessToken ? { accessToken } : {}),
          ...(backendTarget === undefined ? {} : { backendTarget }),
          ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
        });
        const annotation =
          annotations.find(
            (candidate) =>
              candidate.lang.toLowerCase() === normalizedLang &&
              candidate.lang_text === text,
          ) ?? null;

        if (!annotation) {
          console.error(
            "createTransientAnnotation response did not contain the requested language and text.",
          );
          return null;
        }

        upsertAnnotationCache({
          cacheRef: annotationsByLangNTextCache,
          annotation,
          insertAtFront: true,
        });
        return annotation;
      } catch (error) {
        console.error("callAnnotateCreateLimitedAnons failed", error);
        return null;
      } finally {
        transientAnnotationRequests.delete(requestKey);
      }
    })();

    transientAnnotationRequests.set(requestKey, request);
    return request;
  }

  async function reGenOwnerAnnotation({
    localization,
    skipDeletionOfExisting = false,
  }: {
    localization: Localization;
    skipDeletionOfExisting?: boolean;
  }): Promise<AnnotatedText | null> {
    const ref = contentRefFromLocalization(localization);
    if (!ref) {
      console.error("reGenOwnerAnnotation could not derive a content ref from localization.");
      return null;
    }

    if (!skipDeletionOfExisting) {
      if (!runtimeSupabaseClient) {
        console.error("reGenOwnerAnnotation requires a Supabase client to delete existing annotations.");
        return null;
      }

      const resolvedSupabaseUserID = await resolveSupabaseUserID({
        supabaseClient: runtimeSupabaseClient,
      });

      if (!resolvedSupabaseUserID) {
        console.error(
          "reGenOwnerAnnotation requires an authenticated Supabase user to delete owner annotations.",
        );
        return null;
      }

      let query = (
        runtimeSupabaseClient.from("annotations") as unknown as {
          delete(): SupabaseQueryLike<unknown[]>;
        }
      )
        .delete()
        .eq("lang", localization.l10n_lang)
        .eq("owner_id", resolvedSupabaseUserID)
        .eq("ref", JSON.stringify(ref));

      if (!hasDbRefId(ref)) {
        query = query.eq("lang_text", localization.text);
      }

      const { error } = await query.select();
      if (error) {
        console.error("Supabase delete error:", errorMessage(error));
        return null;
      }
    }

    const resolvedAccessToken = await resolveAccessToken({
      supabaseClient: runtimeSupabaseClient,
    });
    if (!resolvedAccessToken) {
      console.error("reGenOwnerAnnotation requires an access token.");
      return null;
    }

    try {
      const annotation = await callAnnotate_storedForOwner({
        lang: localization.l10n_lang,
        text: localization.text,
        ref,
        accessToken: resolvedAccessToken,
        ...(backendTarget === undefined ? {} : { backendTarget }),
        ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
      });

      upsertAnnotationCache({
        cacheRef: annotationsByLangNTextCache,
        annotation,
        insertAtFront: true,
      });

      return annotation;
    } catch (error) {
      console.error("callAnnotate_storedForOwner failed", error);
      return null;
    }
  }

  async function reAnnotateWithExistingData(
    input: APIInputReAnnotate,
  ): Promise<AnnotationRow[] | null> {
    const resolvedAccessToken = await resolveAccessToken({
      supabaseClient: runtimeSupabaseClient,
    });
    if (!resolvedAccessToken) {
      console.error("reAnnotateWithExistingData requires an access token.");
      return null;
    }

    const requestFetch = getFetch();
    const apiBaseUrl =
      getBEApiBaseUrl({ backendTarget, useStagingBackend });
    const res = await requestFetch(`${apiBaseUrl}/api/re-annotate-with-existing-data`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resolvedAccessToken}`,
      },
      body: JSON.stringify(input),
    });

    if (!res.ok) {
      console.error(
        `External API call failed. HTTP ${res.status} - Data: ${JSON.stringify(
          await readFailedResponse(res),
        )}`,
      );
      return null;
    }

    const data = (await res.json()) as AnnotationRow[];
    for (const row of data) {
      const annotation = convertAnnotatedEntryToAText(row);
      if (!annotation) continue;

      upsertAnnotationCache({
        cacheRef: annotationsByLangNTextCache,
        annotation,
        insertAtFront: true,
      });
    }

    return data;
  }

  async function generateClientEmoji(
    en_gloss: string,
    study_word?: string,
    study_lang?: string,
  ): Promise<string | null> {
    return generateEmoji(en_gloss, study_word, study_lang, {
      ...(runtimeSupabaseClient
        ? {
            supabaseClient: runtimeSupabaseClient,
          }
        : {}),
      ...(emojiCoreWordResolver
        ? { isNotCoreWord: emojiCoreWordResolver }
        : {}),
      cacheKey: emojiCacheKey,
    });
  }

  async function traceClientEmoji(
    en_gloss: string,
    study_word?: string,
    study_lang?: string,
  ): Promise<EmojiTrace> {
    return traceEmoji(en_gloss, study_word, study_lang, {
      ...(runtimeSupabaseClient ? { supabaseClient: runtimeSupabaseClient } : {}),
      ...(emojiCoreWordResolver ? { isNotCoreWord: emojiCoreWordResolver } : {}),
      cacheKey: emojiCacheKey,
    });
  }

  async function generateClientEmojis(
    enGlosses: readonly string[],
  ): Promise<Record<string, string | null>> {
    // Kick off all shared support-data work here so callers do not need to
    // coordinate a separate preload. Exact emoji matches can still resolve
    // without waiting for the non-core-word request to finish.
    void preloadClientEmojiData().catch((error: unknown) => {
      console.warn("Unable to preload emoji support data:", error);
    });

    const uniqueGlosses = [...new Set(enGlosses.filter(Boolean))];
    const entries = await Promise.all(
      uniqueGlosses.map(async (gloss) => [
        gloss,
        await generateClientEmoji(gloss),
      ] as const),
    );
    return Object.fromEntries(entries);
  }

  async function preloadClientEmojiData(): Promise<EmojiRow[]> {
    const emojiRowsPromise = preloadEmojiData({
      ...(runtimeSupabaseClient
        ? { supabaseClient: runtimeSupabaseClient }
        : {}),
      cacheKey: emojiCacheKey,
    });
    if (!runtimeSupabaseClient) return emojiRowsPromise;

    // Compound/non-exact glosses consult the non-core-word set during emoji
    // generation. Warm that small shared dependency here so a view does not
    // discover and fetch it while it is trying to render individual tokens.
    const [emojiRows] = await Promise.all([
      emojiRowsPromise,
      loadNonCoreWords({ supabaseClient: runtimeSupabaseClient }).catch(
        (error: unknown) => {
          console.warn("Unable to preload non-core words for emojis:", error);
          return [];
        },
      ),
    ]);
    return emojiRows;
  }

  async function fetchAndGenClientGloss(input: {
    source_lang: string;
    source_word: string;
    target_lang: string;
    generateIfMissing?: boolean;
  }): Promise<GlossOutputData | null> {
    return fetchAndGenGloss(input, {
      ...(runtimeSupabaseClient
        ? {
            supabaseClient: runtimeSupabaseClient,
          }
        : {}),
      getOneWayWordExplicitations: (explicitationsInput) =>
        getOneWayWordExplicitations(explicitationsInput, {
          ...(runtimeSupabaseClient
            ? {
                supabaseClient: runtimeSupabaseClient,
              }
            : {}),
        }),
      generateEmojiForGloss: generateClientEmoji,
      ...(backendTarget === undefined ? {} : { backendTarget }),
      ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
    });
  }

  function getClientHancharDecomposition(
    literal: string,
  ): Promise<HancharDecomposition | null> {
    const normalizedLiteral = literal.trim();
    const cached = hancharDecompositionCache.get(normalizedLiteral);
    if (cached) return Promise.resolve(cached);

    const existingRequest = hancharDecompositionRequests.get(normalizedLiteral);
    if (existingRequest) return existingRequest;

    const request = getHancharDecomposition(normalizedLiteral, {
      ...(runtimeSupabaseClient
        ? { supabaseClient: runtimeSupabaseClient }
        : {}),
    }).then((result) => {
      if (result) hancharDecompositionCache.set(normalizedLiteral, result);
      return result;
    }).finally(() => {
      hancharDecompositionRequests.delete(normalizedLiteral);
    });
    hancharDecompositionRequests.set(normalizedLiteral, request);
    return request;
  }

  return {
    startAuth,
    get supabaseUserID() {
      return authState.supabaseUserID;
    },
    get userEmail() {
      return authState.userEmail;
    },
    get signedInStatus() {
      return authState.signedInStatus;
    },
    get enabledSubProd() {
      return authState.enabledSubProd;
    },
    refreshEnabledSubProd,
    subscribeAuthState,
    translationsCache,
    t9nCacheDatesBySC,
    fetchLocalization,
    createTransientTranslation,
    createOralToSignedTranslation,
    createSignedToOralTranslation,
    updateTranslationsCaches,
    getT9nCacheDateBySC,
    _updateT9nCacheDatesBySCs,
    retranslate,
    updateTranslationWithHumanEdit,
    annotationsByLangNTextCache,
    fetchAnnotation,
    createTransientAnnotation,
    reGenOwnerAnnotation,
    reAnnotateWithExistingData,
    loadWordExplicitationsRows: () =>
      loadWordExplicitationsRows({
        ...(runtimeSupabaseClient
          ? {
              supabaseClient: runtimeSupabaseClient,
            }
          : {}),
      }),
    getOneWayWordExplicitations: (input) =>
      getOneWayWordExplicitations(input, {
        ...(runtimeSupabaseClient
          ? {
              supabaseClient: runtimeSupabaseClient,
            }
          : {}),
      }),
    loadWordLists: () =>
      loadWordLists({
        ...(runtimeSupabaseClient
          ? { supabaseClient: runtimeSupabaseClient }
          : {}),
      }),
    loadWordListMetaData: () =>
      loadWordListMetaData({
        ...(runtimeSupabaseClient
          ? { supabaseClient: runtimeSupabaseClient }
          : {}),
      }),
    loadSBCacheWordListsForLang: (lang) =>
      loadSBCacheWordListsForLang(lang, {
        ...(runtimeSupabaseClient
          ? { supabaseClient: runtimeSupabaseClient }
          : {}),
      }),
    getDescendantL10nsOfWordLists: (wordListPks, focusLang) =>
      getDescendantL10nsOfWordLists(wordListPks, focusLang, {
        ...(runtimeSupabaseClient
          ? { supabaseClient: runtimeSupabaseClient }
          : {}),
      }),
    loadWordListMetaDataV3: (options = {}) =>
      loadWordListMetaDataV3({ ...options, supabaseClient: runtimeSupabaseClient }),
    loadWordListsV3: (lang, options = {}) =>
      loadWordListsV3(lang, { ...options, supabaseClient: runtimeSupabaseClient }),
    getWordListL10nV3: (listId, lang, options = {}) =>
      getWordListL10nV3(listId, lang, { ...options, supabaseClient: runtimeSupabaseClient }),
    getDescendantL10nsOfWordListsV3: (listIds, lang, options = {}) =>
      getDescendantL10nsOfWordListsV3(listIds, lang, { ...options, supabaseClient: runtimeSupabaseClient }),
    clearWordListsV3Cache: () => {
      if (runtimeSupabaseClient) clearWordListsV3Cache(runtimeSupabaseClient);
    },
    loadWordScoreKeys: (options = {}) =>
      loadWordScoreKeys({ ...options, supabaseClient: runtimeSupabaseClient }),
    getWordScores: (words, lang, scoreKeyId, options = {}) =>
      getWordScores(words, lang, scoreKeyId, { ...options, supabaseClient: runtimeSupabaseClient }),
    clearWordScoresCache: () => {
      if (runtimeSupabaseClient) clearWordScoresCache(runtimeSupabaseClient);
    },
    loadEmojiData: () =>
      loadEmojiData({
        ...(runtimeSupabaseClient
          ? {
              supabaseClient: runtimeSupabaseClient,
            }
          : {}),
        cacheKey: emojiCacheKey,
      }),
    preloadEmojiData: preloadClientEmojiData,
    generateEmoji: generateClientEmoji,
    traceEmoji: traceClientEmoji,
    generateEmojis: generateClientEmojis,
    isNotCoreWord: (word_lang, word, gloss) =>
      isNotCoreWord(word_lang, word, gloss, {
        ...(runtimeSupabaseClient
          ? {
              supabaseClient: runtimeSupabaseClient,
            }
          : {}),
      }),
    getSBWordsForWords: (word_lang, gloss_lang, words) =>
      getSBWordsForWords(word_lang, gloss_lang, words, { supabaseClient: runtimeSupabaseClient }),
    getSBWordsForLangDir: (word_lang, gloss_lang) =>
      getSBWordsForLangDir(word_lang, gloss_lang, {
        ...(runtimeSupabaseClient
          ? {
              supabaseClient: runtimeSupabaseClient,
            }
          : {}),
      }),
    refreshCoreSBWordsCache: (word_lang, gloss_lang) =>
      refreshCoreSBWordsCache(word_lang, gloss_lang, {
        ...(runtimeSupabaseClient
          ? {
              supabaseClient: runtimeSupabaseClient,
            }
          : {}),
      }),
    fetchAndGenGloss: fetchAndGenClientGloss,
    getHancharDecomposition: getClientHancharDecomposition,
    createWordExposureRow: (input) =>
      createWordExposureRowWithSupabase({
        supabaseClient: runtimeSupabaseClient,
        ...(authState.supabaseUserID
          ? { supabaseUserID: authState.supabaseUserID }
          : {}),
        ...input,
      }),
    addWORDExposureNow: (input) =>
      addWORDExposureNowWithSupabase({
        supabaseClient: runtimeSupabaseClient,
        ...(authState.supabaseUserID
          ? { supabaseUserID: authState.supabaseUserID }
          : {}),
        ...input,
      }),
    deleteWORDExposureRow: (input) =>
      deleteWORDExposureRowWithSupabase({
        supabaseClient: runtimeSupabaseClient,
        ...(authState.supabaseUserID
          ? { supabaseUserID: authState.supabaseUserID }
          : {}),
        ...input,
      }),
    getWORDExposureRow: (input) =>
      getWORDExposureRowWithSupabase({
        supabaseClient: runtimeSupabaseClient,
        ...(authState.supabaseUserID
          ? { supabaseUserID: authState.supabaseUserID }
          : {}),
        ...input,
      }),
  };
}
