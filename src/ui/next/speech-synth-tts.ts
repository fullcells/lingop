import { segmentSpeechText } from "../../speech/text-segments.js";
import { rankBrowserVoices } from "../../speech/browser-voices.js";
export { BROWSER_VOICES_DEFAULTS, filterLowQualityMacVoices } from "../../speech/browser-voices.js";
import { ilike } from "../../core/misc.js";
import type { ContentReference } from "../../core/misc.js";
import { getAPIVoices, selectVoiceOptions, getSpeechFileURL, speakableTextFromDisplayText } from "../../speech/shared.js";
import type { SpeechSynthTTSVoice, SpeechSynthVoiceOptions, APIVoiceAccessProfile, ContentContext, SpeechSynthTTSOptions } from "../../speech/shared.js";
export { fetchSpeech, speakableTextFromDisplayText, API_VOICE_ACCESS_PROFILE__CAMPLINGOV1 } from "../../speech/shared.js";
export type { SpeechSynthTTSVoice, SpeechSynthVoiceOptions, APIVoiceAccessProfile, ContentContext, SpeechSynthTTSOptions, SpeechSynthSupabaseClient, AudioMetaRow, APICreateSpeechInput } from "../../speech/shared.js";

// 20260109: Note: .speak with ContentContext as MEMBER_CONTENT is untested atm.

export const LOCALSTORE_PREF_VOICE_SPEED = "UI_PREF_VOICE_SPEED";
const LOCALSTORE_PREF_VOICES = "UI_PREF_VOICES";
export const DEFAULT_USER_PREFERRED_VOICE_SPEED = 1.0;
export const MIN_USER_PREFERRED_VOICE_SPEED = 0.5;
export const MAX_USER_PREFERRED_VOICE_SPEED = 2.0;
let runtimeUserPreferredVoiceSpeed = DEFAULT_USER_PREFERRED_VOICE_SPEED;

let userPreferredVoices: Record<string, SpeechSynthTTSVoice> = {};
if (typeof window !== "undefined") {
  try {
    const storedVoices = JSON.parse(
      window.localStorage.getItem(LOCALSTORE_PREF_VOICES) ?? "{}",
    ) as unknown;
    if (
      storedVoices &&
      typeof storedVoices === "object" &&
      !Array.isArray(storedVoices)
    ) {
      userPreferredVoices = storedVoices as Record<
        string,
        SpeechSynthTTSVoice
      >;
    }
  } catch {
    // Ignore malformed or unavailable storage and retain runtime defaults.
  }
}

// ----------------------------------------------------
// VOICES (Browser, API, User-Preferred)

