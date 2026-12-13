import { linearizeTemplaticAText } from "../core/annotation/converters.js";
import type { AnnotatedSpelling, SpellingPart } from "../core/language/annotation-spelling.js";
import { getSpellingPartDisplay, sourceParts, tokenSpellingParts } from "../core/language/spelling-display.js";
import type { SpellingSystem } from "../core/language/spelling-systems.js";
import type { AnnotatedText, AnnotatedToken } from "../core/annotation/types.js";
import { stripDisambiguatorFromToken } from "../core/misc.js";

/** Prepare the same display tokens before spelling conversion on every platform. */
export function prepareDisplayText(annotation: AnnotatedText) {
  const model = linearizeTemplaticAText(annotation);
  const { linearizedAText } = model;
  const tokens = linearizedAText.tokens.map(stripDisambiguatorFromToken);
  if (tokens.every((token, i) => token === linearizedAText.tokens[i])) return model;
  return { ...model, linearizedAText: { ...linearizedAText, tokens } };
}

export type DisplayPart = SpellingPart & { display: string };

function present(parts: SpellingPart[], lang: string, showMainText: boolean, system?: SpellingSystem | null): DisplayPart[] {
  return parts.map(part => ({
    ...part,
    display: /^\s+$/.test(part.chars) ? part.chars : getSpellingPartDisplay(part, lang, showMainText, system),
  }));
}

/** Keep the original reading and alignment beside the visible row. A renderer
 * can still supply local reading guides when there is no matching conversion. */
export function displayParts(
  token: AnnotatedToken, index: number, lang: string, spelling: AnnotatedSpelling | undefined,
  showMainText: boolean,
): DisplayPart[] | undefined {
  const parts = tokenSpellingParts(spelling, index, token, showMainText);
  return parts && present(parts, lang, showMainText, spelling?.spellingSystem);
}

/** Static renderers have no asynchronous token-local fallback. */
export function staticDisplayParts(
  token: AnnotatedToken, index: number, lang: string, spelling: AnnotatedSpelling | undefined,
  showMainText: boolean,
): DisplayPart[] {
  return displayParts(token, index, lang, spelling, showMainText) ?? present(sourceParts(token), lang, showMainText);
}
