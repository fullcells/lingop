import type { AnnotatedToken, PhoneticPart } from "../core/annotation/types.js";
import {
  doesLangMainScriptHaveReadingGuide, getAnnotatedSpelling, getMainScriptReadingGuideToken,
  selectedEnglishReading, SpellingSystemsByLang,
  type EnglishSpellingPreferences, type SpellingSystem,
} from "../core/language/index.js";
import { calendarCapabilities, type CalendarDisplay, type CalendarFormat } from "./format.js";
import { calendarWords } from "./words/index.js";
import { clockParts, type DateWords } from "./words/numbers.js";
import { japaneseDate, japaneseTime, japaneseWeekday } from "./words/japaneseGuide.js";
import { thaiCalendarReading } from "./words/thaiGuide.js";
import { dateFields } from "./dateFields.js";
import type { ReadingGuide as Guide } from "../core/language/annotation-spelling.js";

export type CalendarGuides = Record<"time" | "date" | "weekday", Guide>;

// Calendar vocabulary is finite. Keep it local, so an open clock doesn't need
// a new annotation request each minute. The Hakka, Taiwanese and Wu spellings
// use Lingop's calendar vocabulary and its default dialects.
function syllables(chars: string, spellings: string): Record<string, string> {
  const sounds = spellings.split(" ");
  if (sounds.length !== Array.from(chars).length) throw new Error("Mismatched calendar readings");
  return Object.fromEntries(Array.from(chars, (char, i) => [char, sounds[i]!]));
}

function phoneticParts(text: string, sounds: Record<string, string>) {
  return Array.from(text, (char): PhoneticPart => {
    const reading = sounds[char];
    return reading ? [char, reading] : [char];
  });
}

const mandarin = syllables(
  "零一二三四五六七八九十兩两年月日點点分半星期凌晨上中下午晚",
  "líng yī èr sān sì wǔ liù qī bā jiǔ shí liǎng liǎng nián yuè rì diǎn diǎn fēn bàn xīng qī líng chén shàng zhōng xià wǔ wǎn",
);
const chinese: Record<string, Record<string, string>> = {
  "cmn-hans": mandarin,
  "cmn-hant": mandarin,
  yue: syllables(
    "零一二三四五六七八九十兩年月日號點分半星期凌晨朝早中午下晝夜晚",
    "ling4 jat1 ji6 saam1 sei3 ng5 luk6 cat1 baat3 gau2 sap6 loeng5 nin4 jyut6 jat6 hou6 dim2 fan1 bun3 sing1 kei4 ling4 san4 ziu1 zou2 zung1 ng5 haa6 zau3 je6 maan5",
  ),
  hak: syllables(
    "零一二三四五六七八九十兩年月日號點分半星期夜朝晨當晝下暗晡頭",
    "langˇ idˋ ngi samˊ xi ngˋ liugˋ qidˋ badˋ giuˋ siib liongˋ ngienˇ ngied ngidˋ ho diamˋ bunˊ ban senˊ kiˇ ia zeuˊ siinˇ dongˊ zu haˊ am buˊ teuˇ",
  ),
  nan: syllables(
    "零一二三四五六七八九十兩年月日點分半拜暝頂晡中晝下暗時",
    "lîng tsi̍t jī sann sì gōo la̍k tshit peh káu tsa̍p nn̄g nî gue̍h ji̍t tiám hun puànn pài mê tíng poo tiong tàu ē àm sî",
  ),
  wuu: syllables(
    "零一二三四五六七八九十两年月日号点分半礼拜夜上中浪向下里",
    "lin ih nyi sae sy ng loh tshih paeh cieu seh lian nyie nyuih nyih ghau tie fen poe li pa ya zaon tson laon shian gho li",
  ),
};

// The English entries are Lingop ARPAbet. The remaining entries are broad
// word readings (eSpeak NG, plus Filipino, Galician and Hausa calendar terms).
async function loadVocabulary(lang: string): Promise<Record<string, string>> {
  const { default: data } = await import("./pronunciations.js");
  return data[lang] ?? {};
}