function getLocalStorageItem(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Reads Lingop's persisted speech speed, falling back safely on the server. */
export function getUserPreferredVoiceSpeed(): number {
  const storedSpeed = Number(getLocalStorageItem(LOCALSTORE_PREF_VOICE_SPEED));
  if (!Number.isFinite(storedSpeed) || storedSpeed <= 0) {
    return runtimeUserPreferredVoiceSpeed;
  }
  runtimeUserPreferredVoiceSpeed = Math.min(
    MAX_USER_PREFERRED_VOICE_SPEED,
    Math.max(MIN_USER_PREFERRED_VOICE_SPEED, storedSpeed),
  );
  return runtimeUserPreferredVoiceSpeed;
}

/** Validates and persists the speech speed used by browser and cloud playback. */
export function setUserPreferredVoiceSpeed(speed: number): number {
  const normalizedSpeed = Number.isFinite(speed)
    ? Math.min(
        MAX_USER_PREFERRED_VOICE_SPEED,
        Math.max(MIN_USER_PREFERRED_VOICE_SPEED, speed),
      )
    : DEFAULT_USER_PREFERRED_VOICE_SPEED;
  runtimeUserPreferredVoiceSpeed = normalizedSpeed;

  if (typeof window !== "undefined") {
    try {
      window.localStorage?.setItem(
        LOCALSTORE_PREF_VOICE_SPEED,
        String(normalizedSpeed),
      );
    } catch {
      // Storage may be unavailable in privacy modes; retain safe playback.
    }
  }
  return normalizedSpeed;
}

// BROWSER VOICES - ORDERED with DEFAULT FIRST (DEV-DESIRE)
let inFlightRawBrowserVoices: Promise<SpeechSynthesisVoice[]> | null = null;
let inFlightBrowserVoices: Promise<SpeechSynthTTSVoice[]> | null = null;
let inFlightVOICES: Promise<SpeechSynthTTSVoice[]> | null = null;
let browserVoiceLifecycleListenersInitialized = false;
let browserSpeechNeedsLifecycleRecovery = false;

function invalidateBrowserVoiceCache(): void {
  inFlightRawBrowserVoices = null;
  inFlightBrowserVoices = null;
  inFlightVOICES = null;
}

function ensureBrowserVoiceLifecycleListeners(): void {
  if (browserVoiceLifecycleListenersInitialized || typeof window === "undefined") return;
  browserVoiceLifecycleListenersInitialized = true;

  const invalidate = () => {
    invalidateBrowserVoiceCache();
    browserSpeechNeedsLifecycleRecovery = true;
  };
  window.addEventListener?.("focus", invalidate);
  window.addEventListener?.("pagehide", invalidate);
  window.addEventListener?.("pageshow", invalidate);

  if (typeof document !== "undefined") {
    document.addEventListener("freeze", invalidate);
    document.addEventListener("resume", invalidate);
    document.addEventListener("visibilitychange", invalidate);
  }
}

async function getRawBrowserVoices(timeoutMs = 2000): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || typeof window.speechSynthesis === "undefined") {
    return Promise.resolve([]);
  }
  ensureBrowserVoiceLifecycleListeners();
  const synth = window.speechSynthesis;

  if (inFlightRawBrowserVoices) return inFlightRawBrowserVoices;

  inFlightRawBrowserVoices = new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    let listeningWithEventTarget = false;
    let timeoutId: ReturnType<typeof setTimeout>;
    const cleanup = () => {
      clearTimeout(timeoutId);
      if (listeningWithEventTarget) {
        synth.removeEventListener("voiceschanged", tryLoad);
      } else if (synth.onvoiceschanged === tryLoad) {
        synth.onvoiceschanged = null;
      }
    };
    const tryLoad = () => {
      if (settled) return;
      const voices = synth.getVoices();
      if (voices.length) {
        settled = true;
        cleanup();
        resolve(rankBrowserVoices(voices));
      }
    };

    if (typeof synth.addEventListener === "function") {
      listeningWithEventTarget = true;
      synth.addEventListener("voiceschanged", tryLoad);
    } else if ("onvoiceschanged" in synth) {
      synth.onvoiceschanged = tryLoad;
    }
    timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      console.warn(`Timed out waiting for browser voices. Timeout duration: ${timeoutMs}`);
      resolve([]);
    }, timeoutMs);
    tryLoad();
  });
  return inFlightRawBrowserVoices;
}

async function getBrowserVoices(): Promise<SpeechSynthTTSVoice[]> {
  const rawBrowserVoices = await getRawBrowserVoices();
  if (inFlightBrowserVoices) return inFlightBrowserVoices;
  inFlightBrowserVoices = (async () => {
    const isMac = typeof navigator !== "undefined" &&
      (/Macintosh|Mac OS X/.test(navigator.userAgent) || /Mac/.test(navigator.platform));
    const selectableVoices = rankBrowserVoices(rawBrowserVoices, {
      isMacOS: isMac,
      preferredVoices: Object.values(userPreferredVoices)
        .filter(voice => voice.service === "BROWSER")
        .map(voice => ({ voiceURI: voice.voice_id, lang: voice.voice_lang })),
    });
    return selectableVoices.map((bv) => ({
      service: "BROWSER",
      voice_id: bv.voiceURI,
      voice_lang: bv.lang,
    }));
  })();
  return inFlightBrowserVoices;
}

