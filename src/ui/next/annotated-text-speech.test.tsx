import { createRef } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AnnotatedTextView, type AnnotatedTextViewHandle } from "./annotated-text.js";
import * as speech from "./speech-synth-tts.js";

const annotation = {
  lang: "en", lang_text: "One", tokens: [{ text: "One", isWord: 1 }],
  containsGloss: false, containsPhonetics: false, ref: null, owner_id: null,
};
const voice = { service: "GOOGLE", voice_id: "test", voice_lang: "en-US" } as const;
let tree: ReactTestRenderer;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("SpeechSynthesisUtterance", class {});
  vi.spyOn(speech, "getActiveVoiceForLang").mockResolvedValue(voice);
  vi.spyOn(speech, "preloadSpeech").mockResolvedValue(undefined);
  vi.spyOn(speech, "speak").mockResolvedValue(undefined);
});

afterEach(async () => {
  await act(async () => tree.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("uses the same public content for preload and playback and shares overlapping requests", async () => {
  const ref = createRef<AnnotatedTextViewHandle>();
  const contentRef = { file: "lingodex" } as const;
  await act(async () => {
    tree = create(<AnnotatedTextView ref={ref} annotatedText={annotation} shouldPreloadSpeech
      apiVoiceAccessProfile="ALL" contentContext_forAPISpeech="PUBLIC_CONTENT"
      contentRef_forAPISpeech={contentRef} />);
  });
  const request = {
    text: "One", lang: "en", apiVoiceAccessProfile: "ALL",
    contentContext: "PUBLIC_CONTENT", ref: contentRef,
  };
  expect(speech.preloadSpeech).toHaveBeenCalledExactlyOnceWith(request);
  await act(async () => {
    const first = ref.current!.triggerSpeechSynthesis();
    expect(ref.current!.triggerSpeechSynthesis()).toBe(first);
    await first;
  });
  expect(speech.speak).toHaveBeenCalledExactlyOnceWith({
    ...request, signal: expect.any(AbortSignal), wordSpans: ["One"],
  });
});

it("requires a reference for public cloud audio but allows a local browser voice", async () => {
  const ref = createRef<AnnotatedTextViewHandle>();
  await act(async () => {
    tree = create(<AnnotatedTextView ref={ref} annotatedText={annotation}
      contentContext_forAPISpeech="PUBLIC_CONTENT" shouldPreloadSpeech showActionPlayAudio />);
  });
  expect(tree.root.findAllByType("button")).toHaveLength(0);
  await act(async () => ref.current!.triggerSpeechSynthesis());
  expect(speech.preloadSpeech).not.toHaveBeenCalled();
  expect(speech.speak).not.toHaveBeenCalled();

  vi.mocked(speech.getActiveVoiceForLang).mockResolvedValue({ ...voice, service: "BROWSER" });
  await act(async () => {
    tree.update(<AnnotatedTextView ref={ref} annotatedText={annotation} showActionPlayAudio />);
  });
  expect(tree.root.findByType("button").props["aria-label"]).toBe("Play audio");
  await act(async () => ref.current!.triggerSpeechSynthesis());
  expect(speech.speak).toHaveBeenCalledExactlyOnceWith({
    text: "One", lang: "en", apiVoiceAccessProfile: "NONE", signal: expect.any(AbortSignal), wordSpans: ["One"],
  });
  expect(speech.preloadSpeech).not.toHaveBeenCalled();
});

it("uses the spoken expansion for both preload and playback without changing display or token boundaries", async () => {
  const ref = createRef<AnnotatedTextViewHandle>();
  await act(async () => {
    tree = create(<AnnotatedTextView ref={ref} annotatedText={annotation} spokenText="One kilometre"
      shouldPreloadSpeech apiVoiceAccessProfile="ALL" contentContext_forAPISpeech="LIMITED_TEMP_ANON" />);
  });
  expect(tree.root.findByProps({ className: "main-text" }).children).toEqual(["One"]);
  await act(async () => ref.current!.triggerSpeechSynthesis());
  const request = {
    text: "One kilometre", lang: "en", apiVoiceAccessProfile: "ALL", contentContext: "LIMITED_TEMP_ANON",
  };
  expect(speech.preloadSpeech).toHaveBeenCalledExactlyOnceWith(request);
  expect(speech.speak).toHaveBeenCalledExactlyOnceWith({ ...request, signal: expect.any(AbortSignal) });
});
