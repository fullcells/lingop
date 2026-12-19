/**
 * Standard Thai, from syllabified phonetic Thai (คำอ่าน). This is deliberately
 * not a word segmenter. Spell out implicit vowels, omit silent letters, write
 * real clusters with phinthu (กฺร), mark leading ห (หฺน), and spell finals as
 * pronounced. Loans can retain final ส, ฟ and ล. Tone exceptions belong in
 * the input spelling. Reject unsupported syllables rather than lose a tone.
 */
const onsets: Readonly<Record<string, string>> = {
  ก: "k", ข: "kh", ฃ: "kh", ค: "kh", ฅ: "kh", ฆ: "kh", ง: "ng",
  จ: "j", ฉ: "ch", ช: "ch", ซ: "s", ฌ: "ch", ญ: "y",
  ฎ: "d", ฏ: "t", ฐ: "th", ฑ: "th", ฒ: "th", ณ: "n",
  ด: "d", ต: "t", ถ: "th", ท: "th", ธ: "th", น: "n",
  บ: "b", ป: "p", ผ: "ph", ฝ: "f", พ: "ph", ฟ: "f", ภ: "ph", ม: "m",
  ย: "y", ร: "r", ล: "l", ว: "w", ศ: "s", ษ: "s", ส: "s", ห: "h",
  ฬ: "l", อ: "", ฮ: "h",
};
const finals: Readonly<Record<string, string>> = {
  ก: "k", ง: "ng", ด: "t", ต: "t", น: "n", บ: "p", ป: "p",
  ม: "m", ย: "i", ว: "w", ส: "s", ฟ: "f", ล: "l",
};

// [nucleus, long, built-in glide or nasal]. The first vowel takes the accent.
type Vowel = readonly [string, boolean, string?];
const vowels: Readonly<Record<string, Vowel>> = {
  "-ะ": ["a", false], "-ั": ["a", false], "-า": ["a", true],
  "-ิ": ["i", false], "-ี": ["i", true], "-ึ": ["ɯ", false],
  "-ือ": ["ɯ", true], "-ื": ["ɯ", true], "-ุ": ["u", false], "-ู": ["u", true],
  "เ-ะ": ["e", false], "เ-็": ["e", false], "เ-": ["e", true],
  "แ-ะ": ["ɛ", false], "แ-็": ["ɛ", false], "แ-": ["ɛ", true],
  "โ-ะ": ["o", false], "-": ["o", false], "โ-": ["o", true],
  "เ-ย": ["ɤ", true, "i"], "เ-าะ": ["ɔ", false], "-็อ": ["ɔ", false], "-อ": ["ɔ", true],
  "เ-อะ": ["ɤ", false], "เ-อ": ["ɤ", true], "เ-ิ": ["ɤ", true],
  "เ-ีย": ["ia", true], "เ-ือ": ["ɯa", true], "-ัว": ["ua", true], "-ว": ["ua", true],
  "เ-ียะ": ["ia", false], "เ-ือะ": ["ɯa", false], "-ัวะ": ["ua", false],
  "ไ-": ["a", false, "i"], "ใ-": ["a", false, "i"],
  "เ-า": ["a", false, "o"], "-ำ": ["a", false, "m"],
};

const accents = { mid: "", low: "\u0300", falling: "\u0302", high: "\u0301", rising: "\u030c" };
function tone(first: string, mark: string, live: boolean, long: boolean): keyof typeof accents {
  const high = "ขฃฉฐถผฝศษสห".includes(first);
  const low = !high && !"กจฎฏดตบปอ".includes(first);
  if (mark === "่") return low ? "falling" : "low";
  if (mark === "้") return low ? "high" : "falling";
  if (mark === "๊") return "high";
  if (mark === "๋") return "rising";
  if (live) return high ? "rising" : "mid";
  if (!low) return "low";
  return long ? "falling" : "high";
}

function renderSyllable(syllable: string): string {
  const fail = (): never => { throw new Error(`Unsupported Thai phonetic syllable: ${syllable}`); };
  const marks = syllable.match(/[่้๊๋]/gu) ?? [];
  if (marks.length > 1) return fail();
  const parsed = /^([เแโใไ]?)([ก-ฮ])(?:ฺ([ก-ฮ]))?(.*)$/u.exec(syllable.replace(/[่้๊๋]/u, ""));
  if (!parsed) return fail();
  const [, prefix, first, second, rest] = parsed;
  if (!first || !Object.hasOwn(onsets, first) || (second && !Object.hasOwn(onsets, second))) return fail();
  if (second && !(first === "ห" ? "งญนมยรลว" : "รลว").includes(second)) return fail();
  const onset = (first === "ห" && second ? "" : onsets[first]!) + (second ? onsets[second]! : "");
  const shape = prefix + "-" + rest;
  let vowel = vowels[shape];
  let final = "";
  if (!vowel) {
    final = finals[shape.slice(-1)] ?? "";
    vowel = vowels[shape.slice(0, -1)];
    // A loan may end in /ais/ (ไอซ์). Other built-in codas finish the syllable.
    if (!final || !vowel || (vowel[2] && shape !== "ไ-ส")) return fail();
  } else if (["-", "-ั", "-ื", "-ว", "เ-ิ", "แ-็", "เ-็", "-็อ"].includes(shape)) {
    return fail();
  }
  const [nucleus, long, glide] = vowel;
  const coda = (glide ?? "") + final;
  const live = coda ? !["k", "p", "t", "s", "f"].includes(final) : long;
  const accent = accents[tone(first, marks[0] ?? "", live, long)];
  return onset + nucleus[0] + accent + (long ? nucleus : nucleus.slice(1)) + coda;
}

/** Hyphens mark known syllable breaks. A doubled vowel signals length. */
export function romanizeThaiReading(reading: string): string {
  return reading.normalize("NFC").split("-").map(renderSyllable).join("-").normalize("NFC");
}