// VOICES - i.e. Browser + API Voices
async function getVOICES(options: SpeechSynthTTSOptions = {}): Promise<SpeechSynthTTSVoice[]> { // ~10,000+ Voices
  if (inFlightVOICES) return inFlightVOICES;
  let request!: Promise<SpeechSynthTTSVoice[]>;
  request = (async () => {
    const [browserResult, apiResult] = await Promise.allSettled([
      getBrowserVoices(),
      getAPIVoices(options),
    ]);
    const browserVoices = browserResult.status === "fulfilled" ? browserResult.value : [];
    const apiVoices = apiResult.status === "fulfilled" ? apiResult.value : [];
    if (browserResult.status === "rejected") {
      console.warn("Could not load browser voices:", browserResult.reason);
      if (inFlightVOICES === request) invalidateBrowserVoiceCache();
    }
    if (apiResult.status === "rejected") {
      console.warn("Could not load API voices:", apiResult.reason);
      // Return browser voices now, but let the next lookup retry cloud voices.
      if (inFlightVOICES === request) inFlightVOICES = null;
    }
    return [...browserVoices, ...apiVoices];
  })();
  inFlightVOICES = request;
  return request;
}

export async function getVoiceOptionsForLang(
  lang: string,
  apiVoiceAccessProfile: APIVoiceAccessProfile,
  options: SpeechSynthTTSOptions = {},
): Promise<SpeechSynthVoiceOptions> {
  if (apiVoiceAccessProfile === "NONE") return selectVoiceOptions(lang, "NONE", await getBrowserVoices());
  const voices = await getVOICES(options);
  return selectVoiceOptions(lang, apiVoiceAccessProfile,
    options.recordedVoices?.length ? [...voices, ...options.recordedVoices] : voices);
}

// USER PREFERRED VOICES
// - ~ SideNote: In the past: USER_PREFERRED_VOICES was stored as localStorage.getItem("_KEY_FAV_WEB_VOICES").
export function updateUserPreferredVoice(lang: string, voice: SpeechSynthTTSVoice): void {
  const { service, voice_id, voice_lang } = voice;
  userPreferredVoices[lang] = { service, voice_id, voice_lang };
  inFlightBrowserVoices = null; // Reapply the novelty filter with the current explicit choices.
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LOCALSTORE_PREF_VOICES,
      JSON.stringify(userPreferredVoices),
    );
  } catch {
    // Keep the in-memory preference when browser storage is unavailable.
  }
}

// ----------------------------------------------------

// ----------------------------------------------------
// ACTIVE VOICE + SPEAK
export async function getActiveVoiceForLang(
  lang: string,
  apiVoiceAccessProfile: APIVoiceAccessProfile,
  options: SpeechSynthTTSOptions = {},
): Promise<SpeechSynthTTSVoice | null> {
  const voiceOptions = await getVoiceOptionsForLang(lang, apiVoiceAccessProfile, options);
  // 1. Return User-Preferred Voice if it's still available.
  const userPreferredVoice = userPreferredVoices[lang] ?? null;
  if (userPreferredVoice) {
    const current = voiceOptions.available.voices.find(v =>
      v.service === userPreferredVoice.service && v.voice_id === userPreferredVoice.voice_id && v.voice_lang === userPreferredVoice.voice_lang);
    if (current) return current;
  }
  // 2. Return first available voice.
  return voiceOptions.available.voices[0] ?? null;
}

export type SpeechPlaybackSource = {
  surface: "translation" | "example" | "word" | "annotation";
  sourceLang?: string;
  targetLang?: string;
};

export type SpeechPlaybackEvent = SpeechPlaybackSource & {
  phase: "requested" | "started";
  lang: string;
};

