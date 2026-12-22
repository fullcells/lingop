import { spellingSourceKey } from "./spelling-display.js";
import type { AnnotatedText } from "../annotation/types.js";
import { defaultEnglishReading, isCampEnglishSystem, legacyDiacriticAccents, type EnglishReading } from "./english/accents.js";
import type { SpellingSystem } from "./spelling-systems.js";
import { getSpellingContent } from "./spelling-content.js";

export type ReadingGuide = {
  annotatedText: AnnotatedText;
  preparedSpelling?: AnnotatedSpelling;
};

export type SpellingPart = {
  chars: string;
  spelling: string;
  /** Indices in the unchanged source token's phoneticToken (or [0] for its fallback). */
  sourcePartIndices: number[];
  unresolved: boolean;
};
export type AnnotatedSpelling = {
  /** Optional for compatibility with previously baked annotations. */
  sourceKey?: number;
  englishReading?: EnglishReading;
  fullTokens?: SpellingPart[][];
  lang: string;
  spellingSystem: SpellingSystem | null;
  /** Full pronunciation, independent of whether duplicate ruby is hidden. */
  text: string;
  tokens: SpellingPart[][];
};

/** Shared by renderers and build-time consumers. Never mutate source annotations. */
export async function getAnnotatedSpelling(
  annotation: Pick<AnnotatedText, "lang" | "tokens">,
  spellingSystem: SpellingSystem | null = null,
  englishReading: EnglishReading = defaultEnglishReading,
): Promise<AnnotatedSpelling> {
  if (annotation.lang.toLowerCase() === "en" && spellingSystem && isCampEnglishSystem(spellingSystem)) {
    const legacyAccent = legacyDiacriticAccents[spellingSystem];
    const reading = legacyAccent ? { mode: "one" as const, accent: legacyAccent } : englishReading;
    const { prepareEnglishSpelling } = await import("./english/prepare.js");
    return prepareEnglishSpelling(annotation, spellingSystem, reading);
  }
  if (annotation.lang.toLowerCase() === "ja") {
    const { getJapaneseAnnotatedSpelling } = await import("./japanese-spelling.js");
    return getJapaneseAnnotatedSpelling(annotation.tokens, spellingSystem, annotation.lang);
  }
  const tokens = await Promise.all(annotation.tokens.map(async token => Promise.all(
    (token.phoneticToken?.length ? token.phoneticToken : [[token.text]]).map(async (part, index) => ({
      chars: part[0]!,
      spelling: token.isWord !== 1 ? token.text : part.length > 1
        ? await getSpellingContent(annotation.lang, part as [string, string], spellingSystem, false)
        : part[0]!,
      sourcePartIndices: [index],
      unresolved: token.isWord === 1 && part.length < 2,
    })),
  )));
  return {
    lang: annotation.lang, spellingSystem, sourceKey: spellingSourceKey(annotation.tokens), tokens,
    text: tokens.map(parts => parts.map(part => part.spelling || part.chars).join(" ")).join(" "),
  };
}

export { getSpellingPartDisplay } from "./spelling-display.js";
