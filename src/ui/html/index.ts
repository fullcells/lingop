import { renderGlossEmojiHTML, type GlossEmojiOptions } from "../gloss-emoji.js";
import type { AnnotatedSpelling } from "../../core/language/annotation-spelling.js";
import type { AnnotatedText, AnnotatedToken, ATokenSubMorphemes } from "../../core/annotation/types.js";
import type { EnglishReading } from "../../core/language/english/accents.js";
import { getJapaneseAnnotatedSpelling } from "../../core/language/japanese-spelling.js";
import { getSpellingPartDisplay, matchingSpelling } from "../../core/language/spelling-display.js";
import type { SpellingSystem } from "../../core/language/spelling-systems.js";
import { prepareDisplayText, staticDisplayParts } from "../annotated-text-model.js";
import {
  getTokenEnglishGloss, inlineTokenPadding, isVisible, isWordToken, layoutAnnotatedTokensWithLineBreaks, readingPadding,
} from "../annotated-text-utils.js";
import type { TripleDisplayState } from "../types.js";

export { getJapaneseAnnotatedSpelling, getSpellingPartDisplay };
export { convertAnnotatedEntryToAText } from "../../core/annotation/converters.js";

export type AnnotatedTextHTMLStyle = {
  mainTextSize?: number;
  spellingSize?: number;
  glossTextSize?: number;
  glossEmojiSize?: number;
  mainTextColor?: string;
  spellingColor?: string;
  glossTextColor?: string;
  glossEmojiColor?: string;
  wordSpacing?: number;
  spellingOnBottom?: boolean;
  glossPlacement?: "top" | "bottom" | "left" | "right";
  glossTextAboveEmoji?: boolean;
};

type TokenContext = {
  annotatedText: AnnotatedText;
  token: AnnotatedToken;
  index: number;
  morphemes: ATokenSubMorphemes;
};

export type AnnotatedTextHTMLOptions = {
  annotatedText: AnnotatedText;
  spellingSystem?: SpellingSystem | null;
  englishReading?: EnglishReading;
  preparedSpelling?: AnnotatedSpelling;
  showMainText?: boolean;
  showSpelling?: TripleDisplayState;
  showGlossText?: TripleDisplayState;
  showGlossEmoji?: TripleDisplayState;
  showTokenGlossPrefix_TO__?: boolean;
  isTokenHinted?: (context: TokenContext) => boolean;
  glossEmojiOptions?: GlossEmojiOptions;
  getTokenEmoji?: (context: TokenContext) => string | null | undefined;
  astyle?: AnnotatedTextHTMLStyle;
  /** Omit the outer language span when embedding in a host with its own typography. */
  fragment?: boolean;
  wordClassName?: string;
  glossClassName?: string;
  /** Limit Japanese ruby to kanji for traditional furigana worksheets. */
  kanjiOnly?: boolean;
};

