import { getSpellingPartDisplay } from "../core/language/spelling-display.js";
import { SpellingSystem } from "../core/language/spelling-systems.js";
import type { TripleDisplayState } from "./types.js";
import type { AnnotatedToken, PhoneticPart } from "../core/annotation/types.js";

export type IndexedAnnotatedToken = { index: number; token: AnnotatedToken };

/** Group tokens that should not wrap onto a line by themselves. */
export function groupAnnotatedTokensToPreventWidows(
  tokens: AnnotatedToken[],
): IndexedAnnotatedToken[][] {
  const groups: IndexedAnnotatedToken[][] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    const indexedToken = { index, token };

    // Group the Japanese opening quote with the next token when one exists.
    if (indexedToken.token.text === "「" && index + 1 < tokens.length) {
      const nextToken = tokens[index + 1];
      if (!nextToken) continue;
      groups.push([indexedToken, { index: index + 1, token: nextToken }]);
      index += 1;
      continue;
    }

    // Standard: group a trailing non-word token with the preceding group so
    // punctuation cannot become a visual orphan on the next line.
    if (indexedToken.token.isWord !== 0 || groups.length === 0) {
      groups.push([indexedToken]);
    } else {
      groups[groups.length - 1]?.push(indexedToken);
    }
  }
  return groups;
}

/**
 * Split tokens into display lines at explicit line breaks. A token containing
 * a line break is split into fragments; each keeps its source index, but a
 * fragment of a multi-line token drops its phonetics, which cannot stay aligned
 * to the whole original token. Empty fragments are omitted, so a whitespace
 * token such as "\n\n" leaves an empty line between its neighbours.
 */
export function splitAnnotatedTokensIntoLines(
  tokens: AnnotatedToken[],
): IndexedAnnotatedToken[][] {
  const lines: IndexedAnnotatedToken[][] = [[]];
  tokens.forEach((token, index) => {
    const fragments = token.text.split(/\r\n|\r|\n/);
    fragments.forEach((text, fragmentIndex) => {
      if (fragmentIndex > 0) lines.push([]);
      if (!text) return;
      const fragment = fragments.length === 1
        ? token
        : { ...token, text, phoneticToken: null };
      lines[lines.length - 1]!.push({ token: fragment, index });
    });
  });
  return lines;
}

/**
 * Split tokens into lines, then group each line to prevent widows. Indices in
 * the result refer to the original tokens.
 */
export function groupAnnotatedTokenLinesToPreventWidows(
  tokens: AnnotatedToken[],
): IndexedAnnotatedToken[][][] {
  return splitAnnotatedTokensIntoLines(tokens).map((line) =>
    groupAnnotatedTokensToPreventWidows(line.map(({ token }) => token))
      .map((group) => group.map(({ index }) => line[index]!)),
  );
}

export type AnnotatedTokenLayoutItem =
  | { kind: "group"; key: string; tokens: IndexedAnnotatedToken[] }
  | { kind: "lineBreak"; key: string; isBlankLine: boolean };

/**
 * Flat layout for a wrapping flex row: widow-safe token groups, with a line
 * break item wherever the text has one. Leading and trailing blank lines are
 * dropped; `isBlankLine` marks an empty line between paragraphs.
 */
export function layoutAnnotatedTokensWithLineBreaks(
  tokens: AnnotatedToken[],
): AnnotatedTokenLayoutItem[] {
  const lines = groupAnnotatedTokenLinesToPreventWidows(tokens);
  const first = lines.findIndex((line) => line.length > 0);
  if (first === -1) return [];
  let last = lines.length - 1;
  while (last > first && lines[last]!.length === 0) last -= 1;

  const items: AnnotatedTokenLayoutItem[] = [];
  for (let lineIndex = first; lineIndex <= last; lineIndex += 1) {
    const line = lines[lineIndex]!;
    if (lineIndex > first) {
      items.push({
        kind: "lineBreak",
        key: `line-break-${lineIndex}`,
        isBlankLine: line.length === 0,
      });
    }
    line.forEach((group, groupIndex) => {
      items.push({
        kind: "group",
        key: `${lineIndex}-${groupIndex}-${group[0]?.index ?? 0}`,
        tokens: group,
      });
    });
  }
  return items;
}

export function phoneticPartToSpelling(
  [chars, spelling]: PhoneticPart,
  lang: string,
  showMainText: boolean,
): string {
  return getSpellingPartDisplay({ chars, spelling: spelling ?? chars, unresolved: false }, lang, showMainText);
}

export function isWordToken(token: AnnotatedToken): boolean {
  return token.isWord === 1;
}

export function isVisible(state: TripleDisplayState, hinted: boolean): boolean {
  return state === "ALWAYS" || (state === "ON_HINT" && hinted);
}

export function getTokenEnglishGloss(token: AnnotatedToken, showPrefix: boolean): string | null {
  const gloss = isWordToken(token) ? token.gloss ?? null : null;
  return gloss && !showPrefix ? gloss.replace(/^to /i, "") : gloss;
}

/** Space in px on each side of a reading, for every renderer, so that readings wider than their characters
 * don't run together ("muk6luk6"). Two make OmniAccess's 0.125rem gap. Characters move only for a reading
 * wider than they are, so kana stay joined. A caller's own gap replaces it, and Simple Phonemes hints
 * share the letters of one word. */
export function readingPadding(system: SpellingSystem | null | undefined, gap: string | number | null | undefined): number {
  return gap == null && system !== SpellingSystem.EN_CL_PHONEMES ? 1 : 0;
}

export function inlineTokenPadding(index: number, count: number, size: number, spacing: number): string {
  return index === count - 1 ? "0" : (size / 5 * spacing / 2).toFixed(2) + "px";
}