type PlaybackListener = (event: SpeechPlaybackEvent) => void;
const playbackListeners = new Set<PlaybackListener>();

/** Observe tagged speech and word playback without exposing the text or voice request. */
export function subscribeToSpeechPlayback(listener: PlaybackListener): () => void {
  playbackListeners.add(listener);
  return () => { playbackListeners.delete(listener); };
}

export type SpeechSynthSpeakRequest = {
  playbackSource?: SpeechPlaybackSource | undefined;
  text: string;
  lang: string;
  /** Word boundaries from an annotation, when available. */
  wordSpans?: string[] | undefined;
  /** Language for embedded CJK words in an English explanation. */
  embeddedLang?: string | undefined;
  /** Optional embedded-word voice, without changing saved preferences. */
  embeddedVoiceOverride?: SpeechSynthTTSVoice | undefined;
  /** Cancels the whole explanation, including subsequent language fragments. */
  signal?: AbortSignal | undefined;
  /** Reports loading until audio starts, and again when cloud playback buffers. */
  onLoadingChange?: ((isLoading: boolean) => void) | undefined;
  apiVoiceAccessProfile: APIVoiceAccessProfile;
  contentContext?: ContentContext | undefined;
  ref?: ContentReference | undefined;
  /** Plays an available voice without changing the user's saved preference. */
  voiceOverride?: SpeechSynthTTSVoice | undefined;
} & SpeechSynthTTSOptions;

let activeRecording: AbortController | null = null;

export async function speak({
  embeddedLang,
  embeddedVoiceOverride,
  onLoadingChange,
  playbackSource,
  ...request
}: SpeechSynthSpeakRequest): Promise<void> {
  // A newer speech request also replaces a dictionary lookup still in flight.
  activeRecording?.abort();
  const recordingSession = new AbortController();
  activeRecording = recordingSession;
  const word = request.ref && "file" in request.ref && request.ref.file === "WORDS";
  const source: SpeechPlaybackSource | undefined = playbackSource ?? (word ? { surface: "word" } : undefined);
  const listeners = source ? [...playbackListeners] : [];
  function report(phase: SpeechPlaybackEvent["phase"]) {
    if (!source || request.signal?.aborted || recordingSession.signal.aborted) return;
    // Whitelist metadata even when a JS caller passes extra properties.
    const { surface, sourceLang, targetLang } = source;
    for (const listener of listeners) {
      if (!playbackListeners.has(listener)) continue;
      try {
        listener({
          phase, lang: request.lang, surface,
          ...(sourceLang ? { sourceLang } : {}),
          ...(targetLang ? { targetLang } : {}),
        });
      } catch { /* Optional observers must not break playback. */ }
    }
  }
  let started = false;
  report("requested");
  const loading = (isLoading: boolean) => {
    if (isLoading && request.signal?.aborted) return;
    onLoadingChange?.(isLoading);
  };
  const onAbort = () => { recordingSession.abort(); loading(false); };
  request.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    for (const segment of segmentSpeechText({ ...request, embeddedLang })) {
      if (request.signal?.aborted) return;
      loading(true);
      const completed = await speakSingle({
        ...request,
        ...segment,
        recordingSignal: recordingSession.signal,
        // Only the engine callback signals playback. Abort and finally also
        // clear loading, and buffering or a new segment can resume it.
        onLoadingChange: (isLoading) => {
          if (!isLoading && !started) {
            started = true;
            report("started");
          }
          loading(isLoading);
        },
        voiceOverride: segment.lang === request.lang
          ? request.voiceOverride : embeddedVoiceOverride,
      });
      if (!completed) return;
    }
  } finally {
    recordingSession.abort();
    if (activeRecording === recordingSession) activeRecording = null;
    request.signal?.removeEventListener("abort", onAbort);
    loading(false);
  }
}

