import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AnnotatedText } from "../../core/annotation/types.js";
import { AnnotatedTextView } from "./annotated-text.js";
import { useSpeechPlayback, type SpeechPlayback } from "./annotated-text-speech.js";
import { BilingualLabel, SpeakableText } from "./speakable-text.js";
import * as speech from "./speech-synth-tts.js";
import { UserLingoPrefsDataProvider } from "./user-lingo-prefs.js";

vi.mock("../../oat/react/index.js", () => ({ useOAT: () => ({ OAT: (text: string) => text }) }));

const cat: AnnotatedText = {
  lang: "yue", lang_text: "貓", containsPhonetics: true, containsGloss: false, ref: null, owner_id: null,
  tokens: [{ text: "貓", isWord: 1, phoneticToken: [["貓", "maau1"]] }],
};
const recording = { service: "RECORDING", voice_id: "test", voice_lang: "yue" } as const;
let tree: ReactTestRenderer;
let playback: SpeechPlayback;
function Labels({ lang = "yue" }: { lang?: string }) {
  playback = useSpeechPlayback(lang);
  return (
    <>
      <SpeakableText playback={playback} readingId="first" text="貓" guide={{ annotatedText: cat }} />
      <SpeakableText playback={playback} readingId="second" text="2" spokenText="二" />
    </>
  );
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(speech, "getActiveVoiceForLang").mockResolvedValue(recording);
  vi.spyOn(speech, "speak").mockResolvedValue(undefined);
  vi.spyOn(speech, "preloadSpeech").mockResolvedValue(undefined);
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("does no voice work for passive inline annotations and uses matching spans for recordings", async () => {
  await act(async () => { tree = create(<Labels />); });
  expect(speech.getActiveVoiceForLang).not.toHaveBeenCalled();
  expect(speech.preloadSpeech).not.toHaveBeenCalled();
  const buttons = tree.root.findAllByType("button");
  expect(buttons).toHaveLength(2);
  expect(buttons[0].props["aria-label"]).toBe("貓");
  expect(buttons[0].findAllByProps({ role: "button" })).toHaveLength(0);
  await act(async () => buttons[0].props.onClick());
  expect(speech.speak).toHaveBeenCalledExactlyOnceWith({
    lang: "yue", text: "貓", apiVoiceAccessProfile: "NONE", signal: expect.any(AbortSignal), wordSpans: ["貓"],
  });
  await act(async () => buttons[1].props.onClick());
  expect(vi.mocked(speech.speak).mock.calls[1][0]).toMatchObject({ text: "二" });
  expect(vi.mocked(speech.speak).mock.calls[1][0]).not.toHaveProperty("wordSpans");
});

it("cancels lookup and playback without a late completion clearing a newer reading", async () => {
  let finish!: () => void;
  vi.mocked(speech.speak).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockImplementation(() => new Promise(() => {}));
  await act(async () => { tree = create(<Labels />); });
  await act(async () => {
    void playback.read("cancelled", "一");
    void playback.read("current", "二");
  });
  expect(speech.speak).toHaveBeenCalledTimes(1);
  const signal = (index: number) => vi.mocked(speech.speak).mock.calls[index][0].signal!;
  expect(signal(0).aborted).toBe(false);
  await act(async () => { void playback.read("next", "三"); });
  expect(signal(0).aborted).toBe(true);
  await act(async () => finish());
  expect(playback.active).toBe("next");
  await act(async () => playback.stop());
  expect(signal(1).aborted).toBe(true);
  expect(playback.active).toBeNull();
  expect(playback.unavailable).toBe(false);
  await act(async () => { void playback.read("first", "貓"); });
  await act(async () => tree.update(<Labels lang="ja" />));
  expect(signal(2).aborted).toBe(true);
  expect(playback.active).toBeNull();
  await act(async () => { void playback.read("first", "猫"); });
  await act(async () => tree.unmount());
  expect(signal(3).aborted).toBe(true);
});

it("reports unavailable voices and never grants an implicit cloud context", async () => {
  await act(async () => { tree = create(<Labels />); });
  for (const voice of [null, { ...recording, service: "GOOGLE" as const }, { ...recording, service: "BROWSER" as const }]) {
    vi.mocked(speech.getActiveVoiceForLang).mockResolvedValueOnce(voice);
    await act(async () => playback.read("first", "貓"));
    expect(playback.unavailable).toBe(true);
    expect(speech.speak).not.toHaveBeenCalled();
  }
  await act(async () => playback.read("first", "貓"));
  expect(playback.unavailable).toBe(false);
});

it("keeps one speakable translation, skips disabled work and ignores stale label results", async () => {
  let finish!: () => void;
  const fallback = vi.fn(() => new Promise<{ annotatedText: AnnotatedText }>(resolve => {
    finish = () => resolve({ annotatedText: cat });
  }));
  function Title({ text, prepared, hidden }: { text: string; prepared?: AnnotatedText; hidden?: boolean }) {
    const session = useSpeechPlayback("yue");
    return <BilingualLabel playback={session} label="Cat" translation={text} fallback={fallback}
      prepared={prepared} showSpelling={hidden ? "NEVER" : "ALWAYS"} />;
  }
  await act(async () => { tree = create(<Title text="…" />); });
  expect(tree.toJSON()).toBe("Cat");
  await act(async () => tree.update(<Title text="貓" prepared={cat} />));
  expect(tree.root.findByType(AnnotatedTextView).props.annotatedText).toBe(cat);
  await act(async () => tree.update(<Title text="貓" hidden />));
  expect(tree.root.findAllByType(AnnotatedTextView)).toHaveLength(0);
  await act(async () => tree.root.findByType("button").props.onClick());
  expect(speech.speak).toHaveBeenCalledWith(expect.objectContaining({ text: "貓" }));
  expect(fallback).not.toHaveBeenCalled();
  await act(async () => tree.update(<Title text="貓" prepared={{ ...cat, lang: "ja" }} />));
  expect(fallback).toHaveBeenCalledWith("yue", "貓");
  const resolveOld = finish;
  await act(async () => tree.update(<Title text="狗" prepared={cat} />));
  await act(async () => resolveOld());
  expect(tree.root.findAllByType(AnnotatedTextView)).toHaveLength(0);
  expect(tree.root.findByType("button").props["aria-label"]).toBe("狗");
  await act(async () => tree.update(<Title text="貓" />));
  await act(async () => finish());
  expect(tree.root.findByType(AnnotatedTextView).props.annotatedText).toBe(cat);
  await act(async () => tree.update(<Title text="Cat" hidden />));
  expect(tree.root.findAllByType("button")).toHaveLength(1);
  expect(tree.toJSON()).toMatchObject({ type: "button" });
});

it("resolves label hints from preferences and keeps pronunciation-only content visible", () => {
  function Example({ main }: { main: boolean }) {
    const session = useSpeechPlayback("yue");
    return (
      <UserLingoPrefsDataProvider focusLang="yue" defaultPrefs={{ prefShowSpelling: "ON_HINT", prefShowMainText: main }}>
        <SpeakableText playback={session} text="貓" guide={{ annotatedText: cat }} singleLine />
      </UserLingoPrefsDataProvider>
    );
  }
  const withMain = renderToStaticMarkup(<Example main />);
  expect(withMain).toContain('data-lingop-hint="true"');
  expect(withMain).toContain('data-inline-layout="single-line"');
  const guideOnly = renderToStaticMarkup(<Example main={false} />);
  expect(guideOnly).not.toContain("data-lingop-hint");
  expect(guideOnly).not.toContain('class="main-text"');
  expect(guideOnly).toContain('class="phonic-spelling"');
});

it("keeps responsive guide and base rows separate above and below the text", () => {
  for (const below of [false, true]) {
    const html = renderToStaticMarkup(<AnnotatedTextView annotatedText={cat} inlineLayout="label"
      astyle={{ spellingOnBottom: below, spellingCSS: { fontSize: "1rem" }, mainTextCSS: { fontSize: "2rem" } }} />);
    expect(html).not.toContain("<div");
    expect(html).toContain('data-inline-layout="label"');
    expect(html.match(/class="main-text"[^>]+/)?.[0]).toContain("grid-area:" + (below ? 1 : 2) + " / 1");
    expect(html.match(/class="phonic-spelling"[^>]+/)?.[0]).toContain("grid-area:" + (below ? 2 : 1) + " / 1");
    expect(html).toContain("font-size:1rem");
    expect(html).toContain("font-size:2rem");
  }
});
