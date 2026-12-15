"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ForwardedRef,
  type ReactNode,
} from "react";

import {
  getTokenEnglishGloss,
  inlineTokenPadding,
  isVisible,
  isWordToken,
  layoutAnnotatedTokensWithLineBreaks,
  phoneticPartToSpelling,
} from "../annotated-text-utils.js";
export { groupAnnotatedTokensToPreventWidows } from "../annotated-text-utils.js";

import { createViewReadiness } from "./annotated-text-ready.js";
import { observePhonemeGuides } from "./phoneme-guides.js";
import { browserColorEmojiFont, type SystemColorEmojiFont } from "./emoji-platform.js";
import { GlossEmojiGlyphs } from "./gloss-emoji.js";
import type { GlossEmojiOptions } from "../gloss-emoji.js";

import { prepareDisplayText, displayParts, type DisplayPart } from "../annotated-text-model.js";
import { matchingSpelling } from "../../core/language/spelling-display.js";
import type {
  AnnotatedText,
  AnnotatedToken,
  ATokenSubMorphemes,
  PhoneticPart,
  PhoneticToken,
} from "../../core/annotation/types.js";
import {
  doesLangMainScriptHaveReadingGuide,
  getLang,
  getLangScript,
  getMainScriptReadingGuideToken,
  getAnnotatedSpelling,
  type AnnotatedSpelling,
  getWordExplanationsForWord,
  isLangWordSpaced,
  SpellingSystemsByLang,
  SpellingSystem,
  defaultEnglishPreferences,
  englishReadingKey,
  isCampEnglishSystem,
  selectedEnglishReading,
  type EnglishReading,
} from "../../core/language/index.js";
import {
  type LingoDataClient,
  type SupabaseLingoDataClient,
} from "../../core/lingo-data-client.js";
import {
  ilike,
  type ContentReference,
} from "../../core/misc.js";
import type { TripleDisplayState } from "../types.js";
import {
  captureAnnotatedTextImage,
  downloadAnnotatedTextImage,
  type AnnotatedTextImageData,
} from "./annotated-text-image.js";
import {
  useLingopClientDataOrCreate,
  useOptionalLingopClientData,
} from "./lingop-client-data-provider.js";
import * as speechSynthTTS from "./speech-synth-tts.js";
import type {
  APIVoiceAccessProfile,
  ContentContext,
  SpeechSynthTTSOptions,
  SpeechSynthTTSVoice,
} from "./speech-synth-tts.js";
import { useOptionalUserLingoPrefsData } from "./user-lingo-prefs.js";
import { useOptionalUserWordStreaksData } from "./user-word-streaks.js";
import type { L10nWordDetailHandler } from "./l10n-word-detail-types.js";

export type { AnnotatedTextImageData } from "./annotated-text-image.js";

export type AnnotatedTextViewHandle = {
  /** Wait for this committed view to be measurable. Superseded renders reject with AbortError. */
  whenReady: () => Promise<void>;
  requestDownloadImage: (index: number) => Promise<void>;
  requestImageData: (
    scale?: number,
  ) => Promise<AnnotatedTextImageData | undefined>;
  requestHTMLTableExport: () => Promise<string>;
  triggerSpeechSynthesis: () => Promise<void>;
  getSpelling: () => string | null;
};

export type GlossPlacement = "bottom" | "left" | "top" | "right";

export type AnnotatedTextActionsPlacement =
  | "LEFT_RIGHT"
  | "TOP"
  | "BOTTOM"
  | "RIGHT_LEFT";

export type TextTransformType =
  | "capitalize"
  | "uppercase"
  | "lowercase"
  | "none"
  | "full-width"
  | "full-size-kana"
  | "math-auto";

export type FontStyleType = "normal" | "italic" | "oblique" | string;

export type AnnotatedTextStyle = {
  // Note Future: CSSProperties (e.g. mainTextCSS: CSSProperties) could be
  // added and applied directly to the corresponding render component.
  spellingSize?: number;
  mainTextSize?: number;
  glossTextSize?: number;
  glossEmojiSize?: number;

  spellingColor?: string;
  mainTextColor?: string;
  glossTextColor?: string;
  glossEmojiColor?: string;

  wordSpacing?: number;
  spellingOnBottom?: boolean;
  glossPlacement?: GlossPlacement;
  glossTextAboveEmoji?: boolean;
  glossTextTextTransform?: TextTransformType | null;
  mainTextTextTransform?: TextTransformType | null;
  mainTextFontWeight?: string | null;
  spellingTextTransform?: TextTransformType | null;
  glossTextFontStyle?: FontStyleType | null;
  spellingFontStyle?: FontStyleType | null;
  tokenPhonicsColumnGap?: string | null;
  tokenPhonicSpellingLineHeight?: string | null;

  css?: CSSProperties;
};

export const DEFAULT_ANNOTATED_TEXT_STYLE: AnnotatedTextStyle = {
  spellingColor: "#000",
  mainTextColor: "#000",
  glossTextColor: "#000",
  glossEmojiColor: "#000",
  spellingSize: 12,
  mainTextSize: 16,
  glossTextSize: 12,
  glossEmojiSize: 12,
  wordSpacing: 3.0, // 1.0 = Normal WordSpacing (if applied to WordSpaced Langs)
  spellingTextTransform: null,
  mainTextTextTransform: null,
  mainTextFontWeight: null,
  glossTextTextTransform: null,
  glossTextFontStyle: null,
  spellingFontStyle: null,
  tokenPhonicsColumnGap: null,
  tokenPhonicSpellingLineHeight: null,
  spellingOnBottom: false,
  glossPlacement: "bottom",
  glossTextAboveEmoji: false,
};

type ResolvedAnnotatedTextStyle = Required<
  Omit<AnnotatedTextStyle, "css">
> & {
  css?: CSSProperties;
  inline: boolean;
};

function resolveAnnotatedTextStyle(
  astyle: AnnotatedTextStyle,
  showMainText: boolean,
  inline: boolean,
): ResolvedAnnotatedTextStyle {
  return {
    ...DEFAULT_ANNOTATED_TEXT_STYLE,
    ...astyle,
    inline,
    spellingColor: astyle.spellingColor ?? (!showMainText ? astyle.mainTextColor : undefined)
      ?? DEFAULT_ANNOTATED_TEXT_STYLE.spellingColor,
  } as ResolvedAnnotatedTextStyle;
}

export type AnnotatedTextViewProps = {
  /** Flow with surrounding text. Leave audio and word actions off inside a button or link. */
  inline?: boolean;
  /** A null annotation renders Lingop's loading-annotations indicator. */
  annotatedText: AnnotatedText | null;
  /** Explicit selection wins over preferences; null uses backend spelling. */
  spellingSystem?: SpellingSystem | null;
  /** Build-time formatting from getAnnotatedSpelling; keeps original annotation intact. */
  preparedSpelling?: AnnotatedSpelling;
  /** Build-time emoji results by English gloss. A null entry is a resolved miss. */
  preparedGlossEmojis?: Readonly<Record<string, string | null>>;
  /** Build-time glossTextTipLang glosses by English gloss. A null entry is a
   * resolved miss and shows the English gloss. */
  preparedTipLangGlosses?: Readonly<Record<string, string | null>>;
  englishReading?: EnglishReading;
  showSpelling?: TripleDisplayState;
  showMainText?: boolean;
  showGlossText?: TripleDisplayState;
  showGlossEmoji?: TripleDisplayState;
  /** Reports whether this view is still resolving any visible gloss emojis. */
  onEmojiLoadStateChange?: (isLoading: boolean) => void;
  isEmojiBlackWhite?: boolean;
  resolveGlossEmojiImage?: GlossEmojiOptions["resolveImage"];
  /** Override the platform estimate for Noto-only color-glyph flips. Does not
   * select/load a font or affect explicit monochrome Noto styling. */
  colorEmojiFontIsNoto?: boolean;
  /** Language used for the displayed gloss text. */
  glossTextTipLang?: string;
  /** OmniAccess-compatible per-instance annotated-text styling. */
  astyle?: AnnotatedTextStyle;
  /** Whether English verb glosses retain their leading "TO " prefix. */
  showTokenGlossPrefix_TO__?: boolean;
  /** Overrides the shared preference for locally generated script guides. */
  showLocalMainTextReadingGuide?: boolean | null;
  /** Fades words identified as non-core; Supabase-backed checks require provider configuration. */
  localShouldFadeNonCoreWords?: boolean | null;
  nonCoreWordsFadeOpacity?: number;

  // 20260118: Replace showAction* with
  // actionsVisible: ("PLAY_AUDIO" | "TOGGLE_GLOSS_EMOJI")[]. Retain the
  // current OmniAccess input during the ATV migration.
  showActionPlayAudio?: boolean;
  actionsPlacement?: AnnotatedTextActionsPlacement;

  apiVoiceAccessProfile?: APIVoiceAccessProfile; // TTS
  contentContext_forAPISpeech?: ContentContext;
  // contentRef may be usable for other things in future.
  contentRef_forAPISpeech?: ContentReference;
  shouldPreloadSpeech?: boolean;

  l10nWordDetailHandler?: L10nWordDetailHandler;
  /**
   * Enables streak-derived hints, unfamiliar-word highlighting, and streak
   * mutations on word taps. Disable this for consumers with their own learning
   * model; supplied word-detail handlers remain fully interactive.
   */
  enableWordStreaks?: boolean;
  /** @deprecated Configure this once on LingopClientDataProvider instead. */
  supabaseClient?: SupabaseLingoDataClient;
};

