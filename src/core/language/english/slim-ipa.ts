import { alignSlimPronunciation, type SlimPhone, type SlimPronunciation } from "./slim-phonetics.js";

// Longest-match aliases cover the contrasts used by the bundled English voices.
const vowels: Readonly<Record<string, SlimPhone>> = {
  "aɪ": "AY", "ɑɪ": "AY", "eɪ": "EY", "ei": "EY", "eː": "EY",
  "aʊ": "AW", "æʊ": "AW", "ʌʉ": "AW",
  "oʊ": "OW", "əʊ": "OW", "ʌʊ": "OW", "oː": "OW", "o": "AO",
  "ɔɪ": "OY", "aː": "AA", "aa": "AA", "ɑː": "AA", "ɑ": "AA",
  "a": "AE", "æ": "AE", "ɔː": "AO", "ɔ": "AO", "ɒ": "LOT",
  "e": "EH", "ɛ": "EH", "ɪ": "IH", "ᵻ": "IH", "iː": "IY", "i": "IY",
  "uː": "UW", "ʉː": "UW", "u": "UW", "ʉ": "UH", "ʊ": "UH",
  "ɜː": "NURSE", "ɜ": "AH", "ʌ": "AH", "ə": "AH", "ɐ": "AH",
  "ɚ": "ER", "ɝ": "ER", "əɹ": "ER", "ə˞": "ER", "ɜ˞": "ER",
  "eə": "SQUARE", "ɛə": "SQUARE", "ɪə": "NEAR", "oə": "FORCE", "ʊə": "CURE",
  "əɪ": "SCHWA_I", "əu": "SCHWA_U", "ɑə": "PALM_GLIDE",
};

const consonants: Readonly<Record<string, SlimPhone>> = {
  b: "B", "tʃ": "CH", d: "D", "d̪": "D", "ð": "DH", f: "F", g: "G", "ɡ": "G", h: "HH",
  "dʒ": "JH", k: "K", l: "L", "ɫ": "L", m: "M", n: "N", "ŋ": "NG", p: "P",
  r: "R", "ɹ": "R", "ɻ": "R", s: "S", "ʃ": "SH", t: "T", "t̪": "T", "θ": "TH",
  v: "V", w: "W", "ʍ": "WH", j: "Y", z: "Z", "ʒ": "ZH", "ɾ": "FLAP",
};

const symbols = [...Object.keys(vowels), ...Object.keys(consonants)].sort((a, b) => b.length - a.length);

/** Converts one English IPA reading, as returned by eSpeak, using the shared Slim aligner. */
export function ipaToSlimPronunciation(word: string, ipa: string): SlimPronunciation | undefined {
  const source = ipa.trim().replace(/^\/(.*)\/$|^\[(.*)\]$/u, "$1$2")
    .normalize("NFC").replaceAll(":", "ː").replace(/[͜͡\u200c\u200d]/gu, "")
    .replace(/ɚ[rɹɻ]/gu, "ɚ");
  const sounds: SlimPhone[] = [];
  const stress: boolean[] = [];
  let pendingStress = false;
  for (let offset = 0; offset < source.length;) {
    const mark = source[offset];
    if (mark === "ˈ" || mark === "ˌ") {
      pendingStress = true;
      offset++;
      continue;
    }
    if (mark === "." || mark === "ː" || mark === "ˑ") {
      offset++;
      continue;
    }
    const symbol = symbols.find((candidate) => source.startsWith(candidate, offset));
    if (!symbol) return undefined;
    const vowel = vowels[symbol];
    // eSpeak uses a long o before a rhotic consonant in words like "door".
    const rhoticLongO = symbol === "oː" && /^[rɹɻ]/u.test(source.slice(offset + symbol.length));
    sounds.push(rhoticLongO ? "AO" : vowel ?? consonants[symbol]!);
    stress.push(Boolean(vowel) && pendingStress);
    if (vowel) pendingStress = false;
    offset += symbol.length;
  }
  return sounds.length > 0 && !pendingStress ? alignSlimPronunciation(word, sounds, stress) : undefined;
}
