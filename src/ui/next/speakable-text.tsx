"use client";

import { forwardRef, useEffect, useId, useState, type ReactNode } from "react";
import type { AnnotatedText } from "../../core/annotation/types.js";
import { doesLangMainScriptHaveReadingGuide, type AnnotatedSpelling } from "../../core/language/index.js";
import type { TripleDisplayState } from "../types.js";
import { AnnotatedTextView, type AnnotatedTextStyle } from "./annotated-text.js";
import { speechWordSpans, type SpeechPlayback } from "./annotated-text-speech.js";
import { useOptionalUserLingoPrefsData } from "./user-lingo-prefs.js";

export type ReadingGuide = {
  annotatedText: AnnotatedText;
  preparedSpelling?: AnnotatedSpelling;
};

export type SpeakableTextProps = {
  playback: SpeechPlayback;
  /** Use the same id for multiple representations of the same reading. */
  readingId?: string;
  text: string;
  spokenText?: string;
  /** HTML language tag when it differs from the playback language code. */
  lang?: string;
  /** Optional accessible prefix in the surrounding UI language. */
  label?: string;
  tooltip?: string;
  guide?: ReadingGuide | undefined;
  showMainText?: boolean;
  showSpelling?: TripleDisplayState;
  align?: "start" | "center";
  singleLine?: boolean;
  astyle?: AnnotatedTextStyle;
  className?: string | undefined;
  textClassName?: string | undefined;
  textAttributes?: { [attribute: `data-${string}`]: string | undefined };
  /** Decorative content, e.g. an icon. Keep both slots free of interactive controls. */
  before?: ReactNode;
  /** Optional visual markup when there is no visible annotation. */
  children?: ReactNode;
};

function useLabelDisplay(lang: string, showSpelling?: TripleDisplayState) {
  const prefs = useOptionalUserLingoPrefsData();
  let visibility = showSpelling ?? prefs?.prefShowSpelling ?? "ALWAYS";
  if (!showSpelling && doesLangMainScriptHaveReadingGuide(lang)) {
    const optIn = lang === "th" || lang === "el";
    const enabled = optIn && prefs?.readingGuideLang !== lang ? false : prefs?.showMainTextReadingGuide;
    visibility = enabled ? "ALWAYS" : "NEVER";
  }
  return { visibility, main: prefs?.prefShowMainText ?? true };
}

/** A single keyboard target. Guides are visual, never part of the spoken or accessible text. */
export const SpeakableText = forwardRef<HTMLButtonElement, SpeakableTextProps>(function SpeakableText({
  playback, readingId, text, spokenText = text, lang = playback.lang, label, tooltip = label,
  guide, showMainText, showSpelling, align = "center", singleLine = false, astyle,
  className, textClassName, textAttributes, before, children,
}, ref) {
  const id = useId();
  const key = readingId ?? id;
  const { visibility, main } = useLabelDisplay(playback.lang, showSpelling);
  const showMain = showMainText ?? main;
  const matching = guide?.annotatedText.lang === playback.lang && guide.annotatedText.lang_text === text
    ? guide : undefined;

  function play() {
    void playback.read(key, spokenText, speechWordSpans(spokenText, matching?.annotatedText));
  }

  return (
    <button type="button" ref={ref} className={className} title={tooltip}
      aria-label={label ? undefined : text} lang={label ? undefined : lang}
      data-playing={playback.active === key} data-lingop-hint={visibility === "ON_HINT" && showMain || undefined}
      onClick={play}>
      {label && <span className="lingop-speech-label">{label} <span lang={lang}>{text}</span></span>}
      {before}
      <span className={textClassName} lang={lang} aria-hidden="true" {...textAttributes}>
        {matching && visibility !== "NEVER" ? (
          <AnnotatedTextView annotatedText={matching.annotatedText}
            {...(matching.preparedSpelling && { preparedSpelling: matching.preparedSpelling })}
            inlineLayout={singleLine ? "single-line" : "label"}
            showMainText={showMain} showSpelling="ALWAYS" showLocalMainTextReadingGuide
            showGlossText="NEVER" showGlossEmoji="NEVER" enableWordStreaks={false}
            localShouldFadeNonCoreWords={false}
            astyle={{
              mainTextColor: "inherit", spellingColor: showMain ? "var(--lingop-guide-color, currentColor)" : "inherit",
              mainTextFontWeight: "inherit", wordSpacing: 0, tokenPhonicsColumnGap: align === "start" ? ".14em" : "0",
              ...astyle, css: { justifyContent: align, ...astyle?.css },
            }} />
        ) : children ?? text}
      </span>
    </button>
  );
});

export type BilingualLabelProps = Pick<SpeakableTextProps,
  "playback" | "readingId" | "lang" | "tooltip" | "showSpelling" | "textClassName" | "astyle"
> & {
  label: string;
  translation: string;
  translationClass?: string | undefined;
  /** A static annotation for the translated label, e.g. from OAT. */
  prepared?: AnnotatedText | null;
  /** Optional local readings when the prepared annotation is missing or incomplete. */
  fallback?: (lang: string, text: string) => Promise<ReadingGuide | undefined>;
};

/** Keep OAT calls at the consumer's literal source site so preflight can discover the label. */
export function BilingualLabel({
  label, translation, prepared, fallback, translationClass, ...speech
}: BilingualLabelProps) {
  const { lang } = speech.playback;
  const { visibility } = useLabelDisplay(lang, speech.showSpelling);
  const [local, setLocal] = useState<ReadingGuide>();
  const ready = !!translation && translation !== "…";
  const exact = prepared?.lang === lang && prepared.lang_text === translation ? prepared : null;
  const complete = exact?.containsPhonetics && exact.tokens.some(t => t.isWord) &&
    exact.tokens.every(t => !t.isWord || t.phoneticToken?.some(part => part[1]));
  const resolve = ready && visibility !== "NEVER" && !complete && fallback;

  useEffect(() => {
    if (!resolve) return;
    let cancelled = false;
    void resolve(lang, translation).then(result => {
      if (!cancelled) setLocal(result);
    }).catch(() => { /* The translation stays readable and speakable. */ });
    return () => { cancelled = true; };
  }, [resolve, lang, translation]);

  if (!ready) return <>{label}</>;
  const localMatches = resolve && local?.annotatedText.lang === lang && local.annotatedText.lang_text === translation;
  const guide = localMatches ? local : exact ? { annotatedText: exact } : undefined;
  const bilingual = label !== translation;
  return (
    <>
      {bilingual && label}
      <SpeakableText {...speech} text={translation} guide={guide} align="start" showMainText
        className={bilingual ? translationClass : undefined} />
    </>
  );
}
