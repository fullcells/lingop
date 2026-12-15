"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

type AnnotatedTextSpeechOptions = {
  lang: string;
  text: string;
  apiVoiceAccessProfile: APIVoiceAccessProfile | undefined;
  contentContext: ContentContext | undefined;
  contentRef: ContentReference | undefined;
  shouldPreloadSpeech: boolean;
  supabaseClient: SupabaseLingoDataClient | undefined;
};

/** The audio button and imperative handle share playback state for this view. */
export function useAnnotatedTextSpeech({
  lang,
  text,
  apiVoiceAccessProfile,
  contentContext,
  contentRef,
  shouldPreloadSpeech,
  supabaseClient,
}: AnnotatedTextSpeechOptions) {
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

  const [langIsSpeakable, setLangIsSpeakable] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const inFlight = useRef<Promise<void> | null>(null);

  // Check the active voice again on each action in case the selection changed.
  const canSpeak = useCallback(async () => {
    const voice = await getActiveVoiceForLang(lang, profile, options);
    if (!voice) return false;
    if (voice.service === "BROWSER") return true;

    // Cloud audio needs a lookup context. Anonymous temporary audio needs
    // neither a content reference nor a signed-in client.
    if (!contentContext) return false;
    if (contentContext === "PUBLIC_CONTENT") return contentRef !== undefined;
    if (contentContext === "MEMBER_CONTENT") return client !== undefined;
    return true;
  }, [lang, profile, options, contentContext, contentRef, client]);

  const makeRequest = useCallback(() => ({
    text,
    lang,
    apiVoiceAccessProfile: profile,
    ...(contentContext ? { contentContext } : {}),
    ...(contentRef ? { ref: contentRef } : {}),
    ...options,
  }), [text, lang, profile, contentContext, contentRef, options]);

  useEffect(() => {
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
  }, [canSpeak]);

  const triggerSpeechSynthesis = useCallback((): Promise<void> => {
    if (inFlight.current) return inFlight.current;

    async function play() {
      setIsSpeaking(true);
      try {
        if (await canSpeak()) await speak(makeRequest());
      } catch (error: unknown) {
        console.error("Could not play annotated-text speech:", error);
      } finally {
        inFlight.current = null;
        setIsSpeaking(false);
      }
    }
    inFlight.current = play();
    return inFlight.current;
  }, [canSpeak, makeRequest]);

  // Preloading can create cloud audio, so it is always opt-in.
  useEffect(() => {
    if (!shouldPreloadSpeech) return;
    void canSpeak()
      .then(available => available ? preloadSpeech(makeRequest()) : undefined)
      .catch((error: unknown) => {
        console.error("Could not preload annotated-text speech:", error);
      });
  }, [shouldPreloadSpeech, canSpeak, makeRequest]);

  return { langIsSpeakable, isSpeaking, triggerSpeechSynthesis };
}