const visuallyEmpty = "\u00a0";

// Keep the annotation rows visually distinct without depending on a
// consumer's inherited line-height. These mirror the breathing room in the
// original OmniAccess view while remaining proportional to ATV's small
// default type sizes.
const DEFAULT_TOKEN_GLOSS_GAP = "3px";
const DEFAULT_GLOSS_LINE_GAP = "2px";

const WORD_STREAK_LIMIT_FOR_AUTO_HINT = 3;

const glossPlacementFlexDirections = {
  bottom: "column",
  top: "column-reverse",
  left: "row-reverse",
  right: "row",
} satisfies Record<GlossPlacement, CSSProperties["flexDirection"]>;

const mainTextFontFamiliesByLang: Partial<Record<string, string>> = {
  ja: "Noto Sans JP",
  tok: "Linja Laso",
};

/**
 * Google Fonts' Noto Sans JP: 124 small WOFF2 slices, each declared with a
 * unicode-range, so a page downloads only the slices holding the characters it
 * shows (typically a few hundred KB) instead of the 9 MB TTF. Every character
 * stays available; a new one fetches its slice. 20261207.
 *
 * AnnotatedTextView adds this stylesheet itself whenever it shows Japanese, as a
 * React-hoisted <link> (deduplicated, placed in <head>, server-rendered).
 * Consumers that use "Noto Sans JP" elsewhere can add the same <link>, or import
 * `lingop/ui/next/noto-sans-jp-local.css` to use the bundled TTF instead (for
 * print or offline use).
 */
export const NOTO_SANS_JP_STYLESHEET_URL =
  "https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@100..900&display=swap";

/** Hosted web-font stylesheets for main-text fonts that are not bundled in annotated-text.css. */
const mainTextWebFontStylesheetsByLang: Partial<Record<string, string>> = {
  ja: NOTO_SANS_JP_STYLESHEET_URL,
};