function pronunciation(lang: string, word: string, next: string | undefined, vocabulary: Record<string, string>) {
  let reading = vocabulary[word];
  if (!reading) return "";
  // French hour counters require liaison, e.g. dix heures and neuf heures.
  if (lang === "fr" && next === "heures") {
    if (["deux", "trois", "vingt-deux", "vingt-trois"].includes(word)) reading += "z";
    if (["six", "dix"].includes(word)) reading = reading.replace(/s$/, "z");
    if (word === "neuf") reading = "nœv";
    if (word === "vingt") reading = "vɛ̃t";
  }
  return reading;
}

function guide(lang: string, text: string, tokens: AnnotatedToken[]): Guide {
  return {
    annotatedText: {
      lang, lang_text: text, tokens, containsGloss: false, containsPhonetics: tokens.some(t => t.isWord === 1), owner_id: null, ref: null,
    },
  };
}

async function wordTokens(lang: string, text: string, vocabulary: Record<string, string>): Promise<AnnotatedToken[]> {
  const localScript = doesLangMainScriptHaveReadingGuide(lang);
  const pieces = text.split(lang === "en" ? /([\s,&-]+)/ : /([\s,]+)/).filter(Boolean);
  return Promise.all(pieces.map(async (word, i): Promise<AnnotatedToken> => {
    if (/^[\s,&-]+$/.test(word)) return { text: word, isWord: 0 };
    if (lang === "th") return { text: word, isWord: 1, phoneticToken: thaiCalendarReading(word) };
    if (localScript) return { text: word, isWord: 1, phoneticToken: await getMainScriptReadingGuideToken(lang, word) };
    const reading = pronunciation(lang, word.toLowerCase(), pieces[i + 2]?.toLowerCase(), vocabulary);
    return { text: word, isWord: 1, phoneticToken: [[word, reading]] };
  }));
}

// The title uses different readings from calendar counters, e.g. 日 in 日付.
const titleSounds: Record<string, Record<string, string>> = {
  ja: syllables("日付と時刻", "ひ づけ と じ こく"),
  yue: syllables("日期同時間", "jat6 kei4 tung4 si4 gaan3"),
  "cmn-hans": syllables("日期和时间", "rì qī hé shí jiān"),
  "cmn-hant": syllables("日期與時間", "rì qī yǔ shí jiān"),
  hak: syllables("日期摎時間", "ngidˋ kiˇ lauˊ siiˇ gienˊ"),
  nan: syllables("日期佮時間", "ji̍t kî kah sî kan"),
  wuu: syllables("日期搭时间", "zeh ji taeh zy cie"),
};

export async function getCalendarTitleGuide(lang: string, title: string): Promise<Guide | undefined> {
  if (!calendarCapabilities(lang).guides) return;
  const sounds = titleSounds[lang];
  const tokens = sounds
    ? [{ text: title, isWord: 1, phoneticToken: phoneticParts(title, sounds) }]
    : await wordTokens(lang, title, doesLangMainScriptHaveReadingGuide(lang) ? {} : await loadVocabulary(lang));
  // Keep the translated label usable while a new translation awaits its readings.
  if (tokens.some(t => t.isWord && !t.phoneticToken?.every(part => part[1]))) return;
  return guide(lang, title, tokens);
}

type Unit = { text: string; spoken?: string };

function numericDate(lang: string, display: CalendarDisplay, words: DateWords): Unit[][] {
  return dateFields(display.dateParts, words).map(({ text, spoken, type }): Unit[] => {
    if (!spoken || (!chinese[lang] && lang !== "ko")) return [{ text, spoken }];
    const number = text.slice(0, -1);
    const count = type === "year" && chinese[lang]
      ? Array.from(number, (digit, i) => ({ text: digit, spoken: spoken.charAt(i) }))
      : [{ text: number, spoken: spoken.slice(0, -1) }];
    return [...count, { text: text.slice(-1), spoken: spoken.slice(-1) }];
  });
}

function numericTime(lang: string, display: CalendarDisplay, words: NonNullable<ReturnType<typeof calendarWords>>): Unit[][] {
  const units = words.units;
  return display.timeParts.map(({ type, value }) => {
    // Intl may print 下午 even when the conversational form uses 晚上.
    const sounds = chinese[lang];
    if (type === "dayPeriod" && sounds && Array.from(value).every(char => sounds[char])) {
      return Array.from(value, text => ({ text, spoken: text }));
    }
    const spoken = type === "hour" || type === "minute" || type === "dayPeriod" ? units[type] : "";
    return [{ text: value, spoken: spoken || "" }];
  });
}

