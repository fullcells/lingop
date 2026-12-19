import type { AnnotatedToken, PhoneticToken } from "../annotation/types.js";
import { getMainScriptReadingGuideToken } from "./main-script-reading-guide.js";

// Taiwan place readings, checked against the Ministry of Education's
// Revised Mandarin Chinese Dictionary. Restrict ambiguous readings to names.
const placeSyllables: Record<string, string> = {
  亞: "yà", 塞: "sè", 喀: "kà", 都: "dū", 秘: "bì", 突: "tú",
};
const placeExceptions: Record<string, string> = {
  斯洛伐克: "sī luò fā kè",
  蒙古: "méng gǔ",
  厄利垂亞: "è lì chuí yǎ",
  沙烏地阿拉伯: "shā wū dì à lā bó",
};

type MandarinLocale = "cmn-hans" | "cmn-hant";
const mainlandNames: Record<string, string> = {
  洪都拉斯: "hóng dū lā sī",
  朝鲜: "cháo xiǎn",
};

async function mandarin(text: string, place: boolean, lang: MandarinLocale): Promise<PhoneticToken> {
  const { pinyin } = await import("pinyin-pro");
  const taiwan = lang === "cmn-hant";
  const exception = place && (taiwan ? placeExceptions : mainlandNames)[text];
  const syllables = exception ? exception.split(" ") :
    pinyin(text, { type: "array", toneSandhi: false });
  return Array.from(text, (ch, i) => {
    let reading = syllables[i];
    if (place && !exception && taiwan) reading = placeSyllables[ch] ?? reading;
    if (place && !taiwan && ch === "塞") reading = "sài";
    if (/[還还]/.test(ch) && /[沒没]/.test(text[i + 1] ?? "")) reading = "hái";
    if (/[嗎吗]/.test(ch) && i === text.length - 1) reading = "ma";
    if (ch === "不" && /[錯错]/.test(text[i + 1] ?? "")) reading = "bú";
    if (ch === "一" && /[次個題个题]/.test(text[i + 1] ?? "")) reading = /[題题]/.test(text[i + 1] ?? "") ? "yì" : "yí";
    return reading && reading !== ch ? [ch, reading] : [ch];
  });
}

// Keep the written spelling, including case and accents. The dots mark
// divisions in the word, not a phonetic transcription of a foreign name.
async function spanish(text: string): Promise<PhoneticToken> {
  const { getSyllables } = await import("silabajs");
  const loans: Record<string, string> = {
    Marshall: "Mar·shall",
    Pinyin: "Pin·yin", Zhuyin: "Zhu·yin", Yale: "Yale",
  };
  const parts = getSyllables(text).syllables;
  const guide = loans[text] ?? parts.map(({ startIndex }, i) =>
    text.slice(startIndex, parts[i + 1]?.startIndex)).join("·");
  return [[text, guide.replaceAll("·", "") === text ? guide : text]];
}

// Load only the selected language. Unlisted words stay unresolved so that
// a changed upstream spelling can never silently receive a guessed reading.
const dictionaries = {
  ms: () => import("./data/reading-ms.js"),
  fil: () => import("./data/reading-fil.js"),
  kk: () => import("./data/reading-kk.js"),
  eu: () => import("./data/reading-eu.js"),
  id: () => import("./data/reading-id.js"),
  uz: () => import("./data/reading-uz.js"),
  gl: () => import("./data/reading-gl.js"),
  th: () => import("./data/reading-th.js"),
  el: () => import("./data/reading-el.js"),
  mt: () => import("./data/reading-mt.js"),
  fr: () => import("./data/reading-fr.js"),
  de: () => import("./data/reading-de.js"),
};
export type OfflineLabelLanguage = MandarinLocale | "ko" | "es" | keyof typeof dictionaries;

/** Offline labels and proper names. Punctuation and numbers retain their own
 * boundaries and are never passed to a word-level converter. */
export async function annotateOfflineLabel(
  text: string, lang: OfflineLabelLanguage, options: { place?: boolean } = {},
): Promise<AnnotatedToken[]> {
  if (Object.hasOwn(dictionaries, lang)) {
    const lexicon: {
      default: Readonly<Record<string, string>>;
      placeReadings?: (text: string) => Readonly<Record<string, string>>;
    } = await dictionaries[lang as keyof typeof dictionaries]();
    const readings = options.place && lexicon.placeReadings
      ? lexicon.placeReadings(text.normalize("NFC").replaceAll("'", "’"))
      : lexicon.default;
    const tokens: AnnotatedToken[] = [];
    // An apostrophe can finish a Maltese word (ta’, erġa’). Keep it
    // attached to the word so it isn't copied into the pronunciation.
    const word = lang === "mt"
      ? /([\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*[’']?)/u
      : lang === "uz"
        ? /([\p{L}\p{M}]+(?:[-’‘'][\p{L}\p{M}]+)*)/u
        : /([\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*)/u;
    text.normalize("NFC").split(word).forEach((part, index) => {
      if (!part) return;
      if (!(index % 2)) {
        tokens.push({ text: part, isWord: 0, phoneticToken: null });
        return;
      }
      // Uzbek oʻ and gʻ are letters. Normalize common keyboard forms
      // only for lookup, preserving the original spelling in the token.
      const key = lang === "uz"
        ? part.replace(/([OoGg])['’‘]/gu, "$1ʻ").replaceAll("'", "’")
        : part.replaceAll("'", "’");
      const guide = Object.hasOwn(readings, key) && readings[key];
      tokens.push({ text: part, isWord: 1, phoneticToken: [guide ? [part, guide] : [part]] });
    });
    return tokens;
  }
  const words = lang === "ko" ? /([가-힣]+)/u
    : lang.startsWith("cmn-") ? /(\p{Script=Han}+)/u : /([\p{L}\p{M}]+)/u;
  return Promise.all(text.normalize("NFC").split(words).map(async (part, i) => {
    if (!(i % 2)) return { text: part, isWord: 0, phoneticToken: null };
    const phoneticToken = lang === "ko" ? await getMainScriptReadingGuideToken(lang, part)
      : lang === "es" ? await spanish(part) : await mandarin(part, !!options.place, lang as MandarinLocale);
    return { text: part, isWord: 1, phoneticToken };
  })).then(tokens => tokens.filter(t => t.text));
}
