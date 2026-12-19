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

async function mandarin(text: string, place: boolean): Promise<PhoneticToken> {
  const { pinyin } = await import("pinyin-pro");
  const exception = place && placeExceptions[text];
  const syllables = exception ? exception.split(" ") :
    pinyin(text, { type: "array", toneSandhi: false });
  return Array.from(text, (ch, i) => {
    let reading = syllables[i];
    if (place && !exception) reading = placeSyllables[ch] ?? reading;
    if (ch === "還" && text[i + 1] === "沒") reading = "hái";
    if (ch === "嗎" && i === text.length - 1) reading = "ma";
    if (ch === "不" && text[i + 1] === "錯") reading = "bú";
    if (ch === "一" && /[次個題]/.test(text[i + 1] ?? "")) reading = text[i + 1] === "題" ? "yì" : "yí";
    return reading && reading !== ch ? [ch, reading] : [ch];
  });
}

// Keep the written spelling, including case and accents. The dots mark
// divisions in the word, not a phonetic transcription of a foreign name.
async function spanish(text: string): Promise<PhoneticToken> {
  const { getSyllables } = await import("silabajs");
  const loans: Record<string, string> = {
    Marshall: "Mar·shall", Liechtenstein: "Liech·ten·stein",
    Pinyin: "Pin·yin", Zhuyin: "Zhu·yin", Yale: "Yale",
  };
  const parts = getSyllables(text).syllables;
  const guide = loans[text] ?? parts.map(({ startIndex }, i) =>
    text.slice(startIndex, parts[i + 1]?.startIndex)).join("·");
  return [[text, guide.replaceAll("·", "") === text ? guide : text]];
}

/** Offline labels and proper names. Punctuation and numbers retain their own
 * boundaries and are never passed to a word-level converter. */
export async function annotateOfflineLabel(
  text: string, lang: "cmn-hant" | "ko" | "es", options: { place?: boolean } = {},
): Promise<AnnotatedToken[]> {
  const words = lang === "ko" ? /([가-힣]+)/u
    : lang === "cmn-hant" ? /(\p{Script=Han}+)/u : /([\p{L}\p{M}]+)/u;
  return Promise.all(text.normalize("NFC").split(words).map(async (part, i) => {
    if (!(i % 2)) return { text: part, isWord: 0, phoneticToken: null };
    const phoneticToken = lang === "ko" ? await getMainScriptReadingGuideToken(lang, part)
      : lang === "es" ? await spanish(part) : await mandarin(part, !!options.place);
    return { text: part, isWord: 1, phoneticToken };
  })).then(tokens => tokens.filter(t => t.text));
}
