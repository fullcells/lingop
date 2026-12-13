import type { AnnotatedText, AnnotatedToken } from "../annotation/types.js";
import type { AnnotatedSpelling, SpellingPart } from "./annotation-spelling.js";
import { englishReadingKey, type EnglishReading } from "./english/accents.js";
import { SpellingSystem } from "./spelling-systems.js";

function aligned(parts: SpellingPart[] | undefined, token: AnnotatedToken): parts is SpellingPart[] {
  return !!parts && parts.map(p => p.chars).join("") === token.text;
}

/** An inexpensive cache check for edited readings on identical base text.
 * Older persisted spellings still get language, preference and alignment checks. */
export function spellingSourceKey(tokens: AnnotatedToken[]): number {
  const source = JSON.stringify(tokens.map(token => [token.isWord, token.phoneticToken]));
  let key = 2166136261;
  for (let i = 0; i < source.length; i++) key = Math.imul(key ^ source.charCodeAt(i), 16777619);
  return key >>> 0;
}

/** Never mix stale conversions with the active annotation or reading preference. */
export function matchingSpelling(
  annotation: Pick<AnnotatedText, "lang" | "tokens">,
  prepared: AnnotatedSpelling | undefined,
  system: SpellingSystem | null,
  englishReading?: EnglishReading,
): AnnotatedSpelling | undefined {
  if (!prepared || prepared.lang !== annotation.lang || prepared.spellingSystem !== system) return;
  if (englishReading && (!prepared.englishReading ||
      englishReadingKey(prepared.englishReading) !== englishReadingKey(englishReading))) return;
  if (prepared.sourceKey !== undefined && prepared.sourceKey !== spellingSourceKey(annotation.tokens)) return;
  if (prepared.fullTokens && (prepared.fullTokens.length !== annotation.tokens.length ||
    !annotation.tokens.every((token, i) => aligned(prepared.fullTokens?.[i], token)))) return;
  if (prepared.tokens.length !== annotation.tokens.length ||
      !annotation.tokens.every((token, i) => aligned(prepared.tokens[i], token))) return;
  return prepared;
}

/** Line fragments must never repeat a whole token's prepared reading. */
export function tokenSpellingParts(
  prepared: AnnotatedSpelling | undefined, index: number, token: AnnotatedToken, showMainText: boolean,
): SpellingPart[] | undefined {
  const parts = prepared?.tokens[index];
  if (!aligned(parts, token)) return;
  return (!showMainText && prepared?.fullTokens?.[index]) || parts;
}

/** Hiding duplicate ruby is presentation only. Exports retain the complete spelling. */
export function getSpellingPartDisplay(
  part: Pick<SpellingPart, "spelling" | "chars" | "unresolved">, lang: string, showMainText: boolean,
  system?: SpellingSystem | null,
): string {
  if (part.unresolved && (!part.spelling || part.chars === part.spelling)) return showMainText ? "\u00a0" : part.chars;
  if (showMainText && part.spelling === part.chars &&
      ((lang.toLowerCase() === "ja" && (part.chars !== "ー" || system === SpellingSystem.JA_KATAKANA)) || system === SpellingSystem.EN_CL_PHONEMES)) return "\u00a0";
  return part.spelling;
}

export function sourceParts(token: AnnotatedToken): SpellingPart[] {
  const parts = token.phoneticToken;
  if (!parts?.length || parts.map(([base]) => base).join("") !== token.text) return [];
  return parts.map(([chars, reading], i) => ({
    chars, spelling: reading ?? "", unresolved: !reading, sourcePartIndices: [i],
  }));
}
