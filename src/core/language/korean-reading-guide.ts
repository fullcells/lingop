import {
  applyPronunciationRules,
  applyRomanMapping,
  romanize,
  splitHangulToJamos,
} from "koroman";

import { koreanBoundaryHints } from "./korean-boundary-hints.js";

type BoundaryAction = keyof typeof koreanBoundaryHints;
type BoundaryHint = { word: string; offset: number; action: BoundaryAction };

const hintsByPair = new Map<string, BoundaryHint[]>();
for (const action of Object.keys(koreanBoundaryHints) as BoundaryAction[]) {
  for (const marked of koreanBoundaryHints[action]) {
    const offset = marked.indexOf("|");
    const word = marked.replace("|", "");
    const pair = word.slice(offset - 1, offset + 1);
    const hints = hintsByPair.get(pair) ?? [];
    hints.push({ word, offset, action });
    hintsByPair.set(pair, hints);
  }
}
for (const hints of hintsByPair.values()) {
  hints.sort((a, b) => b.word.length - a.word.length || b.offset - a.offset);
}

// Positional jamo: final ㄴ, ㅁ, ㄹ, ㅌ, ㅍ and their corresponding onsets.
const onsetForCoda: Readonly<Record<string, string>> = {
  "ᆫ": "ᄂ", "ᆷ": "ᄆ", "ᆯ": "ᄅ", "ᇀ": "ᄐ", "ᇁ": "ᄑ",
};

function boundaryAction(word: string, i: number, coda: string, vowel: string): BoundaryAction {
  const hints = hintsByPair.get(word.slice(i - 1, i + 1));
  const lexical = hints?.find(({ word: context, offset }) =>
    i >= offset && word.startsWith(context, i - offset));
  if (lexical) return lexical.action;

  // ㄴ/ㅁ link to an empty onset. Lexical boundaries above can block
  // liaison or insert ㄴ, as in 담요 and 솜이불.
  if (coda === "ᆫ" || coda === "ᆷ") return "carry";
  // 에- and 으- particles/endings preserve an aspirated coda as the next onset.
  if ((coda === "ᇀ" || coda === "ᇁ") && (vowel === "ᅦ" || vowel === "ᅳ")) return "carry";
  return "keep";
}

function prepareWord(word: string): string {
  const syllables = Array.from(prepareFinalIp(word), char => char.normalize("NFD"));
  for (let i = 1; i < syllables.length; i++) {
    const previous = syllables[i - 1]!;
    const current = syllables[i]!;
    if (previous.length !== 3 || current[0] !== "ᄋ") continue;
    const coda = previous.charAt(2);
    switch (boundaryAction(word, i, coda, current.charAt(1))) {
      case "carry": {
        const onset = onsetForCoda[coda];
        if (onset) {
          syllables[i - 1] = previous.slice(0, -1);
          syllables[i] = onset + current.slice(1);
        }
        break;
      }
      case "insertN":
        syllables[i] = "ᄂ" + current.slice(1);
        break;
    }
  }
  // Before 하-/해-, final ㅅ feeds Koroman's existing ㄷ + ㅎ → ㅌ rule.
  return syllables.join("").replace(/\u11ba(?=\u1112[\u1161\u1162])/gu, "\u11ae").normalize("NFC");
}

// Revised Romanization §3.1(4) keeps ㅎ after a noun's final ㄱ, even
// though 북한 is pronounced [부칸]. Split only at the start of the name
// so 북한산 keeps its h, 수북한 still aspirates, and 한 can link to a vowel.
// https://www.korean.go.kr/front/mcfaq/mcfaqView.do?mcfaq_seq=6642
function splitNounBoundaries(text: string): string[] {
  return text.split(/((?:^|[^가-힣])북)(?=한)/u).filter(Boolean);
}

/** Avoid Koroman's mutable global dictionary: guides depend only on the input. */
export function romanizeKorean(text: string): string {
  return splitNounBoundaries(text).map(unit =>
    romanize(unit.replace(/[가-힣]+/gu, prepareWord), { useCustomDictionary: false }),
  ).join("");
}

/**
 * Koroman 1.0.16's -잎 prepass is not exported from its package entry point.
 * Apply it before ordinary liaison so that e.g. 밤잎 retains its inserted ㄴ.
 */
function prepareFinalIp(text: string): string {
  if (text.length < 2 || !text.endsWith("잎")) return text;
  const precedingSyllable = text.charCodeAt(text.length - 2) - 0xac00;
  return precedingSyllable % 28 !== 0 ? `${text.slice(0, -1)}닢` : text;
}

/**
 * Process a whole Hangul sequence before aligning its pronounced syllables to
 * written syllables. Consonants may migrate (먹어요 → meo / geo / yo); vowels
 * retain their order and anchor the alignment. This preserves Koroman's RR
 * policy, including its deliberate omission of some tense consonants.
 *
 * This adapter depends on the pinned 1.0.16 intermediate representation:
 * initial/medial/final jamo, literal `ll` for lateral assimilation, and optional
 * internal hyphens. Unexpected output falls back to a whole-token annotation.
 */
export function getKoreanSyllableSpellings(text: string): string[] | null {
  if (!/^[가-힣]+$/u.test(text)) return null;
  const units = splitNounBoundaries(text).map(unit => splitHangulToJamos(prepareWord(unit)).jamoString);
  const jamoString = units.join("");
  const pronounced = units.map(unit => applyPronunciationRules(unit)).join("");
  // A silent onset may be removed by the ㅎ + ㅇ rule (좋아 → jo / a).
  // In `ll`, the first l is the preceding coda, the second the next onset.
  const syllables = pronounced.match(
    /[\u1100-\u1112l]?[\u1161-\u1175][\u11a8-\u11c2l]?-?/gu,
  );
  if (!syllables || syllables.join("") !== pronounced) return null;
  const originalVowels = jamoString.match(/[\u1161-\u1175]/gu);
  const outputVowels = pronounced.match(/[\u1161-\u1175]/gu);
  if (
    syllables.length !== text.length ||
    originalVowels?.join("") !== outputVowels?.join("")
  ) return null;

  const spellings = syllables.map((syllable) => applyRomanMapping(syllable));
  return spellings.every(Boolean) && spellings.join("") === romanizeKorean(text)
    ? spellings
    : null;
}