async function speakSingle({
  text,
  lang,
  apiVoiceAccessProfile,
  contentContext,
  ref,
  voiceOverride,
  recordingSignal,
  wordSpans,
  signal,
  onLoadingChange,
  ...options
}: SpeechSynthSpeakRequest & { recordingSignal: AbortSignal }): Promise<boolean> {
  if (signal?.aborted) return false;
  let voice: SpeechSynthTTSVoice | null = null;
  if (voiceOverride) {
    const voiceOptions = await getVoiceOptionsForLang(
      lang,
      apiVoiceAccessProfile,
      options,
    );
    voice = voiceOptions.available.voices.find(
      (candidate) =>
        candidate.service === voiceOverride.service &&
        candidate.voice_id === voiceOverride.voice_id &&
        candidate.voice_lang === voiceOverride.voice_lang,
    ) ?? null;
    if (!voice) {
      console.error(
        `Voice override '${voiceOverride.voice_id}' is not available for lang '${lang}' under the active voice-access profile.`,
      );
      return false;
    }
  } else {
    voice = await getActiveVoiceForLang(lang, apiVoiceAccessProfile, options);
  }
  if (!voice) {
    console.error(`Lang '${lang}' does not have an available voice.`);
    return false;
  }

  if (signal?.aborted) return false;

  if (voice.service === "RECORDING") {
    const source = options.recordedVoices?.find(v => v.voice_id === voice.voice_id && v.voice_lang === voice.voice_lang);
    if (!source) return false;
    const { playRecordingSequence } = await import("./recording-sequence.js");
    const spans = wordSpans?.join("") === text ? wordSpans : [text];
    return playRecordingSequence(source, spans, getUserPreferredVoiceSpeed(), recordingSignal, onLoadingChange);
  }

  // YUE OVERRIDE TO USE API VOICE IF AVAILABLE FOR PROBLEMATIC TEXTS // Potential Future: Browser Voices Improvement: 1. Brute forces-replace characters that should almost always be pronounced a certain way but are currently pronounced incorrectly [彈,近,抹]. 2. We feed in an optional AText - and use the 'spelling' there.
  if (!voiceOverride && ilike(lang, "yue")) {
    if (["覺", "彈", "近", "坐", "抹", "畫", "偈", "頂", "訂", "定", "正"].some((word) => text.includes(word))) {
      const voiceOptions = await getVoiceOptionsForLang(lang, apiVoiceAccessProfile, options);
      const cloudVoice = voiceOptions.available.defaultAPIVoice;
      if (cloudVoice) {
        return speakAPIVoice({ text, lang, contentContext, ref, voice: cloudVoice, signal, onLoadingChange, ...options });
      }
    }
  }

  // --- STANDARD -------------------------------

  // BROWSER VOICE
  if (voice.service == "BROWSER") {
    try {
      return await speakBrowserVoice(text, lang, voice, signal, onLoadingChange);
    } catch (error) {
      // NONE is a browser-only access contract, so recovery must not trigger a remote request.
      if (
        error instanceof BrowserSpeechStartTimeoutError &&
        apiVoiceAccessProfile !== "NONE" &&
        !voiceOverride
      ) {
        const voiceOptions = await getVoiceOptionsForLang(lang, apiVoiceAccessProfile, options);
        const fallbackVoice = voiceOptions.available.defaultAPIVoice;
        if (fallbackVoice) {
          return speakAPIVoice({
            text,
            lang,
            contentContext,
            ref,
            voice: fallbackVoice,
            signal,
            onLoadingChange,
            ...options,
          });
        }
      }
      throw error;
    }
  }
  // API VOICE
  return speakAPIVoice({ text, lang, contentContext, ref, voice, signal, onLoadingChange, ...options });
}

/**
 * PreloadSpeech - Fine to call this on any voice - it'll only 'Preload an Audio File' if its API-Speech (as opposed to Browser-Speech).
 */
