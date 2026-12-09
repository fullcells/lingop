import { estimateNumWords } from "./utils.js";

/**
 * Length limits for user-supplied text that is translated, annotated or spoken
 * without a persistent content reference (for example, CL Translate input).
 *
 * Words are counted with `estimateNumWords`, so the same limit allows a similar
 * amount of content in every language: 100 words is roughly 500–650 English
 * characters and 250 Chinese characters. `maxChars` is a backstop for text that
 * the word estimate undercounts, such as a long run without spaces in a
 * word-spaced language.
 *
 * - `input`: what a person types or pastes.
 * - `annotation` / `speech`: the focus-language side of a bilingual result.
 *   This is often a translation of the input and can be longer than it, so
 *   these limits are looser than `input`.
 */
export const TRANSIENT_TEXT_LIMITS = {
  input: { maxEstimatedWords: 100, maxChars: 2000 },
  annotation: { maxEstimatedWords: 250, maxChars: 2000 },
  speech: { maxEstimatedWords: 250, maxChars: 2000 },
} as const;

export type TransientTextKind = keyof typeof TRANSIENT_TEXT_LIMITS;

/**
 * Extra allowance a server applies on top of `TRANSIENT_TEXT_LIMITS`, so text
 * that a client on a slightly different Lingop release accepted is not then
 * rejected by the server.
 */
export const TRANSIENT_TEXT_SERVER_TOLERANCE = 1.1;

export type TransientTextLengthCheck = {
  ok: boolean;
  /** Which limit was exceeded, if any. Words are checked first. */
  exceeded: "words" | "chars" | null;
  estimatedWords: number;
  /** Unicode code points (an emoji counts once, unlike `String.length`). */
  chars: number;
  maxEstimatedWords: number;
  maxChars: number;
};

/** Counts Unicode code points, matching Postgres `char_length`. */
export function countTextChars(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

/**
 * Checks text against `TRANSIENT_TEXT_LIMITS[kind]`. Servers pass
 * `tolerance: TRANSIENT_TEXT_SERVER_TOLERANCE`.
 */
export function checkTransientTextLength({
  lang,
  text,
  kind = "input",
  tolerance = 1,
}: {
  lang: string;
  text: string;
  kind?: TransientTextKind;
  tolerance?: number;
}): TransientTextLengthCheck {
  const limits = TRANSIENT_TEXT_LIMITS[kind];
  const maxEstimatedWords = limits.maxEstimatedWords * tolerance;
  const maxChars = limits.maxChars * tolerance;
  const estimatedWords = estimateNumWords({ lang, text });
  const chars = countTextChars(text);
  const exceeded = estimatedWords > maxEstimatedWords
    ? "words"
    : chars > maxChars
      ? "chars"
      : null;
  return {
    ok: exceeded === null,
    exceeded,
    estimatedWords,
    chars,
    maxEstimatedWords,
    maxChars,
  };
}

/**
 * Normalizes multiline user input before it is translated or annotated:
 * unifies line endings, removes trailing spaces from each line, keeps at most
 * one blank line between paragraphs, and trims the start and end.
 */
export function normalizeTransientText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t 　]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