function escapeText(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
function attribute(value: string): string {
  return escapeText(value).replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
function font(size?: number, color?: string): string {
  const px = size !== undefined && Number.isFinite(size) && size > 0 ? "font-size:" + size + "px;" : "";
  return px + (color && /^(?:#[a-f0-9]{3,8}|[a-z]+)$/i.test(color) ? "color:" + color + ";" : "");
}
function style(css: string): string {
  return css ? ' style="' + css + '"' : "";
}

function render(options: AnnotatedTextHTMLOptions, model: ReturnType<typeof prepareDisplayText>, spelling?: AnnotatedSpelling): string {
  const { linearizedAText: annotation, morphemesPerLinearToken } = model;
  const { lang, tokens } = annotation;
  const {
    showMainText = true, showSpelling = "ALWAYS", showGlossText = "NEVER", showGlossEmoji = "NEVER",
    showTokenGlossPrefix_TO__ = true, astyle: a = {}, fragment = false,
    wordClassName = fragment ? "" : "lingop-word", glossClassName = "lingop-gloss",
  } = options;
  const padding = readingPadding(spelling?.spellingSystem, null);
  const readingStyle = style(font(a.spellingSize, a.spellingColor) + (padding ? "padding-inline:" + padding + "px;" : ""));
  const rubyStyle = a.spellingOnBottom ? ' style="ruby-position:under"' : "";
  const baseStyle = font(a.mainTextSize, a.mainTextColor);
  const position = a.glossPlacement;
  const flow = position === "left" ? "row-reverse" : position === "right" ? "row"
    : position === "top" ? "column-reverse" : "column";

  function base(token: AnnotatedToken, index: number, hinted: boolean): string {
    const text = escapeText(token.text.replaceAll("‿", ""));
    if (!showMainText && showSpelling === "NEVER") return "";
    if (!isWordToken(token)) return text;
    if (!isVisible(showSpelling, hinted)) return showMainText ? text : "";
    const parts = staticDisplayParts(token, index, lang, spelling, showMainText);
    if (!parts.length) return text;
    return parts.map(part => {
      const chars = escapeText(part.chars.replaceAll("‿", ""));
      const { display } = part;
      if (!showMainText) return escapeText(display || part.chars);
      if (!display.trim() || (options.kanjiOnly && lang.toLowerCase() === "ja" && !/[\p{Script=Han}々]/u.test(part.chars))) return chars;
      return "<ruby" + rubyStyle + ">" + chars + "<rt" + readingStyle + ">" + escapeText(display) + "</rt></ruby>";
    }).join("");
  }

  function renderToken(token: AnnotatedToken, index: number): string {
    const context = { annotatedText: options.annotatedText, token, index, morphemes: morphemesPerLinearToken[index] ?? [] };
    const word = isWordToken(token);
    const needsHint = showSpelling === "ON_HINT" || showGlossText === "ON_HINT" || showGlossEmoji === "ON_HINT";
    const hinted = word && needsHint && (options.isTokenHinted?.(context) ?? false);
    let html = base(token, index, hinted);
    const gloss = annotation.containsGloss ? getTokenEnglishGloss(token, showTokenGlossPrefix_TO__) : null;
    const showEmoji = word && isVisible(showGlossEmoji, hinted);
    const emoji = showEmoji ? options.getTokenEmoji?.(context) : null;
    const label = gloss && (isVisible(showGlossText, hinted) || (showEmoji && !emoji))
      ? '<small lang="en" dir="ltr"' + style(font(a.glossTextSize, a.glossTextColor)) + ">" + escapeText(gloss) + "</small>" : "";
    const icon = emoji ? "<span" + style(font(a.glossEmojiSize, a.glossEmojiColor)) + ">" + renderGlossEmojiHTML(emoji, options.glossEmojiOptions) + "</span>" : "";
    if (icon || label) {
      const rows = a.glossTextAboveEmoji ? label + icon : icon + label;
      html = '<span class="' + attribute(glossClassName) + '" style="display:inline-flex;align-items:center;flex-direction:' + flow + '">' +
        (html ? "<span>" + html + "</span>" : "") +
        (icon && label ? '<span style="display:inline-flex;flex-direction:column;align-items:center">' + rows + "</span>" : rows) + "</span>";
    }
    if (!html) return "";
    const padding = a.wordSpacing && Number.isFinite(a.wordSpacing) && a.wordSpacing > 0
      ? "padding-inline:" + inlineTokenPadding(index, tokens.length, a.mainTextSize ?? 16, a.wordSpacing) : "";
    const name = word && wordClassName ? ' class="' + attribute(wordClassName) + '"' : "";
    return name || padding ? "<span" + name + style(padding) + ">" + html + "</span>" : html;
  }

  const body = layoutAnnotatedTokensWithLineBreaks(tokens).map(item => {
    if (item.kind === "lineBreak") return "<br>";
    const content = item.tokens.map(({ token, index }) => renderToken(token, index)).join("");
    // Adjacent nowrap spans can merge into one unbreakable run. Atomic inline
    // groups leave a line break opportunity between words. Preserve spaces in
    // languages with explicit word separators.
    if (!content || (fragment && item.tokens.length === 1)) return content;
    return '<span style="display:inline-block;white-space:pre">' + content + "</span>";
  }).join("");
  if (fragment) return body;
  return '<span class="lingop-annotated-text" lang="' + attribute(lang) + '" dir="auto"' +
    style(showMainText ? baseStyle : font(a.spellingSize, a.spellingColor)) + ">" + body + "</span>";
}

function prepare(options: AnnotatedTextHTMLOptions) {
  const model = prepareDisplayText(options.annotatedText);
  const system = options.spellingSystem === undefined ? options.preparedSpelling?.spellingSystem ?? null : options.spellingSystem;
  const prepared = matchingSpelling(model.linearizedAText, options.preparedSpelling, system, options.englishReading);
  return { model, system, prepared };
}

/** Synchronous for source readings, Japanese, or a matching precomputed conversion. */
export function renderAnnotatedTextHTMLSync(options: AnnotatedTextHTMLOptions): string {
  const { model, system, prepared } = prepare(options);
  const { lang, tokens } = model.linearizedAText;
  if (prepared || !system || options.showSpelling === "NEVER") return render(options, model, prepared);
  if (lang.toLowerCase() === "ja") return render(options, model, getJapaneseAnnotatedSpelling(tokens, system, lang));
  throw new Error("This spelling system requires matching preparedSpelling or renderAnnotatedTextHTML().");
}

/** Standalone markup with no React, DOM, or hydration requirement. */
export async function renderAnnotatedTextHTML(options: AnnotatedTextHTMLOptions): Promise<string> {
  const { model, system, prepared } = prepare(options);
  if (prepared || !system || options.showSpelling === "NEVER") return render(options, model, prepared);
  const { getAnnotatedSpelling } = await import("../../core/language/annotation-spelling.js");
  return render(options, model, await getAnnotatedSpelling(model.linearizedAText, system, options.englishReading));
}