export async function getCalendarGuides(
  lang: string, now: Date, settings: CalendarFormat, display: CalendarDisplay,
  preferred?: SpellingSystem, englishPreferences?: EnglishSpellingPreferences,
  reuse?: Pick<CalendarGuides, "date" | "weekday">,
): Promise<CalendarGuides> {
  const hourCycle = display.timeParts.some(p => p.type === "dayPeriod") ? "h12" : "h23";
  const words = calendarCapabilities(lang).guides
    ? display.words ?? calendarWords(lang, now, { ...settings, inWords: false, hourCycle }, display.monthName)
    : undefined;
  if (!words) {
    const plain = (text: string) => guide(lang, text, [{ text, isWord: 0 }]);
    return { date: plain(display.date), time: plain(display.time), weekday: plain(display.weekday) };
  }
  if (lang === "ja") {
    return {
      date: reuse?.date ?? guide(lang, display.date, japaneseDate(now, display, words.dateUnits)),
      time: guide(lang, display.time, japaneseTime(now, display, words.units)),
      weekday: reuse?.weekday ?? guide(lang, display.weekday, japaneseWeekday(now, display.weekday)),
    };
  }

  const localScript = doesLangMainScriptHaveReadingGuide(lang);
  const sounds = chinese[lang];
  const vocabulary = !localScript && !sounds ? await loadVocabulary(lang) : {};
  async function tokenize(text: string): Promise<AnnotatedToken[]> {
    if (sounds) {
      const groups = text === words?.time ? clockParts(words.units) : text === words?.date
        ? Object.values(words.dateUnits) : [text];
      return groups.filter((word): word is string => !!word).map(word => ({
        text: word, isWord: 1, phoneticToken: phoneticParts(word, sounds),
      }));
    }
    return wordTokens(lang, text, vocabulary);
  }

  // Convert the spoken words first. In particular Lingop's English converter
  // needs "twenty" as its input, even when it renders the result above "20".
  const system = preferred ?? SpellingSystemsByLang[lang]?.[0] ?? null;
  const english = lang === "en" && system && englishPreferences
    ? selectedEnglishReading(system, englishPreferences) : undefined;
  async function prepare({ text: chars, spoken }: Unit) {
    let spelling = "";
    if (spoken) {
      const tokens = await tokenize(spoken);
      const result = await getAnnotatedSpelling({ lang, tokens }, system, english);
      spelling = (result.fullTokens ?? result.tokens).map((parts, i) =>
        tokens[i]?.isWord ? parts.map(p => p.spelling).join(sounds ? " " : lang === "th" ? "-" : "") : tokens[i]?.text
      ).join("");
    }
    return { chars, spelling, sourcePartIndices: [0], unresolved: !spelling };
  }

  async function digital(text: string, groups: Unit[][]): Promise<Guide> {
    const tokens = groups.map(group => ({
      text: group.map(unit => unit.text).join(""), isWord: group.some(unit => unit.spoken) ? 1 : 0,
    }));
    const parts = await Promise.all(groups.map(group => Promise.all(group.map(prepare))));
    return {
      ...guide(lang, text, tokens),
      preparedSpelling: {
        lang, spellingSystem: system, ...(english && { englishReading: english }), tokens: parts,
        text: parts.flat().map(p => p.spelling).filter(Boolean).join(" "),
      },
    };
  }

  const weekday = reuse?.weekday ?? guide(lang, display.weekday, await tokenize(display.weekday));
  if (display.words) {
    return {
      weekday, date: reuse?.date ?? guide(lang, display.date, await tokenize(display.date)),
      time: guide(lang, display.time, await tokenize(display.time)),
    };
  }
  const [date, time] = await Promise.all([
    reuse?.date ?? digital(display.date, numericDate(lang, display, words.dateUnits)),
    digital(display.time, numericTime(lang, display, words)),
  ]);
  return { weekday, date, time };
}