export async function preloadSpeech({
  text,
  lang,
  apiVoiceAccessProfile,
  contentContext,
  ref,
  ...options
}: {
  text: string;
  lang: string;
  apiVoiceAccessProfile: APIVoiceAccessProfile;
  contentContext?: ContentContext | undefined;
  ref?: ContentReference | undefined;
} & SpeechSynthTTSOptions): Promise<void> {
  const voice = await getActiveVoiceForLang(lang, apiVoiceAccessProfile, options);
  if (!voice) {
    console.error(`Lang '${lang}' does not have an available voice.`);
    return;
  }
  if (voice.service === "BROWSER" || voice.service === "RECORDING") return;
  // Get SpeechFileURL
  const fileURL = await getSpeechFileURL({ text, lang, contentContext, ref, voice, ...options });
  if (!fileURL) return;
  // Preload SpeechFile
  try {
    await preloadSpeechFile(fileURL);
  } catch (err) {
    console.error("Could not preload speech file:", err);
  }
}

const audioPreloadCache = new Map<string, HTMLAudioElement>(); // Note: May need to Restrict the Max Size of this (clearing older ones as we go)
const audioPreloadInFlight = new Map<string, Promise<HTMLAudioElement>>();
async function preloadSpeechFile(fileURL: string): Promise<HTMLAudioElement> {
  // Reuse if already preloaded
  const cached = audioPreloadCache.get(fileURL);
  if (cached) return cached;

  const inFlight = audioPreloadInFlight.get(fileURL);
  if (inFlight) return inFlight;

  const preloadPromise = (async () => {
    const audio = new Audio();
    audio.preload = "auto";
    audio.src = fileURL;

    await new Promise<void>((resolve, reject) => {
      audio.oncanplaythrough = () => resolve(); // enough buffered to play through
      audio.onerror = () => reject(new Error(`Failed to preload audio: ${fileURL}`));
      audio.load(); // triggers fetch/buffering
    });

    audioPreloadCache.set(fileURL, audio);
    return audio;
  })();

  audioPreloadInFlight.set(fileURL, preloadPromise);
  try {
    return await preloadPromise;
  } finally {
    if (audioPreloadInFlight.get(fileURL) === preloadPromise) {
      audioPreloadInFlight.delete(fileURL);
    }
  }
}