function escapeHTML(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

/** Build the spreadsheet-friendly three-row table retained from OmniAccess. */
export function getAnnotatedTextHTMLTableExport(
  annotatedText: AnnotatedText,
  formatted?: AnnotatedSpelling,
): string {
  // [Post MVB] Future: Do line-breaking when too wide / too many chars.
  let spellingRow = "";
  let baseTextRow = "";
  let glossRow = "";

  for (const [index, token] of annotatedText.tokens.entries()) {
    const phoneticToken = (formatted?.fullTokens ?? formatted?.tokens)?.[index]?.map(part => [part.chars, part.spelling] as [string, string]) ?? token.phoneticToken ?? null;
    if (phoneticToken) {
      spellingRow += phoneticToken
        .map(([chars, spelling]) =>
          `<td>${escapeHTML(spelling != null && spelling !== chars ? spelling : "")}</td>`,
        )
        .join("");
      baseTextRow += phoneticToken
        .map(([chars]) => `<td>${escapeHTML(chars.replaceAll("‿", ""))}</td>`)
        .join("");
    } else {
      spellingRow += "<td></td>";
      baseTextRow += `<td>${escapeHTML(token.text.replaceAll("‿", ""))}</td>`;
    }
    const spanLength = phoneticToken?.length || 1;
    glossRow += `<td${spanLength === 1 ? "" : ` colspan="${spanLength}"`}>${escapeHTML(token.gloss ?? "")}</td>`;
  }

  return [
    // Future [POST MVB]: Make basic/user-applied styling survive copying to
    // Google Sheets. The current output retains OmniAccess's original sizes.
    '<table style="text-align:center;">',
    `<tr style="font-size:12px;">${spellingRow}</tr>`,
    `<tr style="font-size:16px;">${baseTextRow}</tr>`,
    `<tr style="font-size:12px;">${glossRow}</tr>`,
    "</table>",
  ].join("\n");
}

function canResolveSpeechForVoice({
  contentContext,
  hasSupabaseClient,
  ref,
  voice,
}: {
  contentContext: ContentContext | undefined;
  hasSupabaseClient: boolean;
  ref: ContentReference | undefined;
  voice: SpeechSynthTTSVoice | null;
}): boolean {
  if (!voice) return false;
  if (voice.service === "BROWSER") return true;

  // Browser voices synthesize locally. Cloud voices play a stored/generated
  // audio file, so speechSynthTTS needs a contentContext to choose the correct
  // lookup/creation path. PUBLIC_CONTENT is keyed by ref; MEMBER_CONTENT uses
  // the signed-in Supabase client. LIMITED_TEMP_ANON needs neither.
  if (!contentContext) return false;
  if (contentContext === "PUBLIC_CONTENT") return ref !== undefined;
  if (contentContext === "MEMBER_CONTENT") return hasSupabaseClient;
  return true;
}

// Port status (20260825): Lingop ATV now covers OmniAccess's render/style inputs,
// spelling and reading guides, preference/streak-driven hints, non-core fading
// and gloss preferences, audio/preloading, richer emoji rendering, token widow
// grouping, nullable/loading annotations, and image/spelling/HTML-table exports.
// It uses optional Lingop providers and plain DOM/CSS; astyle.css targets the
// exported content rather than its action wrapper. Full OmniAccess ATV parity
// is intentionally not the goal while consumers migrate incrementally.
type TokenSpellingAndMainViewProps = {
  _showSpelling: TripleDisplayState;
  _showMainText: boolean;
  annotatedText: AnnotatedText;
  astyle: ResolvedAnnotatedTextStyle;
  enableWordStreaks: boolean;
  l10nWordDetailHandler?: AnnotatedTextViewProps["l10nWordDetailHandler"];
  mainLangFont: string | undefined;
  showMainTextReadingGuide: boolean;
  spellingSystem: SpellingSystem | null | undefined;
  token: AnnotatedToken;
  formattedParts?: DisplayPart[] | undefined;
  tokenCoreWordOrUnknownStatus: boolean | null;
};

function TokenSpellingAndMainView({
  _showSpelling,
  _showMainText,
  annotatedText,
  astyle,
  enableWordStreaks,
  l10nWordDetailHandler,
  mainLangFont,
  showMainTextReadingGuide,
  spellingSystem,
  token,
  formattedParts,
  tokenCoreWordOrUnknownStatus,
}: TokenSpellingAndMainViewProps): ReactNode {
  const userWordStreaksData = useOptionalUserWordStreaksData();
  const userLingoPrefsData = useOptionalUserLingoPrefsData();
  const showNonCoreSpelling =
    userLingoPrefsData?.showNonCoreSpelling ?? "ALWAYS";
  const userWordStreaks = userWordStreaksData?.userWordStreaks;
  const wordStreak =
    userWordStreaks?.[annotatedText.lang]?.[token.text.toUpperCase()] ?? null;
  const isWordUnfamiliar =
    enableWordStreaks &&
    !!userWordStreaksData &&
    (wordStreak == null || wordStreak < WORD_STREAK_LIMIT_FOR_AUTO_HINT);
  const mainScriptHasReadingGuide = doesLangMainScriptHaveReadingGuide(
    annotatedText.lang,
  );
  const atextHasPhonetics =
    !!formattedParts || annotatedText.containsPhonetics ||
    (mainScriptHasReadingGuide && showMainTextReadingGuide);
  const readingGuideSignature = `${annotatedText.lang}\u0000${token.text}`;
  const [localReadingGuideResult, setLocalReadingGuideResult] = useState<{
    signature: string;
    token: PhoneticToken | null;
  } | null>(null);

  // Local Main Script Reading Guide Token.
  useEffect(() => {
    if (
      token.phoneticToken?.length ||
      !mainScriptHasReadingGuide ||
      !showMainTextReadingGuide
    ) {
      return;
    }

    let cancelled = false;
    void getMainScriptReadingGuideToken(annotatedText.lang, token.text)
      .then((phoneticToken) => {
        if (!cancelled) {
          setLocalReadingGuideResult({
            signature: readingGuideSignature,
            token: phoneticToken,
          });
        }
      })
      .catch(() => {
        // Fail open: retain the main text if an optional converter fails.
        if (!cancelled) {
          setLocalReadingGuideResult({
            signature: readingGuideSignature,
            token: null,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    annotatedText.lang,
    mainScriptHasReadingGuide,
    readingGuideSignature,
    showMainTextReadingGuide,
    token.phoneticToken,
    token.text,
  ]);

  const localMainScriptReadingGuideToken =
    localReadingGuideResult?.signature === readingGuideSignature
      ? localReadingGuideResult.token
      : null;

  const guidePending = mainScriptHasReadingGuide && showMainTextReadingGuide &&
    !token.phoneticToken?.length && !formattedParts && localReadingGuideResult?.signature !== readingGuideSignature;

  // BASE TEXT: WHEN ATEXT HAS NO PHONETICS.
  if (_showSpelling === "NEVER" || !atextHasPhonetics || (isCampEnglishSystem(spellingSystem) && !formattedParts)) {
    // OmniAccess intentionally renders no base-text row when both display
    // controls are off. Keep this guard here as well as at the token callsite.
    if (_showSpelling === "NEVER" && !_showMainText) return null;
    // Match OmniAccess's content-preserving fallback: if neither a spelling
    // row nor backend/local phonetics can render, keep the token's base text.
    return (
      <TokenMainTextSpan
        astyle={astyle}
        isWord={isWordToken(token)}
        lang={annotatedText.lang}
        mainLangFont={mainLangFont}
      >
        {token.text}
      </TokenMainTextSpan>
    );
  }

  if (!isWordToken(token)) {
    return (
      <span
        className="token-spelling-and-main"
        style={{
          display: astyle.inline ? "inline-grid" : "inline-flex",
          flexDirection: astyle.spellingOnBottom ? "column-reverse" : "column",
          alignItems: "center",
        }}
      >
        <TokenSpellingTextSpan
          astyle={astyle}
          lang={annotatedText.lang}
          showMainText={_showMainText}
          spellingSystem={spellingSystem}
        >
          {!_showMainText ? token.text : visuallyEmpty}
        </TokenSpellingTextSpan>
        {_showMainText && (
          <TokenMainTextSpan
            astyle={astyle}
            isWord={false}
            lang={annotatedText.lang}
            mainLangFont={mainLangFont}
          >
            {token.text}
          </TokenMainTextSpan>
        )}
      </span>
    );
  }

  const phoneticParts: (PhoneticPart | null)[] = formattedParts?.map(part => [part.chars, part.spelling] as PhoneticPart) ?? (token.phoneticToken?.length
    ? token.phoneticToken
    : localMainScriptReadingGuideToken?.length
      ? localMainScriptReadingGuideToken
      : [null]);

  const campPhonemes = spellingSystem === SpellingSystem.EN_CL_PHONEMES;
  const shouldShowSpelling = isVisible(_showSpelling,
    (campPhonemes || !!l10nWordDetailHandler) && isWordUnfamiliar,
  ) && (_showSpelling !== "ALWAYS" || tokenCoreWordOrUnknownStatus !== false || showNonCoreSpelling === "ALWAYS");
  const hints = campPhonemes && _showMainText && shouldShowSpelling
    ? formattedParts?.filter(part => part.display.trim()) : undefined;

  return (
    <span
      data-camp-phonemes={campPhonemes || undefined}
      data-tall-letters={hints?.some(part => /[A-Zbdfhijklt]/.test(part.chars)) || undefined}
      data-hint-descender={hints?.some(part => /[gjpqy]/.test(part.display)) || undefined}
      className="token-phonics"
      data-annotation-pending={guidePending || undefined}
      style={{
        display: "inline-flex",
        alignItems: "center",
        ...(astyle.inline ? { flexWrap: "wrap", maxWidth: "100%", alignItems: "baseline" } : {}),
        ...(!campPhonemes && astyle.tokenPhonicsColumnGap
          ? { columnGap: astyle.tokenPhonicsColumnGap }
          : {}),
      }}
    >
      {phoneticParts.map((part, partIndex) => (
        <TokenPhoneticPartView
          key={`${partIndex}-${part?.[0] ?? token.text}`}
          astyle={astyle}
          lang={annotatedText.lang}
          part={part}
          formattedPart={formattedParts?.[partIndex]}
          shouldShowSpelling={shouldShowSpelling}
          showMainText={_showMainText}
          spellingSystem={spellingSystem}
          tokenText={token.text}
          mainLangFont={mainLangFont}
        />
      ))}
    </span>
  );
}

function TokenPhoneticPartView({
  astyle,
  lang,
  part,
  formattedPart,
  shouldShowSpelling,
  showMainText,
  spellingSystem,
  tokenText,
  mainLangFont,
}: {
  astyle: ResolvedAnnotatedTextStyle;
  lang: string;
  part: PhoneticPart | null;
  formattedPart?: DisplayPart | undefined;
  shouldShowSpelling: boolean;
  showMainText: boolean;
  /** `undefined` means no preferences provider is present. */
  spellingSystem: SpellingSystem | null | undefined;
  tokenText: string;
  mainLangFont: string | undefined;
}): ReactNode {
  const chars = part?.[0] ?? tokenText;
  const formattedSpelling = formattedPart?.display ??
    (part ? phoneticPartToSpelling(part, lang, showMainText)
      : showMainText ? visuallyEmpty : tokenText);

  return (
    <span
      data-long-hint={spellingSystem === SpellingSystem.EN_CL_PHONEMES && showMainText &&
        shouldShowSpelling && formattedSpelling.length > chars.length || undefined}
      className="phonic"
      style={{
        display: astyle.inline ? "inline-grid" : "inline-flex",
        flexDirection: astyle.spellingOnBottom ? "column-reverse" : "column",
        alignItems: "center",
        minWidth: "max-content",
      }}
    >
      <TokenSpellingTextSpan
        astyle={astyle}
        lang={lang}
        showMainText={showMainText}
        spellingSystem={spellingSystem}
      >
        {shouldShowSpelling ? formattedSpelling : visuallyEmpty}
      </TokenSpellingTextSpan>
      {showMainText && (
        <TokenMainTextSpan
          astyle={astyle}
          isWord
          lang={lang}
          mainLangFont={mainLangFont}
        >
          {chars}
        </TokenMainTextSpan>
      )}
    </span>
  );
}

function TokenSpellingTextSpan({
  astyle,
  children,
  lang,
  showMainText,
  spellingSystem,
}: {
  astyle: ResolvedAnnotatedTextStyle;
  children: ReactNode;
  lang: string;
  showMainText: boolean;
  spellingSystem: SpellingSystem | null | undefined;
}): ReactNode {
  const phonemeHint = showMainText && spellingSystem === SpellingSystem.EN_CL_PHONEMES;
  const spellingSize = phonemeHint ? astyle.mainTextSize * 0.75
    : showMainText ? astyle.spellingSize : astyle.mainTextSize;
  const empty = showMainText && typeof children === "string" && children.trim() === "";
  const localSpellingSize = ilike(lang, "yue")
    ? spellingSize + 2 // "LS Jyutping" tweak to be more visually equal in size.
    : spellingSize;

  return (
    <span
      className="phonic-spelling"
      data-empty={empty || undefined}
      style={{
        minHeight: "1em",
        width: phonemeHint ? (empty ? 0 : "max-content") : "100%",
        boxSizing: "border-box",
        textAlign: "center",
        userSelect: "none",
        whiteSpace: isLangWordSpaced(lang) === true ? "pre" : undefined,
        fontSize: `${localSpellingSize}px`,
        color: astyle.spellingColor,
        // One grid cell uses the main text for the baseline. Reserving space
        // on the reading itself also collapses it when the hint row is hidden.
        ...(astyle.inline && showMainText ? {
          gridArea: "1 / 1", order: 1,
          alignSelf: astyle.spellingOnBottom ? "end" : "start",
          [astyle.spellingOnBottom ? "marginTop" : "marginBottom"]: astyle.mainTextSize,
        } : {}),
        ...(astyle.spellingTextTransform
          ? { textTransform: astyle.spellingTextTransform }
          : {}),
        ...(astyle.spellingFontStyle
          ? { fontStyle: astyle.spellingFontStyle }
          : {}),
        ...(!phonemeHint && astyle.tokenPhonicSpellingLineHeight
          ? { lineHeight: astyle.tokenPhonicSpellingLineHeight }
          : {}),
        ...(lang === "yue" && spellingSystem?.startsWith("YUE_JYUTPING")
          ? { fontFamily: "LS Jyutping" }
          : {}),
        ...(spellingSystem?.includes("IPA")
          ? { fontFamily: "Arial" }
          : {}), // Dedicated IPA fonts can be finicky (e.g. Noto Sans italic); default fonts such as Arial render them reliably.
        ...(spellingSystem?.startsWith("EN_CL_DIACRITICS")
          ? { fontFamily: "Noto Sans, sans-serif" }
          : {}),
        // A future RTL reading-guide mode could flip horizontally based on the
        // main script direction, as considered in OmniAccess.
      }}
    >
      {children}
    </span>
  );
}

function TokenMainTextSpan({
  astyle,
  children,
  isWord,
  lang,
  mainLangFont,
}: {
  astyle: ResolvedAnnotatedTextStyle;
  children: ReactNode;
  isWord: boolean;
  lang: string;
  mainLangFont: string | undefined;
}): ReactNode {
  return (
    <span
      className="main-text"
      style={{
        lineHeight: "1em",
        // Whitespace-only phonetic parts are flex items. Preserve their width
        // for word-spaced scripts, including phrases inside one word token.
        whiteSpace: isLangWordSpaced(lang) === true ? "pre" : undefined,
        opacity: isWord ? 1 : 0.8,
        color: astyle.mainTextColor,
        ...(astyle.inline ? {
          gridArea: "1 / 1", textAlign: "center", alignSelf: astyle.spellingOnBottom ? "start" : "end",
        } : {}),
        fontSize: `${astyle.mainTextSize}px`,
        ...(astyle.mainTextTextTransform
          ? { textTransform: astyle.mainTextTextTransform }
          : {}),
        ...(astyle.mainTextFontWeight
          ? { fontWeight: astyle.mainTextFontWeight }
          : {}),
        ...(mainLangFont ? { fontFamily: mainLangFont } : {}),
      }}
    >
      {/* Korean glossers can retain the internal affix-join marker. It is
          meaningful to annotation processing, but must not reach main-text
          display. Match OmniAccess by leaving spelling content unchanged. */}
      {typeof children === "string" ? children.replaceAll("‿", "") : children}
    </span>
  );
}

type TokenGlossViewProps = {
  astyle: ResolvedAnnotatedTextStyle;
  isEmojiBlackWhite: boolean;
  colorFont: SystemColorEmojiFont;
  resolveGlossEmojiImage: GlossEmojiOptions["resolveImage"];
  glossTextTipLang: string;
  lang: string;
  lingopClient: LingoDataClient;
  enableWordStreaks: boolean;
  l10nWordDetailHandler?: AnnotatedTextViewProps["l10nWordDetailHandler"];
  localShouldFadeNonCoreWords: boolean;
  token: AnnotatedToken;
  tokenCoreWordOrUnknownStatus: boolean | null;
  wordSubMorphemes: ATokenSubMorphemes;
  showGlossText: TripleDisplayState;
  showGlossEmoji: TripleDisplayState;
  showTokenGlossPrefix_TO__: boolean;
  resolvedEmoji: string | null | undefined;
  /** Undefined fetches the tip-language gloss; null falls back to English. */
  preparedTipLangGloss: string | null | undefined;
};

function TokenGlossView({
  astyle,
  isEmojiBlackWhite,
  colorFont,
  resolveGlossEmojiImage,
  glossTextTipLang,
  lang,
  lingopClient,
  enableWordStreaks,
  l10nWordDetailHandler,
  localShouldFadeNonCoreWords,
  token,
  tokenCoreWordOrUnknownStatus,
  wordSubMorphemes,
  showGlossText,
  showGlossEmoji,
  showTokenGlossPrefix_TO__,
  resolvedEmoji,
  preparedTipLangGloss,
}: TokenGlossViewProps): ReactNode {
  // 20260223 Note, updated 20260824: userWordStreaks is optional so ATV
  // consumers without streak-driven behavior do not need the provider.
  const userWordStreaksData = useOptionalUserWordStreaksData();
  const userLingoPrefsData = useOptionalUserLingoPrefsData();
  const userWordStreaks = userWordStreaksData?.userWordStreaks;
  const showNonCoreGlossEmoji =
    userLingoPrefsData?.showNonCoreGlossEmoji ?? "ALWAYS";
  const showNonCoreGlossText =
    userLingoPrefsData?.showNonCoreGlossText ?? "ALWAYS";
  const enGloss = useMemo(
    () => getTokenEnglishGloss(token, showTokenGlossPrefix_TO__),
    [showTokenGlossPrefix_TO__, token],
  );
  const [tipLangGlossResult, setTipLangGlossResult] = useState<{
    enGloss: string;
    glossTextTipLang: string;
    tipLangGloss: string;
  } | null>(null);
  const matchingTipLangGloss =
    tipLangGlossResult?.enGloss === enGloss &&
    tipLangGlossResult.glossTextTipLang === glossTextTipLang
      ? tipLangGlossResult.tipLangGloss
      : null;
  const hasPreparedTipLangGloss = preparedTipLangGloss !== undefined;
  const shouldFetchTipLangGloss =
    !hasPreparedTipLangGloss &&
    showGlossText !== "NEVER" &&
    !!enGloss &&
    !!glossTextTipLang &&
    !ilike(glossTextTipLang, "en");
  const loadingTipLangGloss =
    shouldFetchTipLangGloss && matchingTipLangGloss === null;
  const tipLangGloss = ilike(glossTextTipLang, "en")
    ? enGloss
    : hasPreparedTipLangGloss
      ? preparedTipLangGloss ?? enGloss
      : matchingTipLangGloss ?? enGloss;
  const isWordUnfamiliar = (wordSubMorphemes ?? []).some(({ morpheme }) => {
    const morphemeStreak =
      userWordStreaks?.[lang]?.[morpheme.toUpperCase()] ?? 0;
    return (
      enableWordStreaks &&
      !!userWordStreaksData &&
      morphemeStreak < WORD_STREAK_LIMIT_FOR_AUTO_HINT
    );
  });
  const shouldFetchEmoji =
    !!enGloss &&
    !(
      (showGlossEmoji === "NEVER" || showGlossEmoji === "ON_HINT") &&
      !l10nWordDetailHandler
    );
  const isLoadingEmoji = shouldFetchEmoji && resolvedEmoji === undefined;

  // GlossTextTipLang
  useEffect(() => {
    let cancelled = false;
    setTipLangGlossResult(null);

    if (!shouldFetchTipLangGloss || !enGloss) return;

    void lingopClient
      .fetchAndGenGloss({
        source_lang: "en",
        source_word: enGloss,
        target_lang: glossTextTipLang,
      })
      .then((glossOutput) => {
        if (!cancelled) {
          setTipLangGlossResult({
            enGloss,
            glossTextTipLang,
            // Fail open to the English gloss when no translation is available.
            tipLangGloss: glossOutput?.targetWord ?? enGloss,
          });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          console.error("Error determining tip-language gloss:", error);
          setTipLangGlossResult({
            enGloss,
            glossTextTipLang,
            tipLangGloss: enGloss,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    enGloss,
    glossTextTipLang,
    lingopClient,
    shouldFetchTipLangGloss,
  ]);

  let shouldDisplayGloss = false;
  if (enGloss) {
    if (showGlossEmoji === "ALWAYS" || showGlossText === "ALWAYS") {
      shouldDisplayGloss = true; // Right now, these override any hint displays.
    } else if (showGlossEmoji === "NEVER" && showGlossText === "NEVER") {
      shouldDisplayGloss = false; // This is prioritized after the full-hint display.
    } else if (!l10nWordDetailHandler) {
      shouldDisplayGloss = true;
    } else {
      shouldDisplayGloss = isWordUnfamiliar;
    }
  }

  if (!shouldDisplayGloss) {
    // OmniAccess's old no-gloss spacing span is hidden and scheduled for
    // deprecation. Omitting it avoids an otherwise empty vertical slot.
    return null;
  }

  const emojiFont = isEmojiBlackWhite ? "emoji-bw-font" : "emoji-color-font";
  const emojiSizeReserveText =
    tipLangGloss ?? enGloss ?? token.gloss ?? visuallyEmpty;
  const tokenIsHinted = shouldDisplayGloss;
  const shouldApplyNonCoreGlossPrefs =
    tokenCoreWordOrUnknownStatus === false &&
    localShouldFadeNonCoreWords &&
    !isWordUnfamiliar;
  const shouldShowGlossEmoji =
    !shouldApplyNonCoreGlossPrefs ||
    (showNonCoreGlossEmoji !== "NEVER" &&
      (showNonCoreGlossEmoji !== "ON_HINT" || tokenIsHinted));
  const shouldShowGlossText =
    !shouldApplyNonCoreGlossPrefs ||
    (showNonCoreGlossText !== "NEVER" &&
      (showNonCoreGlossText !== "ON_HINT" || tokenIsHinted));

  return (
    <span
      data-annotation-pending={(
        (isLoadingEmoji && shouldShowGlossEmoji && isVisible(showGlossEmoji, !!l10nWordDetailHandler && isWordUnfamiliar)) ||
        (loadingTipLangGloss && shouldShowGlossText && isVisible(showGlossText, !!l10nWordDetailHandler && isWordUnfamiliar))
      ) || undefined}
      className="gloss"
      style={{
        display: "inline-flex",
        flexDirection: astyle.glossTextAboveEmoji
          ? "column-reverse"
          : "column",
        alignItems: "center",
        gap: DEFAULT_GLOSS_LINE_GAP,
        minWidth: "max-content",
      }}
    >
      {/* GLOSS EMOJI */}
      {/* 20260223: ON_HINT visibility can currently be applied directly here. */}
      {isVisible(showGlossEmoji, !!l10nWordDetailHandler && isWordUnfamiliar) && (
        <span
          className={`gloss-emoji ${emojiFont}`}
          style={{
            display: "inline-grid",
            gridTemplateAreas: '"emoji"',
            placeItems: "center",
            minHeight: "1em",
            lineHeight: 1,
            fontSize: `${astyle.glossEmojiSize}px`,
            color: astyle.glossEmojiColor,
          }}
          // FUTURE CONSIDERATION: CUR: BRUTE Temp Forcing to LTR. FUTURE: For RTL Langs: Emoji Content needs to adopt: (ARROW DIRECTIONS + Reflip Directions of Emojis) - 20260707
          dir="ltr"
        >
          <span
            className="gloss-emoji-size-reserve"
            aria-hidden="true"
            style={{
              gridArea: "emoji",
              visibility: "hidden",
              whiteSpace: "nowrap",
            }}
          >
            {shouldShowGlossEmoji ? emojiSizeReserveText : visuallyEmpty}
          </span>
          <span
            className="gloss-emoji-content"
            style={{
              gridArea: "emoji",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              minWidth: "100%",
            }}
          >
            {!shouldShowGlossEmoji ? (
              visuallyEmpty
            ) : isLoadingEmoji ? (
              <span
                className="annotated-text-inline-spinner"
                aria-label="Loading emoji"
              />
            ) : resolvedEmoji ? (
              <GlossEmojiGlyphs text={resolvedEmoji} monochrome={isEmojiBlackWhite}
                colorFont={colorFont} resolveImage={resolveGlossEmojiImage} />
            ) : (
              tipLangGloss ?? token.gloss ?? visuallyEmpty
            )}
          </span>
        </span>
      )}

      {/* GLOSS TEXT */}
      {isVisible(showGlossText, !!l10nWordDetailHandler && isWordUnfamiliar) && (
        <span
          className="gloss-text-wrapper"
          style={{
            minHeight: "1em",
            lineHeight: 1,
            fontSize: `${astyle.glossTextSize}px`,
            color: astyle.glossTextColor,
            ...(astyle.glossTextTextTransform
              ? { textTransform: astyle.glossTextTextTransform }
              : {}),
            ...(astyle.glossTextFontStyle
              ? { fontStyle: astyle.glossTextFontStyle }
              : {}),
          }}
        >
          <span className="gloss-text">
            {!shouldShowGlossText ? (
              visuallyEmpty
            ) : loadingTipLangGloss ? (
              <span
                className="annotated-text-inline-spinner gloss-text-loading"
                aria-label="Loading gloss"
              />
            ) : (
              tipLangGloss
            )}
          </span>
          {l10nWordDetailHandler &&
            getWordExplanationsForWord(lang, token.text).length > 0 &&
            isWordUnfamiliar && (
              <span className="explanation-asterisk" style={{ opacity: 0.3 }}>
                *
              </span>
            )}
        </span>
      )}
    </span>
  );
}

function ActionButtonSpeak({
  isSpeaking,
  triggerSpeechSynthesis,
}: {
  isSpeaking: boolean;
  triggerSpeechSynthesis: () => Promise<void>;
}): ReactNode {
  return (
    <button
      type="button"
      className="annotated-text-action-button annotated-text-action-speak"
      aria-label="Play audio"
      aria-busy={isSpeaking}
      disabled={isSpeaking}
      onClick={(event) => {
        event.stopPropagation();
        void triggerSpeechSynthesis();
      }}
    >
      {isSpeaking ? (
        <span className="annotated-text-action-spinner" aria-hidden="true" />
      ) : (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M11 5 6 9H2v6h4l5 4V5Z" />
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </svg>
      )}
    </button>
  );
}

/**
 * Renders annotated text as horizontally wrapping token blocks.
 *
 * Each word token is a small vertical stack. Its phonetic parts render as
 * character groups with spelling directly above, with token gloss below.
 * Punctuation/non-word tokens keep the same vertical slots so the main text
 * baseline stays aligned with word tokens.
 */
type LoadedAnnotatedTextViewProps = Omit<
  AnnotatedTextViewProps,
  "annotatedText"
> & { annotatedText: AnnotatedText };

function LoadedAnnotatedTextViewComponent({
  inline = false,
  annotatedText,
  spellingSystem: explicitSpellingSystem,
  preparedSpelling,
  preparedGlossEmojis,
  preparedTipLangGlosses,
  englishReading: explicitReading,
  showSpelling,
  showMainText,
  showGlossText,
  showGlossEmoji,
  onEmojiLoadStateChange,
  astyle: astyleInput = DEFAULT_ANNOTATED_TEXT_STYLE,
  isEmojiBlackWhite = false,
  resolveGlossEmojiImage,
  colorEmojiFontIsNoto,
  glossTextTipLang = "en",
  showTokenGlossPrefix_TO__ = true,
  showLocalMainTextReadingGuide,
  localShouldFadeNonCoreWords,
  nonCoreWordsFadeOpacity = 0.5,
  showActionPlayAudio = false,
  actionsPlacement = "LEFT_RIGHT",
  apiVoiceAccessProfile,
  contentContext_forAPISpeech,
  contentRef_forAPISpeech,
  shouldPreloadSpeech = false,
  l10nWordDetailHandler,
  enableWordStreaks = true,
  supabaseClient,
}: LoadedAnnotatedTextViewProps, ref: ForwardedRef<AnnotatedTextViewHandle>): ReactNode {
  // Keep SSR and first hydration render identical; estimate once after mount.
  const [systemColorEmojiFont, setSystemColorEmojiFont] = useState<SystemColorEmojiFont>("OTHER");
  useEffect(() => {
    setSystemColorEmojiFont(browserColorEmojiFont());
  }, []);
  const usesNotoColor = colorEmojiFontIsNoto ?? systemColorEmojiFont === "NOTO";
  const userLingoPrefsData = useOptionalUserLingoPrefsData();
  // Explicit per-instance inputs take precedence over shared user preferences.
  // Existing standalone defaults remain when no preferences provider is used.
  const resolvedShowSpelling =
    showSpelling ?? userLingoPrefsData?.prefShowSpelling ?? "ALWAYS";
  const resolvedShowMainText =
    showMainText ?? userLingoPrefsData?.prefShowMainText ?? true;
  const astyle = resolveAnnotatedTextStyle(astyleInput, resolvedShowMainText, inline);
  const resolvedShowGlossText =
    showGlossText ?? userLingoPrefsData?.prefShowGlossText ?? "ALWAYS";
  const resolvedShowGlossEmoji =
    showGlossEmoji ?? userLingoPrefsData?.prefShowGlossEmoji ?? "ON_HINT";
  const resolvedShowMainTextReadingGuide =
    showLocalMainTextReadingGuide ??
    userLingoPrefsData?.showMainTextReadingGuide ??
    false;
  const resolvedShouldFadeNonCoreWords =
    localShouldFadeNonCoreWords ??
    userLingoPrefsData?.fadeNonCoreWords ??
    false;
  // Render root-and-pattern languages linearly while retaining each surface
  // token's source morphemes for word-streak hinting.
  const { linearizedAText, morphemesPerLinearToken } = useMemo(
    () => prepareDisplayText(annotatedText),
    [annotatedText],
  );
  // Widow-safe token groups, with a full-width break wherever the text has a
  // line break (the flex row would otherwise ignore newline tokens).
  const tokenLayoutItems = useMemo(
    () => layoutAnnotatedTokensWithLineBreaks(linearizedAText.tokens),
    [linearizedAText.tokens],
  );
  const exportHTMLElementRef = useRef<HTMLElement | null>(null);
  const setExportElement = useCallback((element: HTMLElement | null) => {
    exportHTMLElementRef.current = element;
  }, []);
  const userWordStreaksData = useOptionalUserWordStreaksData();
  const userWordStreaks = userWordStreaksData?.userWordStreaks;
  const ensureUserWordStreaksForLang =
    userWordStreaksData?.ensureUserWordStreaksForLang;
  const setUserWordStreaksToValue =
    userWordStreaksData?.setUserWordStreaksToValue;
  // `undefined` deliberately means that no provider exists, preserving the
  // component's standalone/backend-spelling behavior. Within the provider, a
  // language's first configured spelling system remains its default.
  const spellingSystem: SpellingSystem | null | undefined = explicitSpellingSystem !== undefined
    ? explicitSpellingSystem
    : preparedSpelling ? preparedSpelling.spellingSystem : userLingoPrefsData
    ? (userLingoPrefsData.userPreferredSpellingSystems[
        linearizedAText.lang
      ] ??
      SpellingSystemsByLang[linearizedAText.lang]?.[0] ??
      null)
    : undefined;
  const campEnglish = linearizedAText.lang === "en" && isCampEnglishSystem(spellingSystem);
  const englishPrefs = userLingoPrefsData?.englishPreferences ?? defaultEnglishPreferences;
  const englishReading = useMemo(() => {
    if (!campEnglish || !spellingSystem) return undefined;
    return explicitReading ?? (explicitSpellingSystem === undefined ? preparedSpelling?.englishReading : undefined)
      ?? selectedEnglishReading(spellingSystem, englishPrefs);
  }, [campEnglish, spellingSystem, explicitReading, explicitSpellingSystem, preparedSpelling, englishPrefs]);
  // DISPLAY: FONTS (also used by image exports).
  const mainLangFont = mainTextFontFamiliesByLang[linearizedAText.lang];
  const mainLangFontStylesheet = mainTextWebFontStylesheetsByLang[linearizedAText.lang];
  const activeWordDetailHandler = enableWordStreaks
    ? (userWordStreaksData ? l10nWordDetailHandler : undefined)
    : l10nWordDetailHandler;
  const providedClientData = useOptionalLingopClientData();
  const lingopClient = useLingopClientDataOrCreate(
    supabaseClient ? { supabaseClient } : {},
  );
  const emojiGlosses = useMemo(() => {
    const shouldResolveEmojis = !(
      (resolvedShowGlossEmoji === "NEVER" ||
        resolvedShowGlossEmoji === "ON_HINT") &&
      !activeWordDetailHandler
    );
    if (!shouldResolveEmojis) return [];
    return [...new Set(
      linearizedAText.tokens
        .map((token) =>
          getTokenEnglishGloss(token, showTokenGlossPrefix_TO__),
        )
        .filter((gloss): gloss is string => !!gloss && !(preparedGlossEmojis && Object.hasOwn(preparedGlossEmojis, gloss))),
    )];
  }, [
    activeWordDetailHandler,
    preparedGlossEmojis,
    linearizedAText.tokens,
    resolvedShowGlossEmoji,
    showTokenGlossPrefix_TO__,
  ]);
  const emojiBatchSignature = JSON.stringify(emojiGlosses);
  const [emojiBatchResult, setEmojiBatchResult] = useState<{
    signature: string;
    results: Record<string, string | null>;
  } | null>(null);
  const matchingEmojiBatch =
    emojiBatchResult?.signature === emojiBatchSignature
      ? emojiBatchResult.results
      : null;
  const isLoadingEmojis =
    emojiGlosses.length > 0 && matchingEmojiBatch === null;
  const speechSupabaseClient =
    supabaseClient ?? providedClientData?.supabaseClient;
  const resolvedAPIVoiceAccessProfile =
    apiVoiceAccessProfile ??
    providedClientData?.apiVoiceAccessProfile ??
    "NONE";
  const speechOptions = useMemo<SpeechSynthTTSOptions>(
    () => ({
      ...(speechSupabaseClient
        ? { supabaseClient: speechSupabaseClient }
        : {}),
      ...(providedClientData
        ? { backendTarget: providedClientData.backendTarget, useStagingBackend: providedClientData.useStagingBackend, recordedVoices: providedClientData.recordedVoices }
        : {}),
    }),
    [providedClientData, speechSupabaseClient],
  );
  // ACTION: AUDIO
  const [langIsSpeakable, setLangIsSpeakable] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const speechInFlightRef = useRef<Promise<void> | null>(null);
  const [coreWordStatusResult, setCoreWordStatusResult] = useState<{
    annotatedText: AnnotatedText;
    statuses: (boolean | null)[]; // boolean if it's a word, null if it's not
  } | null>(null);
  const tokensCoreWordOrUnknownStatus =
    coreWordStatusResult?.annotatedText === linearizedAText
      ? coreWordStatusResult.statuses
      : null;
  const spellingFormatSignature = [
    linearizedAText.lang,
    spellingSystem ?? "",
    englishReading ? englishReadingKey(englishReading) : "",
  ].join("\u0000");
  const [formattedPhoneticPartsResult, setFormattedPhoneticPartsResult] =
    useState<{
      annotatedText: AnnotatedText;
      signature: string;
      value: AnnotatedSpelling | null;
    } | null>(null);

  // Resolve one deduplicated emoji batch per view. TokenGlossView receives the
  // resolved value directly, avoiding one async effect and re-render per token.
  useEffect(() => {
    let cancelled = false;
    setEmojiBatchResult(null);

    if (emojiGlosses.length === 0) return;

    void lingopClient
      .generateEmojis(emojiGlosses)
      .then((results) => {
        if (!cancelled) {
          setEmojiBatchResult({ signature: emojiBatchSignature, results });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          console.error("Error determining gloss emojis:", error);
          setEmojiBatchResult({
            signature: emojiBatchSignature,
            results: Object.fromEntries(
              emojiGlosses.map((gloss) => [gloss, null]),
            ),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [emojiBatchSignature, emojiGlosses, lingopClient]);

  useEffect(() => {
    onEmojiLoadStateChange?.(isLoadingEmojis);
  }, [isLoadingEmojis, onEmojiLoadStateChange]);

  // One contextual conversion supplies both visible ruby and exports.
  const validPreparedSpelling = useMemo(
    () => matchingSpelling(linearizedAText, preparedSpelling, spellingSystem ?? null, englishReading),
    [linearizedAText, preparedSpelling, spellingSystem, englishReading],
  );
  // Kana can supply its own reading even without a backend phoneticToken.
  const canConvert = campEnglish || linearizedAText.containsPhonetics ||
    (linearizedAText.lang.toLowerCase() === "ja" && spellingSystem != null);
  useEffect(() => {
    if (validPreparedSpelling || !canConvert) return;
    let cancelled = false;
    void getAnnotatedSpelling(linearizedAText, spellingSystem ?? null, englishReading)
      .then(value => {
        if (!cancelled) setFormattedPhoneticPartsResult({ annotatedText: linearizedAText, signature: spellingFormatSignature, value });
      })
      .catch(() => {
        // Settle the source-reading fallback as a completed revision.
        if (!cancelled) setFormattedPhoneticPartsResult({ annotatedText: linearizedAText, signature: spellingFormatSignature, value: null });
      });
    return () => { cancelled = true; };
  }, [linearizedAText, spellingSystem, spellingFormatSignature, validPreparedSpelling, canConvert, englishReading]);
  const converted = formattedPhoneticPartsResult?.annotatedText === linearizedAText &&
    formattedPhoneticPartsResult.signature === spellingFormatSignature
      ? formattedPhoneticPartsResult.value : undefined;
  const formattedSpelling = validPreparedSpelling ?? converted ?? undefined;
  const spellingPending = canConvert && !validPreparedSpelling && converted === undefined;
  // A provider-free view with no requested system preserves the raw backend
  // spelling. Use a single contextual conversion for every explicit guide.
  const displaySpelling = validPreparedSpelling ?? (
    spellingSystem !== undefined || linearizedAText.lang.toLowerCase() === "ja"
      ? formattedSpelling : undefined
  );
  const phonemeGuides = campEnglish && spellingSystem === SpellingSystem.EN_CL_PHONEMES &&
    resolvedShowMainText && resolvedShowSpelling !== "NEVER";
  useLayoutEffect(() => {
    if (phonemeGuides && displaySpelling && exportHTMLElementRef.current) {
      return observePhonemeGuides(exportHTMLElementRef.current, astyle.mainTextSize);
    }
  }, [phonemeGuides, displaySpelling, astyle.mainTextSize, inline]);

  const getResolvableActiveSpeechVoice = useCallback(async () => {
    const voice = await speechSynthTTS.getActiveVoiceForLang(
      linearizedAText.lang,
      resolvedAPIVoiceAccessProfile,
      speechOptions,
    );
    return canResolveSpeechForVoice({
      contentContext: contentContext_forAPISpeech,
      hasSupabaseClient: speechSupabaseClient !== undefined,
      ref: contentRef_forAPISpeech,
      voice,
    })
      ? voice
      : null;
  }, [
    contentContext_forAPISpeech,
    contentRef_forAPISpeech,
    linearizedAText.lang,
    resolvedAPIVoiceAccessProfile,
    speechOptions,
    speechSupabaseClient,
  ]);

  // ACTION: AUDIO - Re-check when browser voices arrive/change, the language
  // changes, or a consumer changes its cloud-speech access/configuration.
  useEffect(() => {
    let cancelled = false;
    setLangIsSpeakable(false);

    void getResolvableActiveSpeechVoice()
      .then((voice) => {
        if (!cancelled) setLangIsSpeakable(voice !== null);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          console.error(
            "Error determining whether language is speakable:",
            error,
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [getResolvableActiveSpeechVoice]);

  const triggerSpeechSynthesis = useCallback((): Promise<void> => {
    // One ATV should not start overlapping playback when its button or
    // imperative handle is triggered repeatedly.
    if (speechInFlightRef.current) return speechInFlightRef.current;

    let request!: Promise<void>;
    request = (async () => {
      setIsSpeaking(true);
      try {
        const voice = await getResolvableActiveSpeechVoice();
        if (!voice) return;
        await speechSynthTTS.speak({
          text: linearizedAText.lang_text,
          lang: linearizedAText.lang,
          apiVoiceAccessProfile: resolvedAPIVoiceAccessProfile,
          ...(contentContext_forAPISpeech
            ? { contentContext: contentContext_forAPISpeech }
            : {}),
          ...(contentRef_forAPISpeech ? { ref: contentRef_forAPISpeech } : {}),
          ...speechOptions,
        });
      } catch (error: unknown) {
        console.error("Could not play annotated-text speech:", error);
      } finally {
        if (speechInFlightRef.current === request) {
          speechInFlightRef.current = null;
        }
        setIsSpeaking(false);
      }
    })();
    speechInFlightRef.current = request;
    return request;
  }, [
    contentContext_forAPISpeech,
    contentRef_forAPISpeech,
    getResolvableActiveSpeechVoice,
    linearizedAText.lang,
    linearizedAText.lang_text,
    resolvedAPIVoiceAccessProfile,
    speechOptions,
  ]);

  useEffect(() => {
    if (!shouldPreloadSpeech) return;

    // Fine to call for any voice: browser speech is a no-op here. For a cloud
    // voice this follows the same metadata lookup/creation path as playback,
    // then buffers the resulting file. Keep it behind this explicit input so
    // consumers decide when that backend work should happen.
    void getResolvableActiveSpeechVoice()
      .then((voice) => {
        if (!voice) return;
        return speechSynthTTS.preloadSpeech({
          text: linearizedAText.lang_text,
          lang: linearizedAText.lang,
          apiVoiceAccessProfile: resolvedAPIVoiceAccessProfile,
          ...(contentContext_forAPISpeech
            ? { contentContext: contentContext_forAPISpeech }
            : {}),
          ...(contentRef_forAPISpeech ? { ref: contentRef_forAPISpeech } : {}),
          ...speechOptions,
        });
      })
      .catch((error: unknown) => {
        console.error("Could not preload annotated-text speech:", error);
      });
  }, [
    contentContext_forAPISpeech,
    contentRef_forAPISpeech,
    getResolvableActiveSpeechVoice,
    linearizedAText.lang,
    linearizedAText.lang_text,
    resolvedAPIVoiceAccessProfile,
    shouldPreloadSpeech,
    speechOptions,
  ]);

  // Word Streaks
  useEffect(() => {
    if (
      enableWordStreaks &&
      userWordStreaks &&
      ensureUserWordStreaksForLang &&
      !userWordStreaks[linearizedAText.lang]
    ) {
      // This starts adding the language to userWordStreaks, whose update calls
      // this effect again.
      void ensureUserWordStreaksForLang(linearizedAText.lang);
    }
  }, [
    enableWordStreaks,
    ensureUserWordStreaksForLang,
    linearizedAText.lang,
    userWordStreaks,
  ]);

  // Only new inputs invalidate a waiter. Internal completions (spelling,
  // translations, voice detection) must be able to commit without cancelling it.
  const presentation = ref != null && JSON.stringify([
    astyle, resolvedShowMainText, resolvedShowSpelling, resolvedShowGlossText, resolvedShowGlossEmoji,
    resolvedShowMainTextReadingGuide, resolvedShouldFadeNonCoreWords, glossTextTipLang, isEmojiBlackWhite,
    showTokenGlossPrefix_TO__, showActionPlayAudio, actionsPlacement, colorEmojiFontIsNoto,
    enableWordStreaks, !!activeWordDetailHandler, nonCoreWordsFadeOpacity,
  ]);
  const readiness = useMemo(createViewReadiness, [
    linearizedAText, spellingFormatSignature, validPreparedSpelling, presentation,
    preparedGlossEmojis, preparedTipLangGlosses, resolveGlossEmojiImage, userWordStreaks,
  ]);
  useLayoutEffect(readiness.mount, [readiness]);
  // A caller can hold the handle across await view.whenReady(). Read the
  // committed conversion for that revision, never a later word or guide.
  const committed = useRef<{
    revision: typeof readiness;
    spelling: AnnotatedSpelling | undefined;
  } | null>(null);
  useLayoutEffect(() => {
    committed.current = { revision: readiness, spelling: formattedSpelling };
    return () => { committed.current = null; };
  }, [readiness, formattedSpelling]);

  useImperativeHandle(ref, () => {
    const currentSpelling = () => committed.current?.revision === readiness
      ? committed.current.spelling : undefined;
    const getSpelling = () => currentSpelling()?.text ?? null;
    async function requestHTMLTableExport() {
      readiness.assertCurrent();
      const spelling = currentSpelling() ??
        await getAnnotatedSpelling(linearizedAText, spellingSystem ?? null, englishReading);
      readiness.assertCurrent();
      return getAnnotatedTextHTMLTableExport(linearizedAText, spelling);
    }
    const whenReady = () => readiness.wait(exportHTMLElementRef.current);
    async function requestImageData(scale?: number) {
      await whenReady();
      readiness.assertCurrent();
      const image = await captureAnnotatedTextImage(exportHTMLElementRef.current!, scale);
      readiness.assertCurrent();
      return image;
    }
    return {
      whenReady,
      requestImageData,
      requestDownloadImage: async (index: number) => {
        const scale = 4;
        const image = await requestImageData(scale);
        readiness.assertCurrent();
        downloadAnnotatedTextImage(image.dataUrl, index, scale);
      },
      requestHTMLTableExport,
      triggerSpeechSynthesis,
      getSpelling,
    };
    // Refresh callback refs (including BiTextView) when conversion completes.
  }, [readiness, formattedSpelling, linearizedAText, spellingSystem, englishReading, triggerSpeechSynthesis]);

  // DISPLAY: CORE WORD STATUSES
  useEffect(() => {
    let cancelled = false;
    setCoreWordStatusResult(null);

    if (!resolvedShouldFadeNonCoreWords) return;

    void Promise.all(
      linearizedAText.tokens.map(async (token) => {
        if (!isWordToken(token)) return null;
        // Await the async function, then negate its result.
        const isNotCoreWord = await lingopClient.isNotCoreWord(
          linearizedAText.lang,
          token.text,
          token.gloss ?? undefined,
        );
        return !isNotCoreWord;
      }),
    )
      .then((coreWordStatuses) => {
        if (!cancelled) {
          setCoreWordStatusResult({
            annotatedText: linearizedAText,
            statuses: coreWordStatuses,
          });
        }
      })
      .catch((error: unknown) => {
        // Fail open: unknown words stay fully visible if public data cannot load.
        if (!cancelled) {
          setCoreWordStatusResult({ annotatedText: linearizedAText, statuses: linearizedAText.tokens.map(() => null) });
          console.error("Error determining core-word statuses:", error);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [linearizedAText, lingopClient, resolvedShouldFadeNonCoreWords]);

  const actionsAreVertical =
    actionsPlacement === "TOP" || actionsPlacement === "BOTTOM";
  const actionsAtStart = actionsPlacement !== "LEFT_RIGHT";
  const mainLang = getLang(linearizedAText.lang);
  const mainScript = mainLang ? getLangScript(mainLang.g_script) : undefined;
  const actionButton = showActionPlayAudio && langIsSpeakable ? (
    <ActionButtonSpeak
      isSpeaking={isSpeaking}
      triggerSpeechSynthesis={triggerSpeechSynthesis}
    />
  ) : null;
  const shouldReserveActionSlot = showActionPlayAudio;
  const Box = inline ? "span" : "div";
  const actionSlotStyle: CSSProperties = inline ? { display: "inline-flex" } : actionsAreVertical
    ? { width: "100%", minHeight: 32 }
    : { minWidth: 32 };

  return (
    <Box
      className="annotated-text-view-wrapper"
      data-inline={inline || undefined}
      data-color-emoji-is-noto={usesNotoColor}
      data-color-emoji-is-apple={!usesNotoColor && systemColorEmojiFont === "APPLE"}
      data-emoji-loading={isLoadingEmojis ? "true" : "false"}
      dir={mainScript?.is_ltr === false ? "rtl" : undefined}
      data-actions-placement={actionsPlacement}
      style={inline ? { display: "inline" } : {
        display: "flex",
        width: "100%",
        alignItems: "stretch",
        flexDirection:
          actionsPlacement === "TOP"
            ? "column"
            : actionsPlacement === "BOTTOM"
              ? "column-reverse"
              : "row",
      }}
    >
      {/* React 19 hoists this to <head> and loads it once per page. */}
      {mainLangFontStylesheet && (
        <link rel="stylesheet" href={mainLangFontStylesheet} precedence="lingop-web-fonts" />
      )}
      {/* ACTION BUTTONS: START (LEFT) */}
      {/* Future: Smarter "splitting" of Action Buttons (on LEFT_RIGHT vs TOP),
          as actions increase. They may move into their own wrapper; now that
          Hint is deprecated, Speak is the only action button. - 20260621 */}
      {actionsAtStart && shouldReserveActionSlot && (
        <Box
          className="annotated-text-actions"
          style={actionSlotStyle}
        >
          {actionButton}
        </Box>
      )}

      {/* ANNOTATED TEXT VIEW */}
      <Box
        ref={setExportElement}
        className="annotated-text-view"
        data-phoneme-guides={phonemeGuides ? (astyle.spellingOnBottom ? "below" : "above") : undefined}
        data-annotation-pending={(spellingPending ||
          (resolvedShouldFadeNonCoreWords && !tokensCoreWordOrUnknownStatus)) || undefined}
        lang={linearizedAText.lang}
        aria-label={resolvedShowMainText ? linearizedAText.lang_text : undefined}
        style={{
          display: inline ? "inline" : "flex",
          flex: 1,
          flexWrap: "wrap",
          alignContent: "center",
          // Hinting can add gloss rows to only one token. Keep top alignment
          // as the row default so spelling and main-text content does not move
          // when a neighboring token expands downward; token groups stretch
          // their hit areas independently below.
          alignItems: "flex-start",
          rowGap: "0.25em",
          lineHeight: 1.2,
          ...astyle.css,
        }}
      >
        <Box className="tokens" style={{ display: "contents" }}>
          {/* Group tokens to prevent widows such as standalone punctuation. */}
          {tokenLayoutItems.map((layoutItem) => layoutItem.kind === "lineBreak" ? inline ? (
            <br key={layoutItem.key} className="token-line-break" />
          ) : (
            <Box
              key={layoutItem.key}
              className="token-line-break"
              aria-hidden="true"
              style={{
                flexBasis: "100%",
                height: layoutItem.isBlankLine ? "0.5em" : 0,
              }}
            />
          ) : (
            <Box
              key={layoutItem.key}
              className="token-group"
              style={{
                display: "inline-flex",
                // A neighboring token can add gloss rows that make this flex
                // line taller. Fill that height so every word's hover/tap
                // target includes the corresponding blank rows, while its
                // visible spelling and main-text content remains at the top.
                ...(inline ? { maxWidth: "100%", verticalAlign: "baseline" } : {}),
                alignSelf: "stretch",
                alignItems: "stretch",
              }}
            >
              {layoutItem.tokens.map(({ token, index }) => {
                const tokenEnglishGloss = getTokenEnglishGloss(
                  token,
                  showTokenGlossPrefix_TO__,
                );
                const wordSubMorphemes =
                  morphemesPerLinearToken[index] ?? [];
                const key = `${index}-${token.text}`;
                // Word is "unfamiliar" if ANY sub-morpheme is unfamiliar
                // (only root-and-pattern languages like mt have multiple).
                const isWordUnfamiliar = wordSubMorphemes.some(
                  ({ morpheme }) => {
                    const morphemeStreak =
                      userWordStreaks?.[linearizedAText.lang]?.[
                        morpheme.toUpperCase()
                      ] ?? 0;
                    return (
                      enableWordStreaks &&
                      !!userWordStreaksData &&
                      morphemeStreak < WORD_STREAK_LIMIT_FOR_AUTO_HINT
                    );
                  },
                );
                // Non-Core - Fade
                const wordIsCoreOrUnknown =
                  tokensCoreWordOrUnknownStatus?.[index] ?? true;
                const opacity =
                  resolvedShouldFadeNonCoreWords &&
                  !wordIsCoreOrUnknown &&
                  !isWordUnfamiliar
                    ? nonCoreWordsFadeOpacity
                    : 1;
                // English phoneme spans preserve literal spaces and punctuation.
                const tokenInlinePadding = phonemeGuides ? "0" : inlineTokenPadding(
                  index, linearizedAText.tokens.length, astyle.mainTextSize, astyle.wordSpacing,
                );

                return (
                  <Box
                    key={key}
                    className={`token${
                      activeWordDetailHandler && isWordToken(token)
                        ? " token-word-detail"
                        : ""
                    }${
                      activeWordDetailHandler &&
                      !enableWordStreaks &&
                      isWordToken(token)
                        ? " token-word-detail-only"
                        : ""
                    }${
                      activeWordDetailHandler &&
                      enableWordStreaks &&
                      isWordToken(token) &&
                      isWordUnfamiliar
                        ? " token-word-unfamiliar"
                        : ""
                    }`}
                    aria-hidden={
                      !isWordToken(token) && token.text.trim() === ""
                        ? true
                        : undefined
                    }
                    role={
                      activeWordDetailHandler && isWordToken(token)
                        ? "button"
                        : undefined
                    }
                    tabIndex={
                      activeWordDetailHandler && isWordToken(token)
                        ? 0
                        : undefined
                    }
                    aria-haspopup={
                      activeWordDetailHandler && isWordToken(token)
                        ? "dialog"
                        : undefined
                    }
                    style={{
                      display: "inline-flex",
                      flexDirection:
                        glossPlacementFlexDirections[astyle.glossPlacement],
                      alignItems: "center",
                      gap: DEFAULT_TOKEN_GLOSS_GAP,
                      minWidth: inline ? 0 : "max-content",
                      paddingInline: tokenInlinePadding,
                      opacity,
                      transition: "all 0.1s ease-in-out",
                    }}
                    onClick={
                      activeWordDetailHandler && isWordToken(token)
                        ? (event) => {
                            event.stopPropagation();
                            if (!enableWordStreaks) {
                              activeWordDetailHandler(
                                linearizedAText,
                                index,
                                event,
                                wordSubMorphemes,
                              );
                              return;
                            }
                            if (
                              !isWordUnfamiliar &&
                              setUserWordStreaksToValue
                            ) {
                              // A 1-way hint-toggle (the overlay handles
                              // de-hinting).
                              void setUserWordStreaksToValue(
                                linearizedAText.lang,
                                wordSubMorphemes.map(
                                  ({ morpheme }) => morpheme,
                                ),
                                1,
                              );
                            }
                            if (isWordUnfamiliar) {
                              activeWordDetailHandler(
                                linearizedAText,
                                index,
                                event,
                                wordSubMorphemes,
                              );
                            }
                          }
                        : undefined
                    }
                    onKeyDown={
                      activeWordDetailHandler && isWordToken(token)
                        ? (event) => {
                            if (event.key !== "Enter" && event.key !== " ") {
                              return;
                            }
                            event.preventDefault();
                            event.currentTarget.click();
                          }
                        : undefined
                    }
                  >
                    {/* MAIN TEXT + SPELLING */}
                    {(resolvedShowMainText ||
                      resolvedShowSpelling !== "NEVER") && (
                      <TokenSpellingAndMainView
                        _showSpelling={resolvedShowSpelling}
                        _showMainText={resolvedShowMainText}
                        annotatedText={linearizedAText}
                        astyle={astyle}
                        enableWordStreaks={enableWordStreaks}
                        l10nWordDetailHandler={activeWordDetailHandler}
                        mainLangFont={mainLangFont}
                        showMainTextReadingGuide={
                          resolvedShowMainTextReadingGuide
                        }
                        spellingSystem={spellingSystem}
                        token={token}
                        formattedParts={token.phoneticToken?.length || validPreparedSpelling ||
                          campEnglish || linearizedAText.lang.toLowerCase() === "ja"
                          ? displayParts(token, index, linearizedAText.lang, displaySpelling, resolvedShowMainText)
                          : undefined}
                        tokenCoreWordOrUnknownStatus={
                          tokensCoreWordOrUnknownStatus?.[index] ?? null
                        }
                      />
                    )}

                    {/* GLOSS: annotations that declare no gloss skip the
                        component entirely, matching OmniAccess's layout. */}
                    {linearizedAText.containsGloss &&
                      (resolvedShowGlossText !== "NEVER" ||
                        resolvedShowGlossEmoji !== "NEVER" ||
                        activeWordDetailHandler) && (
                        <TokenGlossView
                          astyle={astyle}
                          isEmojiBlackWhite={isEmojiBlackWhite}
                          colorFont={usesNotoColor ? "NOTO" : systemColorEmojiFont === "APPLE" ? "APPLE" : "OTHER"}
                          resolveGlossEmojiImage={resolveGlossEmojiImage}
                          glossTextTipLang={glossTextTipLang}
                          lang={linearizedAText.lang}
                          lingopClient={lingopClient}
                          enableWordStreaks={enableWordStreaks}
                          l10nWordDetailHandler={activeWordDetailHandler}
                          localShouldFadeNonCoreWords={
                            resolvedShouldFadeNonCoreWords
                          }
                          token={token}
                          tokenCoreWordOrUnknownStatus={
                            tokensCoreWordOrUnknownStatus?.[index] ?? null
                          }
                          wordSubMorphemes={wordSubMorphemes}
                          showGlossText={resolvedShowGlossText}
                          showGlossEmoji={resolvedShowGlossEmoji}
                          showTokenGlossPrefix_TO__={
                            showTokenGlossPrefix_TO__
                          }
                          resolvedEmoji={
                            tokenEnglishGloss
                              ? (preparedGlossEmojis && Object.hasOwn(preparedGlossEmojis, tokenEnglishGloss)
                                ? preparedGlossEmojis[tokenEnglishGloss]
                                : matchingEmojiBatch ? matchingEmojiBatch[tokenEnglishGloss] ?? null : undefined)
                              : null
                          }
                          preparedTipLangGloss={
                            tokenEnglishGloss &&
                            preparedTipLangGlosses &&
                            Object.hasOwn(preparedTipLangGlosses, tokenEnglishGloss)
                              ? preparedTipLangGlosses[tokenEnglishGloss]
                              : undefined
                          }
                        />
                      )}
                  </Box>
                );
              })}
            </Box>
          ))}
        </Box>
      </Box>

      {/* ACTION BUTTONS: END (RIGHT) */}
      {!actionsAtStart && shouldReserveActionSlot && (
        <Box className="annotated-text-actions" style={actionSlotStyle}>
          {actionButton}
        </Box>
      )}
    </Box>
  );
}

const LoadedAnnotatedTextView = forwardRef<
  AnnotatedTextViewHandle,
  LoadedAnnotatedTextViewProps
>(LoadedAnnotatedTextViewComponent);

function AnnotatedTextViewComponent(
  { annotatedText, ...props }: AnnotatedTextViewProps,
  ref: ForwardedRef<AnnotatedTextViewHandle>,
): ReactNode {
  if (!annotatedText) {
    const Box = props.inline ? "span" : "div";
    return (
      <Box
        className="annotated-text-view-wrapper annotated-text-view-loading"
        role="status"
        aria-live="polite"
      >
        <span className="annotated-text-loading-spinner" aria-hidden="true" />
        <span>Loading Annotations</span>
      </Box>
    );
  }

  return (
    <LoadedAnnotatedTextView
      {...props}
      annotatedText={annotatedText}
      ref={ref}
    />
  );
}

export const AnnotatedTextView = forwardRef<
  AnnotatedTextViewHandle,
  AnnotatedTextViewProps
>(AnnotatedTextViewComponent);

LoadedAnnotatedTextView.displayName = "LoadedAnnotatedTextView";
AnnotatedTextView.displayName = "AnnotatedTextView";
