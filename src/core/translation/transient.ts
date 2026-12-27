import type { BEApiBaseUrlOptions } from "../backend-api.js";
import { checkTransientTextLength } from "../language/transient-text-limits.js";
import type { Localization } from "../misc.js";
import { callTranslateCreateLimitedAnon, TranslationInputTooLongError } from "./api-client.js";
import {
  callTranslateOralToSignedLimitedAnon,
  callTranslateSignedToOralLimitedAnon,
  type OralToSignedTranslation,
  type SignedToOralTranslation,
} from "./sign-language-api-client.js";

type ClientOptions = BEApiBaseUrlOptions & { getAccessToken: () => Promise<string | null> };
type Translate<T> = (options: BEApiBaseUrlOptions & { accessToken?: string }) => Promise<T>;
type TextInput = { sourceLang: string; sourceText: string; targetLang: string };
type SignedInput = { sourceLang: string; sourceSignWordIds: number[]; targetLang: string };

/** One cache per client and translation direction. Failures can be retried. */
function createTranslationCache<T>(
  { getAccessToken, backendTarget, useStagingBackend }: ClientOptions,
  failureMessage: string,
) {
  const results = new Map<string, T>();
  const pending = new Map<string, Promise<T | null>>();

  async function load(key: string, translate: Translate<T>): Promise<T | null> {
    try {
      const accessToken = await getAccessToken();
      const result = await translate({
        ...(accessToken ? { accessToken } : {}),
        ...(backendTarget === undefined ? {} : { backendTarget }),
        ...(useStagingBackend === undefined ? {} : { useStagingBackend }),
      });
      results.set(key, result);
      return result;
    } catch (error) {
      if (error instanceof TranslationInputTooLongError) throw error;
      console.error(failureMessage, error);
      return null;
    } finally {
      pending.delete(key);
    }
  }

  // Keep this synchronous so concurrent callers receive the same promise.
  return function getOrCreate(key: string, translate: Translate<T>): Promise<T | null> {
    const cached = results.get(key);
    if (cached) return Promise.resolve(cached);
    const existing = pending.get(key);
    if (existing) return existing;

    const request = load(key, translate);
    pending.set(key, request);
    return request;
  };
}

export function createTransientTranslations(options: ClientOptions) {
  const getTextTranslation = createTranslationCache<Localization>(options, "callTranslateCreateLimitedAnon failed");
  const getOralToSigned = createTranslationCache<OralToSignedTranslation>(
    options, "callTranslateOralToSignedLimitedAnon failed",
  );
  const getSignedToOral = createTranslationCache<SignedToOralTranslation>(
    options, "callTranslateSignedToOralLimitedAnon failed",
  );

  function createTransientTranslation({ sourceLang, sourceText, targetLang }: TextInput) {
    const source = sourceLang.trim().toLowerCase();
    const target = targetLang.trim().toLowerCase();
    if (!source || !target || !sourceText.trim()) {
      console.error("createTransientTranslation requires source and target languages and non-empty text.");
      return Promise.resolve(null);
    }
    const lengthCheck = checkTransientTextLength({ lang: source, text: sourceText, kind: "input" });
    if (!lengthCheck.ok) {
      console.error(
        `createTransientTranslation text exceeds the input limit (${lengthCheck.exceeded}).`,
        lengthCheck,
      );
      return Promise.resolve(null);
    }

    const key = JSON.stringify([source, sourceText, target]);
    return getTextTranslation(key, async settings => {
      const generated = await callTranslateCreateLimitedAnon({
        source_lang: source, source_text: sourceText, target_lang: target, ...settings,
      });
      return {
        text: generated.targetText,
        l10n_lang: target,
        sourceContent: { owner_id: null, lang: source, text: sourceText, ref: null },
      };
    });
  }

  function createOralToSignedTranslation({ sourceLang, sourceText, targetLang }: TextInput) {
    const source = sourceLang.trim().toLowerCase();
    const target = targetLang.trim().toLowerCase();
    if (!source || !target || !sourceText.trim()) {
      console.error("createOralToSignedTranslation requires source and target languages and non-empty text.");
      return Promise.resolve(null);
    }

    const key = JSON.stringify([source, sourceText, target]);
    return getOralToSigned(key, settings => callTranslateOralToSignedLimitedAnon({
      source_lang: source, source_text: sourceText, target_lang: target, ...settings,
    }));
  }

  function createSignedToOralTranslation({ sourceLang, sourceSignWordIds, targetLang }: SignedInput) {
    const source = sourceLang.trim().toLowerCase();
    const target = targetLang.trim().toLowerCase();
    if (!source || !target || sourceSignWordIds.length === 0 ||
        !sourceSignWordIds.every(id => Number.isSafeInteger(id) && id > 0)) {
      console.error("createSignedToOralTranslation requires source and target languages and positive SignWord IDs.");
      return Promise.resolve(null);
    }

    const key = JSON.stringify([source, sourceSignWordIds, target]);
    return getSignedToOral(key, settings => callTranslateSignedToOralLimitedAnon({
      source_lang: source, source_signword_ids: sourceSignWordIds, target_lang: target, ...settings,
    }));
  }

  return { createTransientTranslation, createOralToSignedTranslation, createSignedToOralTranslation };
}