async function playSpeechFile(
  fileURL: string,
  signal?: AbortSignal,
  onLoadingChange?: (isLoading: boolean) => void,
): Promise<boolean> {
  onLoadingChange?.(true);
  const audio = audioPreloadCache.get(fileURL) ?? await preloadSpeechFile(fileURL);
  if (signal?.aborted) return false;
  // If this same element was played before, reset it
  audio.currentTime = 0;
  // Speed
  audio.playbackRate = getUserPreferredVoiceSpeed();
  // Play
  return new Promise<boolean>((resolve) => {
    const cleanup = () => {
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("waiting", onWaiting);
      signal?.removeEventListener("abort", onAbort);
    };

    const onPlaying = () => onLoadingChange?.(false);
    const onWaiting = () => onLoadingChange?.(true);
    const onEnded = () => {
      cleanup();
      resolve(true);
    };
    const onError = (e: Event) => {
      console.error("Audio playback failed", fileURL, e);
      cleanup();
      resolve(false);
    };

    const onAbort = () => {
      cleanup();
      audio.pause();
      resolve(false);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("waiting", onWaiting);
    audio.addEventListener("ended", onEnded, { once: true });
    audio.addEventListener("error", onError, { once: true });

    audio.play().catch((err: unknown) => {
      console.error("audio.play() failed", fileURL, err);
      cleanup();
      resolve(false);
    });
  });
}

async function speakAPIVoice({
  text,
  lang,
  contentContext,
  ref,
  voice,
  signal,
  onLoadingChange,
  ...options
}: {
  text: string;
  lang: string;
  contentContext?: ContentContext | undefined;
  ref?: ContentReference | undefined;
  voice: SpeechSynthTTSVoice;
  signal?: AbortSignal | undefined;
  onLoadingChange?: ((isLoading: boolean) => void) | undefined;
} & SpeechSynthTTSOptions): Promise<boolean> {
  onLoadingChange?.(true);
  // Get SpeechFileURL
  const fileURL = await getSpeechFileURL({ text, lang, contentContext, ref, voice, ...options });
  if (!fileURL || signal?.aborted) return false;
  // Play Speech File
  try {
    return await playSpeechFile(fileURL, signal, onLoadingChange);
  } catch (err) {
    console.error("Could not play speech file:", err);
    return false;
  }
}

// Browser speech engines can take more than a second to start on their first
// use, particularly just after loading or refreshing the system voice list.
const BROWSER_SPEECH_START_TIMEOUT_MS = 3000;
const BROWSER_SPEECH_RESET_SETTLE_MS = 120;

class BrowserSpeechStartTimeoutError extends Error {
  constructor() {
    super(`Browser speech synthesis did not start within ${BROWSER_SPEECH_START_TIMEOUT_MS}ms.`);
    this.name = "BrowserSpeechStartTimeoutError";
  }
}

async function resetBrowserSpeechSynthesis(): Promise<void> {
  speechSynthesis.cancel();
  speechSynthesis.resume();
  browserSpeechNeedsLifecycleRecovery = false;

  // Chrome updates its speech queue asynchronously. Let the canceled queue
  // settle before submitting the replacement utterance so streamed voices do
  // not lose their first audio frames.
  await new Promise<void>((resolve) => {
    setTimeout(resolve, BROWSER_SPEECH_RESET_SETTLE_MS);
  });
}

async function speakBrowserUtterance(
  text: string,
  voice: SpeechSynthesisVoice,
  rate: number,
  signal?: AbortSignal,
  onLoadingChange?: (isLoading: boolean) => void,
): Promise<boolean> {
  if (signal?.aborted) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  utterance.rate = rate;

  return new Promise<boolean>((resolve, reject) => {
    let started = false;
    let settled = false;
    const cleanup = () => {
      clearTimeout(startTimeoutId);
      signal?.removeEventListener("abort", onAbort);
      utterance.onstart = null;
      utterance.onend = null;
      utterance.onerror = null;
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      speechSynthesis.cancel();
      resolve(false);
    };
    const startTimeoutId = setTimeout(() => {
      if (settled || started) return;
      settled = true;
      cleanup();
      reject(new BrowserSpeechStartTimeoutError());
    }, BROWSER_SPEECH_START_TIMEOUT_MS);

    utterance.onstart = () => {
      started = true;
      clearTimeout(startTimeoutId);
      onLoadingChange?.(false);
    };
    utterance.onend = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!started) {
        reject(new BrowserSpeechStartTimeoutError());
        return false;
      }
      resolve(true);
    };
    utterance.onerror = (event) => {
      if (settled) return;
      settled = true;
      cleanup();
      // Starting speech elsewhere intentionally interrupts the current
      // utterance. Treat that as normal early completion so callers can clear
      // their playback state without masking genuine synthesis failures.
      if (event.error === "interrupted" || event.error === "canceled") {
        resolve(false);
        return false;
      }
      reject(new Error(`Browser speech synthesis failed: ${event.error}`, { cause: event }));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    speechSynthesis.speak(utterance);
  });
}

