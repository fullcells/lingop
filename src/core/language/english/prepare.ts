import { spellingSourceKey } from "../spelling-display.js";
import type { AnnotatedText, PhoneticToken } from "../../annotation/types.js";
import type { AnnotatedSpelling, SpellingPart } from "../annotation-spelling.js";
import { arpabetToIPA } from "../arpabet-to-ipa.js";
import { SpellingSystem } from "../spelling-systems.js";
import { wordNIpaToCLDiacritics } from "../word-and-ipa-to-cl-diacritics.js";
import { englishAccents, type EnglishAccent, type EnglishReading } from "./accents.js";
import { primaryUsReading } from "./us-pronunciation.js";
import { getSlimDifference } from "./slim-difference.js";
import { ipaToSlimPronunciation } from "./slim-ipa.js";
import { alignSlimPronunciation, parseDictionaryReading } from "./slim-phonetics.js";

async function ruleIPA(word: string, accent: EnglishAccent) {
  try {
    const { phonemize } = await import("phonemizer");
    const [ipa] = await phonemize(word, englishAccents[accent].voice);
    return ipa;
  } catch {
    return undefined;
  }
}

async function phonemes(word: string, accent: EnglishAccent, dictionary: string) {
  const parsed = accent === "us" && parseDictionaryReading(dictionary);
  if (parsed) return alignSlimPronunciation(word, parsed.sounds, parsed.stress);
  const ipa = await ruleIPA(word, accent);
  return ipa ? ipaToSlimPronunciation(word, ipa) : undefined;
}

function asParts(parts: PhoneticToken, sourceIndex: number, dots = false): SpellingPart[] {
  const hasCue = (part: PhoneticToken[number]) => !!part[1] && part[1] !== part[0];
  return parts.map(([chars, spelling = chars], i) => ({
    chars, spelling, unresolved: false, sourcePartIndices: [sourceIndex],
    ...(dots && i + 1 < parts.length && (hasCue(parts[i]!) || hasCue(parts[i + 1]!)) ? { dotAfter: true } : {}),
  }));
}

export async function prepareEnglishSpelling(
  annotation: Pick<AnnotatedText, "lang" | "tokens">,
  spellingSystem: SpellingSystem,
  reading: EnglishReading,
): Promise<AnnotatedSpelling> {
  const tokens: SpellingPart[][] = [];
  const fullTokens: SpellingPart[][] = [];
  for (const token of annotation.tokens) {
    const display: SpellingPart[] = [];
    const full: SpellingPart[] = [];
    tokens.push(display);
    fullTokens.push(full);
    const source = token.phoneticToken?.length && token.phoneticToken.map(p => p[0]).join("") === token.text
      ? token.phoneticToken : [[token.text] as [string]];
    for (const [index, [chars, raw]] of source.entries()) {
      // A gloss token may span multiple words. Keep punctuation and spaces in their original positions.
      const pieces = chars.match(/[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*|[^\p{L}\p{M}]+/gu) ?? [chars];
      for (const word of pieces) {
        const dictionary = pieces.length === 1 ? primaryUsReading(word, raw ?? "").trim() : "";
        const target = reading.mode === "one" ? reading.accent : reading.target;
        let complete: PhoneticToken = [[word]];
        let difference: PhoneticToken | undefined;
        if (token.isWord === 1 && /\p{L}/u.test(word)) {
          if (spellingSystem === SpellingSystem.EN_CL_PHONEMES) {
            const selected = await phonemes(word, target, dictionary);
            if (selected) complete = selected.parts;
            if (reading.mode === "diff") {
              const baseline = reading.source === target ? selected : await phonemes(word, reading.source, dictionary);
              difference = baseline && selected ? getSlimDifference(word, baseline, selected).parts : [[word, ""]];
            }
          } else {
            const ipa = target === "us" && parseDictionaryReading(dictionary)
              ? arpabetToIPA(dictionary, { reduceAh0ToSchwa: true })
              : await ruleIPA(word, target);
            if (ipa) complete = [[word, wordNIpaToCLDiacritics(word, word.toLowerCase() === "a" && target !== "us" ? "ə" : ipa)]];
          }
        }
        full.push(...asParts(complete, index));
        display.push(...asParts(difference ?? complete, index, spellingSystem === SpellingSystem.EN_CL_PHONEMES && reading.mode === "one"));
      }
    }
  }
  return {
    lang: annotation.lang, spellingSystem, sourceKey: spellingSourceKey(annotation.tokens), englishReading: reading, tokens,
    ...(reading.mode === "diff" ? { fullTokens } : {}),
    text: fullTokens.flat().map(p => p.spelling || p.chars).join(""),
  };
}
