"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AnnotatedText } from "../../core/annotation/types.js";
import type { SupabaseLingoDataClient } from "../../core/lingo-data-client.js";
import type { ContentReference } from "../../core/misc.js";
import { useOptionalLingopClientData } from "./lingop-client-data-provider.js";
import {
  getActiveVoiceForLang,
  preloadSpeech,
  speak,
  type APIVoiceAccessProfile,
  type ContentContext,
  type SpeechSynthTTSOptions,
} from "./speech-synth-tts.js";

export type SpeechPlaybackOptions = {
  apiVoiceAccessProfile?: APIVoiceAccessProfile | undefined;
  contentContext?: ContentContext | undefined;
  contentRef?: ContentReference | undefined;
  supabaseClient?: SupabaseLingoDataClient | undefined;
};

export type SpeechPlayback = {
  lang: string;
  active: string | null;
  unavailable: boolean;
  read: (id: string, text: string, wordSpans?: string[]) => Promise<void>;
  stop: () => void;
};

/** Recorded voices can reuse word boundaries only when they describe the utterance. */
export function speechWordSpans(text: string, annotation?: AnnotatedText) {
  return annotation?.lang_text === text ? annotation.tokens.map(token => token.text) : undefined;
}

/** Share one interruptible voice session across a group of labels. No eager voice lookup. */
export function useSpeechPlayback(lang: string, options: SpeechPlaybackOptions = {}): SpeechPlayback {
  return useSpeechSession(lang, options).playback;
}

function useSpeechSession(lang: string, {
  apiVoiceAccessProfile, contentContext, contentRef, supabaseClient,
}: SpeechPlaybackOptions) {
  const provider = useOptionalLingopClientData();
  const client = supabaseClient ?? provider?.supabaseClient;
  const profile = apiVoiceAccessProfile ?? provider?.apiVoiceAccessProfile ?? "NONE";
  const options = useMemo<SpeechSynthTTSOptions>(() => ({
    ...(client ? { supabaseClient: client } : {}),
    ...(provider ? {
      backendTarget: provider.backendTarget,
      useStagingBackend: provider.useStagingBackend,
      recordedVoices: provider.recordedVoices,
    } : {}),
  }), [provider, client]);

  // Recheck on every action in case the preference changed since the button appeared.
  const canSpeak = useCallback(async () => {
    const voice = await getActiveVoiceForLang(lang, profile, options);
    if (!voice) return false;
    if (voice.service === "RECORDING") return true;
    if (voice.service === "BROWSER") return typeof SpeechSynthesisUtterance !== "undefined";
    if (contentContext === "PUBLIC_CONTENT") return contentRef !== undefined;
    if (contentContext === "MEMBER_CONTENT") return client !== undefined;
    return contentContext === "LIMITED_TEMP_ANON";
  }, [lang, profile, options, contentContext, contentRef, client]);

  const makeRequest = useCallback((text: string) => ({
    text,
    lang,
    apiVoiceAccessProfile: profile,
    ...(contentContext ? { contentContext } : {}),
    ...(contentRef ? { ref: contentRef } : {}),
    ...options,
  }), [lang, profile, contentContext, contentRef, options]);

  const [active, setActive] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const inFlight = useRef<{
    id: string;
    text: string;
    controller: AbortController;
    promise: Promise<void>;
  } | null>(null);

  const stop = useCallback(() => {
    inFlight.current?.controller.abort();
    inFlight.current = null;
    setActive(null);
    setUnavailable(false);
  }, []);

  useEffect(() => {
    setActive(null);
    setUnavailable(false);
    return () => {
      inFlight.current?.controller.abort();
      inFlight.current = null;
    };
  }, [lang]);

  useEffect(() => {
    if (!unavailable) return;
    const timer = setTimeout(() => setUnavailable(false), 5000);
    return () => clearTimeout(timer);
  }, [unavailable]);

  const read = useCallback((id: string, text: string, wordSpans?: string[]) => {
    const previous = inFlight.current;
    if (previous?.id === id && previous.text === text) return previous.promise;
    previous?.controller.abort();
    const controller = new AbortController();
    const { signal } = controller;
    setActive(id);
    setUnavailable(false);

    async function play() {
      try {
        const available = await canSpeak();
        if (signal.aborted) return;
        if (!available) {
          setUnavailable(true);
          return;
        }
        await speak({
          ...makeRequest(text), signal,
          ...(wordSpans?.join("") === text ? { wordSpans } : {}),
        });
      } catch (error: unknown) {
        if (!signal.aborted) {
          setUnavailable(true);
          console.error("Could not play speech:", error);
        }
      } finally {
        if (!signal.aborted) {
          inFlight.current = null;
          setActive(null);
        }
      }
    }
    const promise = play();
    inFlight.current = { id, text, controller, promise };
    return promise;
  }, [canSpeak, makeRequest]);

  return { playback: { lang, active, unavailable, read, stop }, canSpeak, makeRequest };
}

type AnnotatedTextSpeechOptions = SpeechPlaybackOptions & {
  lang: string;
  text: string;
  annotation: AnnotatedText;
  showActionPlayAudio: boolean;
  shouldPreloadSpeech: boolean;
};

/** The audio button and imperative handle share playback state for this view. */
export function useAnnotatedTextSpeech({
  lang, text, annotation, showActionPlayAudio, shouldPreloadSpeech, ...options
}: AnnotatedTextSpeechOptions) {
  const { playback: { read, active }, canSpeak, makeRequest } = useSpeechSession(lang, options);
  const [langIsSpeakable, setLangIsSpeakable] = useState(false);

  useEffect(() => {
    if (!showActionPlayAudio) return;
    let cancelled = false;
    setLangIsSpeakable(false);
    void canSpeak()
      .then(available => {
        if (!cancelled) setLangIsSpeakable(available);
      })
      .catch((error: unknown) => {
        if (!cancelled) console.error("Error determining whether language is speakable:", error);
      });
    return () => { cancelled = true; };
  }, [canSpeak, showActionPlayAudio]);

  const triggerSpeechSynthesis = useCallback(
    () => read("annotation", text, speechWordSpans(text, annotation)), [read, text, annotation],
  );

  // Preloading can create cloud audio, so it is always opt-in.
  useEffect(() => {
    if (!shouldPreloadSpeech) return;
    let cancelled = false;
    void canSpeak()
      .then(available => available && !cancelled ? preloadSpeech(makeRequest(text)) : undefined)
      .catch((error: unknown) => {
        console.error("Could not preload annotated-text speech:", error);
      });
    return () => { cancelled = true; };
  }, [shouldPreloadSpeech, canSpeak, makeRequest, text]);

  return { langIsSpeakable, isSpeaking: active !== null, triggerSpeechSynthesis };
}