async function speakBrowserVoice(
  text: string,
  lang: string,
  voice: SpeechSynthTTSVoice,
  signal?: AbortSignal,
  onLoadingChange?: (isLoading: boolean) => void,
): Promise<boolean> {
  if (signal?.aborted) return false;
  if (typeof speechSynthesis === "undefined" || typeof SpeechSynthesisUtterance === "undefined") {
    console.error("Browser speech synthesis is not available.");
    return false;
  }

  // Get browser voice
  const rawBrowserVoices = await getRawBrowserVoices();
  let speechSynthVoice = rawBrowserVoices.find((bv) => bv.voiceURI == voice.voice_id);
  if (!speechSynthVoice) {
    throw new Error(`Browser voice could not be resolved: ${voice.voice_id}`);
  } // shouldn't happen

  // Process Text - (currently replace "_" sequences)
  text = speakableTextFromDisplayText({ lang, text });

  // Override Texts
  if (ilike(lang, "ja")) {
    if (text == "何") text = "なに"; // This forces it to pronounce it as "なに".
    if (text == "男" && voice.voice_id == "Google 日本語") {
      text = "男。"; // This forces it to pronounce it as "おとこ" as opposed to just "お".
    }
  }

  const speed = getUserPreferredVoiceSpeed();

  // An unconditional cancel/restart clips the beginning of some streamed
  // Google voices on repeated playback. Keep the reset behavior that Chrome
  // needs after page lifecycle changes and when interrupting an active queue,
  // while allowing ordinary idle replays to reuse the healthy audio pipeline.
  if (
    browserSpeechNeedsLifecycleRecovery ||
    speechSynthesis.speaking ||
    speechSynthesis.pending ||
    speechSynthesis.paused
  ) {
    await resetBrowserSpeechSynthesis();
  }

  // If Chrome accepts the utterance but never starts it, discard cached voice
  // objects, reset the engine, and retry once with a fresh voice object.
  try {
    return await speakBrowserUtterance(text, speechSynthVoice, speed, signal, onLoadingChange);
  } catch (error) {
    if (signal?.aborted) return false;
    if (!(error instanceof BrowserSpeechStartTimeoutError)) throw error;

    await resetBrowserSpeechSynthesis();
    invalidateBrowserVoiceCache();
    const refreshedBrowserVoices = await getRawBrowserVoices();
    speechSynthVoice = refreshedBrowserVoices.find((bv) => bv.voiceURI == voice.voice_id);
    if (!speechSynthVoice) {
      throw new Error(`Browser voice could not be reacquired: ${voice.voice_id}`, { cause: error });
    }
    return await speakBrowserUtterance(text, speechSynthVoice, speed, signal, onLoadingChange);
  }
}

export function speechVoiceDisplayName(voice: SpeechSynthTTSVoice): string {
  if (voice.displayName) return voice.displayName;
  if (voice.service === "HKILANG" && voice.voice_id === "hkilang-hak-hk-male-v1") return "HKILANG (Hong Kong Hakka)";
  return prettifyVoiceId(voice.voice_id);
}

export function prettifyVoiceId(voice_id: string): string {
  let prettyVoiceId = voice_id;
  prettyVoiceId = prettyVoiceId.split(":")[0]!; // remove `:DragonNeural…` suffix
  prettyVoiceId = prettyVoiceId.split("-").pop() ?? ""; // remove `af-ZA-` prefix
  prettyVoiceId = prettyVoiceId.replace(/([a-z])([A-Z])/g, "$1 $2"); // Add a space between sequential lowercase and UPPERCASE (e.g. "JohnDoe" => "John Doe")
  return prettyVoiceId.trim();
}

// LIKELY FUTURE STUFF:
// export async function getAPISpeechFileDownloadLink(text:string, lang:string, apiVoiceAccessProfile:APIVoiceAccessProfile) {}
// export async function preloadAPISpeechFile(text:string, lang:string, apiVoiceAccessProfile:APIVoiceAccessProfile) {}

// ----------------------------------------------------
// [OPTIONAL] INIT when this file utils/speechSynthTTS is imported into a page - invoked exactly once (per browser tab/page load) // Otherwise, this will just naturally trigger when downstream functions are called anyway.
// In lingop this is explicit to avoid fetch/window side effects during Next SSR imports.
export async function initSpeechSynthTTS(options: SpeechSynthTTSOptions = {}): Promise<void> {
  await getVOICES(options);
  // console.log(`VOICES:`, VOICES);
}

// ----------------------------------------------------
// ----------------------------------------------------
