import assert from "node:assert/strict";
import { test } from "vitest";
import { getAnnotatedSpelling, SpellingSystem, SpellingSystemsByLang } from "../core/language/index.js";
import { getCalendarGuides, getCalendarTitleGuide } from "./guides.js";
import { dateFields } from "./dateFields.js";
import { thaiCalendarReading } from "./words/thaiGuide.js";
import pronunciations from "./pronunciations.js";
import { calendarWordLanguages } from "./words/index.js";
import { calendarTranslations } from "./translations.js";
import {
  calendarCapabilities, calendarDefaults, createCalendarFormatter, parseCalendarSettings,
} from "./format.js";
import { calendarFallbacks, createFallbackFormatter } from "./fallbacks.js";

const local = new Date(2026, 8, 20, 14, 5, 9);
const spaces = (text: string) => text.replace(/\s/g, " ");

test("every focus language has a date, weekday and independently speakable local time", () => {
  for (const lang of calendarWordLanguages) {
    const display = createCalendarFormatter(lang, calendarDefaults)(local);
    assert.ok(display.shortDate && display.date && display.time && display.spokenTime, lang);
    assert.doesNotMatch(display.date, /M09/, lang);
    assert.ok(display.weekday && display.shortWeekday, lang);
    if (lang !== "en") assert.doesNotMatch(display.weekday, /Sunday/, lang);
    assert.equal(display.timeParts.map(p => p.value).join(""), display.time, lang);
    assert.ok(!display.timeParts.some(p => p.type === "second"), lang);
  }
});

test("calendar formatting follows local midnight and the selected calendar conventions", () => {
  const ja = createCalendarFormatter("ja", calendarDefaults);
  const before = ja(new Date(2026, 11, 31, 23, 59, 59));
  const after = ja(new Date(2027, 0, 1));
  assert.equal(before.date, "2026年12月31日");
  assert.equal(before.weekday, "木曜日");
  assert.equal(before.spokenTime, "23時59分");
  assert.equal(after.date, "2027年1月1日");
  assert.equal(after.weekday, "金曜日");
  assert.equal(after.spokenTime, "0時");
  assert.match(createCalendarFormatter("th", calendarDefaults)(local).date, /2569/);
  for (const lang of ["cmn-hans", "cmn-hant", "hak", "nan", "wuu"]) {
    assert.match(createCalendarFormatter(lang, calendarDefaults)(local).date, /2026年9月20日/, lang);
  }
});

test("Hong Kong Cantonese uses a spoken date, Sunday and the appropriate part of the day", () => {
  const format = createCalendarFormatter("yue", calendarDefaults);
  assert.equal(format(local).shortDate, "9月20號");
  assert.equal(format(local).date, "2026年9月20號");
  assert.equal(format(local).weekday, "星期日");
  assert.equal(format(local).spokenTime, "下晝兩點零五分");
  assert.equal(format(new Date(2026, 8, 20, 8, 30)).spokenTime, "朝早八點半");
  assert.equal(format(new Date(2026, 8, 20, 21)).spokenTime, "夜晚九點");
  assert.equal(format(new Date(2026, 8, 20, 0)).spokenTime, "凌晨十二點");
});

test("format options change both the visible and spoken values", () => {
  const settings = { ...calendarDefaults, weekday: false, year: false, hourCycle: "h12" } as const;
  const ja = createCalendarFormatter("ja", settings)(local);
  assert.equal(ja.date, "9月20日");
  assert.equal(ja.time, "午後2:05");
  assert.equal(ja.spokenTime, "午後2時5分");
  assert.equal(createCalendarFormatter("ko", settings)(local).spokenTime, "오후 2시 5분");
  assert.equal(createCalendarFormatter("cmn-hant", settings)(local).spokenTime, "下午2點5分");
  const english = createCalendarFormatter("en", { ...settings, hourCycle: "h23" });
  assert.equal(english(local).date, "September 20");
  assert.equal(english(local).time, "14:05");
  assert.equal(english(new Date(2026, 0, 1)).time, "00:00");
});

const inWords = { ...calendarDefaults, inWords: true };

test("unregistered languages keep numeric dates and time even with saved word mode", async () => {
  for (const lang of ["pt", "it", "ar", "arz", "tok", "not a locale", "constructor"]) {
    assert.deepEqual(calendarCapabilities(lang), { inWords: false, guides: false });
    const numeric = createCalendarFormatter(lang, calendarDefaults)(local);
    const fallback = createCalendarFormatter(lang, inWords)(local);
    assert.deepEqual(fallback, numeric);
    assert.ok(fallback.date && fallback.time && fallback.spokenTime);
    const guides = await getCalendarGuides(lang, local, inWords, fallback);
    assert.equal(guides.time.annotatedText.containsPhonetics, false);
    assert.equal(await getCalendarTitleGuide(lang, "Date & Time"), undefined);
  }
});

test("structured date fields keep counters and spoken order independent of print order", () => {
  for (const lang of calendarWordLanguages) {
    assert.deepEqual(calendarCapabilities(lang), { inWords: true, guides: lang !== "vi" }, lang);
    for (const year of [true, false]) {
      const printed = createCalendarFormatter(lang, { ...calendarDefaults, year })(local);
      const { words } = createCalendarFormatter(lang, { ...inWords, year })(local);
      assert.ok(words, lang);
      const fields = dateFields(printed.dateParts, words.dateUnits);
      assert.equal(fields.map(f => f.text).join(""), printed.date, lang);
      assert.equal(fields.find(f => f.type === "day")?.spoken, words.dateUnits.day, lang);
      assert.equal(fields.find(f => f.type === "month")?.spoken, words.dateUnits.month, lang);
      assert.equal(fields.some(f => f.type === "year"), year, lang);
      if (lang === "ta") assert.equal(fields[0].type, "day");
      if (lang === "ja") assert.equal(fields.at(-1)?.text, "20日");
      if (lang === "yue") assert.equal(fields.at(-1)?.text, "20號");
    }
  }
});

test("Vietnamese keeps tones and day periods in the text without phonetic guides", async () => {
  assert.ok(calendarWordLanguages.includes("vi"));
  const title = calendarTranslations.vi!["Date & Time"]!;
  assert.equal(title, "Ngày và giờ");
  assert.equal(await getCalendarTitleGuide("vi", title), undefined);
  const now = new Date(2026, 8, 21, 14, 15);
  const format = createCalendarFormatter("vi", inWords);
  assert.equal(format(now).date, "ngày hai mươi mốt tháng chín năm hai nghìn không trăm hai mươi sáu");
  assert.equal(format(now).time, "mười bốn giờ mười lăm phút");
  assert.equal(format(new Date(2005, 0, 1)).date, "ngày một tháng một năm hai nghìn không trăm linh năm");
  assert.equal(format(new Date(2000, 10, 11)).date, "ngày mười một tháng mười một năm hai nghìn");
  const twelve = createCalendarFormatter("vi", { ...inWords, year: false, hourCycle: "h12" });
  assert.equal(twelve(now).date, "ngày hai mươi mốt tháng chín");
  assert.equal(twelve(now).spokenTime, "hai giờ mười lăm phút chiều");
  assert.equal(twelve(new Date(2026, 0, 1)).spokenTime, "mười hai giờ đêm");
  assert.equal(twelve(new Date(2026, 0, 1, 12, 5)).spokenTime, "mười hai giờ năm phút trưa");
  for (const settings of [calendarDefaults, inWords]) {
    const display = createCalendarFormatter("vi", settings)(now);
    const guides = await getCalendarGuides("vi", now, settings, display);
    for (const part of ["time", "date", "weekday"] as const) {
      assert.equal(guides[part].annotatedText.lang_text, display[part]);
      assert.equal(guides[part].annotatedText.containsPhonetics, false);
      assert.equal(guides[part].preparedSpelling, undefined);
    }
  }
});

test("Thai calendar words have aligned, explicit readings without a runtime converter", async () => {
  const title = await getCalendarTitleGuide("th", "วันที่และเวลา");
  assert.deepEqual(title?.annotatedText.tokens[0].phoneticToken, [
    ["วันที่", "wan-thîi"], ["และ", "lɛ́"], ["เวลา", "wee-laa"],
  ]);
  const vocabulary = new Set<string>();
  for (const hourCycle of ["h12", "h23"] as const) {
    const format = createCalendarFormatter("th", { ...inWords, hourCycle });
    for (let i = 0; i < 1440; i++) {
      const sample = format(new Date(2000 + i % 100, i % 12, i % 31 + 1, 0, i));
      for (const field of [sample.date, sample.time, sample.weekday]) {
        for (const word of field.split(" ")) vocabulary.add(word);
      }
    }
  }
  for (const word of vocabulary) {
    const parts = thaiCalendarReading(word);
    assert.ok(parts && parts.every(([, sound]) => sound), word);
    assert.equal(parts.map(([text]) => text).join(""), word);
  }
  const digital = await readings("th", local, calendarDefaults);
  assert.match(digital.date, /sìp/);
  assert.doesNotMatch(digital.date + digital.time + digital.weekday, /\p{Script=Thai}/u);
});

test("a minute tick can reuse unchanged day guides and replace just the time", async () => {
  for (const lang of ["ja", "yue", "en", "th"]) {
    const format = createCalendarFormatter(lang, calendarDefaults);
    const next = new Date(local.getTime() + 60000);
    const first = await getCalendarGuides(lang, local, calendarDefaults, format(local));
    const second = await getCalendarGuides(lang, next, calendarDefaults, format(next), undefined, undefined, first);
    assert.equal(first.date, second.date);
    assert.equal(first.weekday, second.weekday);
    assert.notEqual(first.time.annotatedText.lang_text, second.time.annotatedText.lang_text);
  }
});

async function readings(lang: string, date: Date, settings = inWords, system = SpellingSystemsByLang[lang]?.[0]) {
  const display = createCalendarFormatter(lang, settings)(date);
  const guides = await getCalendarGuides(lang, date, settings, display, system);
  const result = { time: "", date: "", weekday: "" };
  for (const part of ["time", "date", "weekday"] as const) {
    const { annotatedText, preparedSpelling } = guides[part];
    const { tokens } = annotatedText;
    const label = lang + " " + display[part];
    assert.equal(annotatedText.lang_text, display[part]);
    assert.equal(tokens.map(t => t.text).join(""), display[part], label);
    const spelling = preparedSpelling ?? await getAnnotatedSpelling(annotatedText, system);
    result[part] = spelling.tokens.map((parts, i) => {
      assert.equal(parts.map(p => p.chars).join(""), tokens[i].text, label);
      if (!tokens[i].isWord) return "";
      const value = parts.map(p => p.spelling).join(lang === "ja" ? "" : " ");
      assert.ok(value.trim(), label + " missing " + tokens[i].text);
      return value;
    }).filter(Boolean).join(" ");
  }
  return result;
}

test("title guides preserve each translated label and cover its words", async () => {
  for (const lang of calendarWordLanguages) {
    if (!calendarCapabilities(lang).guides) continue;
    const title = lang === "en" ? "Date & Time"
      : calendarTranslations[lang]!["Date & Time"]!;
    const guide = await getCalendarTitleGuide(lang, title);
    assert.ok(guide, lang);
    const { annotatedText } = guide;
    const system = lang === "en" ? SpellingSystem.EN_IPA : SpellingSystemsByLang[lang]?.[0];
    const spelling = await getAnnotatedSpelling(annotatedText, system);
    assert.equal(spelling.tokens.flat().map(p => p.chars).join(""), title, lang);
    for (const [i, parts] of spelling.tokens.entries()) {
      if (annotatedText.tokens[i].isWord) assert.ok(parts.some(p => p.spelling.trim()), lang);
    }
  }
  assert.equal(await getCalendarTitleGuide("ja", "未登録"), undefined);
});

test("Japanese guides pair individual characters, irregular words and digital units with their readings", async () => {
  const now = new Date(2026, 3, 1, 10, 9);
  const guides = await getCalendarGuides("ja", now, inWords, createCalendarFormatter("ja", inWords)(now));
  const parts = (part: keyof typeof guides) => guides[part].annotatedText.tokens.flatMap(t => t.phoneticToken);
  assert.deepEqual(parts("time"), [
    ["午", "ご"], ["前", "ぜん"], ["十", "じゅう"], ["時", "じ"], ["九", "きゅう"], ["分", "ふん"],
  ]);
  assert.deepEqual(parts("date").slice(-3), [["四", "し"], ["月", "がつ"], ["一日", "ついたち"]]);
  assert.deepEqual(parts("weekday"), [["水", "すい"], ["曜", "よう"], ["日", "び"]]);
  assert.equal((await readings("ja", now, calendarDefaults)).time, "juuji kyuufun");
});

test("Japanese guides follow counters, irregular days and the chosen spelling system", async () => {
  const read = (date: Date, settings = inWords, system?: SpellingSystem) =>
    readings("ja", date, settings, system);
  const sample = new Date(2026, 11, 22, 10, 9);
  assert.deepEqual(await read(sample), {
    time: "gozen juuji kyuufun", date: "nisennijuurokunen juunigatsu nijuuninichi", weekday: "kayoubi",
  });
  const kana = SpellingSystem.JA_HIRAGANA;
  const short = { ...inWords, year: false, weekday: false };
  assert.deepEqual(await read(new Date(2026, 3, 1, 4, 1), short, kana), {
    time: "ごぜん よじ いっぷん", date: "しがつ ついたち", weekday: "",
  });
  assert.equal((await read(new Date(2026, 8, 20, 9, 30), short, kana)).date, "くがつ はつか");
  assert.equal((await read(new Date(2026, 8, 24, 12), short, kana)).time, "しょうご");
  assert.equal((await read(new Date(2026, 8, 24, 12), { ...calendarDefaults, hourCycle: "h12" }, kana)).time, "ごご じゅうにじ");
  assert.equal((await read(new Date(2026, 8, 24, 16, 30), calendarDefaults, kana)).time, "じゅうろくじ さんじゅっぷん");
  assert.equal((await read(new Date(2026, 8, 24, 16, 30), inWords, kana)).time, "ごご よじ はん");
});

test("Cantonese and Mandarin guides retain the language's tones and counters", async () => {
  const read = (lang: string) => readings(lang, local);
  assert.deepEqual(await read("yue"), {
    date: "ji6 ling4 ji6 luk6 nin4 gau2 jyut6 ji6 sap6 hou6", weekday: "sing1 kei4 jat6",
    time: "haa6 zau3 loeng5 dim2 ling4 ng5 fan1",
  });
  for (const lang of ["cmn-hant", "cmn-hans"]) assert.equal((await read(lang)).time, "xià wǔ liǎng diǎn líng wǔ fēn");
});

test("English honors IPA preferences and French links hours to the preceding number", async () => {
  const now = new Date(2026, 11, 22, 10, 9);
  const ipa = await readings("en", now, inWords, SpellingSystem.EN_IPA);
  assert.match(ipa.time, /tɛn/);
  assert.match(ipa.weekday, /deɪ/);
  assert.equal((await readings("fr", now)).time, "diz œʁ nœf");
});

test("digital guides stay with the printed period and hour when idiomatic speech differs", async () => {
  const date = new Date(2026, 11, 22, 23, 50);
  const settings = { ...calendarDefaults, hourCycle: "h12" as const };
  const read = (lang: string) => getCalendarGuides(lang, date, settings, createCalendarFormatter(lang, settings)(date));
  const spanish = await read("es");
  assert.equal(spanish.time.preparedSpelling?.tokens[0][0].chars, "11");
  assert.match(spanish.time.preparedSpelling!.tokens[0][0].spelling, /onθe/);
  assert.match(createCalendarFormatter("es", { ...settings, inWords: true })(date).time, /doce menos diez/);
  const chinese = await read("cmn-hant");
  assert.deepEqual(chinese.time.preparedSpelling?.tokens[0].map(p => [p.chars, p.spelling]), [["下", "xià"], ["午", "wǔ"]]);
});

test("languages with phonetic guides cover all three readings in both modes", async () => {
  for (const lang of calendarWordLanguages) {
    if (!calendarCapabilities(lang).guides) continue;
    for (const settings of [calendarDefaults, inWords]) {
      for (let i = 0; i < 24; i++) {
        const date = new Date(2026, i % 12, i + 1, i, i * 5 % 60);
        const result = await readings(lang, date, settings);
        for (const guide of Object.values(result)) {
          assert.ok(guide.trim(), lang + " " + date);
          assert.doesNotMatch(guide, /undefined|NaN|\[object/, lang);
        }
      }
    }
  }
});

test("weekday visibility is independent of the date and time in both formats", () => {
  for (const lang of calendarWordLanguages) {
    for (const settings of [calendarDefaults, inWords]) {
      const visible = createCalendarFormatter(lang, settings)(local);
      const hidden = createCalendarFormatter(lang, { ...settings, weekday: false })(local);
      assert.equal(hidden.weekday, "", lang);
      assert.equal(hidden.shortWeekday, "", lang);
      assert.equal(visible.date, hidden.date, lang);
      assert.equal(visible.time, hidden.time, lang);
      assert.ok(!visible.date.includes(visible.weekday), lang);
      const parts = new Intl.DateTimeFormat(lang, { dateStyle: "full" }).formatToParts(local);
      if (!["hak", "nan", "wuu"].includes(lang)) {
        assert.equal(visible.weekdayFirst, parts[0].type === "weekday", lang);
      }
    }
  }
});

test("Japanese readings use spoken day periods and kanji, retaining the compact header", () => {
  const ja = createCalendarFormatter("ja", inWords);
  const morning = ja(new Date(2026, 11, 22, 10, 9, 45));
  assert.equal(morning.time, "午前十時九分");
  assert.equal(morning.spokenTime, morning.time);
  assert.equal(morning.date, "二千二十六年十二月二十二日");
  assert.equal(morning.weekday, "火曜日");
  assert.equal(morning.shortTime, "10:09");
  assert.equal(morning.shortDate, "12月22日");
  assert.equal(ja(new Date(2026, 0, 1)).time, "午前零時");
  assert.equal(ja(new Date(2026, 0, 1, 12)).time, "正午");
  assert.equal(ja(new Date(2026, 0, 1, 14, 30)).time, "午後二時半");
  const abbreviated = createCalendarFormatter("ja", { ...inWords, hourCycle: "h23", year: false, weekday: false });
  assert.equal(abbreviated(local).time, "十四時五分");
  assert.equal(abbreviated(local).date, "九月二十日");
});

test("readings follow each language's calendar, counters and word order", () => {
  const read = (lang: string) => createCalendarFormatter(lang, inWords)(local);
  assert.equal(read("yue").date, "二零二六年九月二十號");
  assert.equal(read("yue").weekday, "星期日");
  assert.equal(read("yue").time, "下晝兩點零五分");
  assert.equal(read("cmn-hans").time, "下午两点零五分");
  assert.equal(read("cmn-hant").time, "下午兩點零五分");
  assert.equal(read("ko").time, "오후 두 시 오 분");
  assert.equal(read("en").date, "September twentieth, twenty twenty-six");
  assert.equal(read("en").weekday, "Sunday");
  assert.equal(read("es").time, "las dos y cinco de la tarde");
  assert.equal(read("de").time, "vierzehn Uhr fünf");
  assert.match(read("th").date, /สองพันห้าร้อยหกสิบเก้า/);
});

test("all focus languages spell out dates and every minute, with no seconds or stray numeric fields", () => {
  for (const lang of calendarWordLanguages) {
    for (const hourCycle of ["auto", "h12", "h23"] as const) {
      const format = createCalendarFormatter(lang, { ...inWords, hourCycle });
      for (let i = 0; i < 120; i++) {
        const date = new Date(2026, i % 12, i % 31 + 1, i % 24, i % 60, 51);
        const { time, date: text, spokenTime, timeParts } = format(date);
        assert.ok(time && text, lang);
        assert.doesNotMatch(time + text, /\p{Nd}|undefined|NaN|\[object/u, lang);
        assert.equal(time, spokenTime, lang);
        assert.ok(!timeParts.some(p => p.type === "second"), lang);
      }
    }
  }
});

test("reduced browser locale data matches full ICU for all months and display options", () => {
  for (const lang of Object.keys(calendarFallbacks)) {
    for (const hourCycle of ["auto", "h12", "h23"] as const) {
      for (const year of [false, true]) for (const weekday of [false, true]) {
        const settings = { ...calendarDefaults, hourCycle, year, weekday };
        const native = createCalendarFormatter(lang, settings);
        const fallback = createFallbackFormatter(lang, settings);
        for (let month = 0; month < 12; month++) {
          const date = new Date(2026, month, month + 1, 2 * month, 5, 9);
          const expected = native(date);
          const actual = fallback(date);
          for (const field of ["shortDate", "date", "shortWeekday", "weekday", "time"] as const) {
            assert.equal(spaces(actual[field]), spaces(expected[field]), lang + " " + field);
          }
        }
      }
    }
  }
});

test("the offline guide vocabulary covers every clock minute, weekday and month", () => {
  for (const [lang, vocabulary] of Object.entries(pronunciations)) {
    const words = new Set<string>();
    const collect = (text: string) => text.toLowerCase().split(lang === "en" ? /[ ,-]+/ : /[\s,]+/).forEach(word => words.add(word));
    for (const hourCycle of ["h12", "h23"] as const) {
      const format = createCalendarFormatter(lang, { ...inWords, hourCycle });
      for (let minute = 0; minute < 1440; minute++) collect(format(new Date(2026, 0, 1, 0, minute)).time);
      for (let day = 1; day <= 366; day++) {
        const { date, weekday } = format(new Date(2024, 0, day));
        collect(date);
        collect(weekday);
      }
      for (let year = 2000; year < 2100; year++) collect(format(new Date(year, 0, 1)).date);
    }
    assert.deepEqual([...words].filter(word => word && !Object.hasOwn(vocabulary, word)), [], lang);
  }
});

test("invalid or partial clock preferences retain safe defaults", () => {
  for (const raw of [null, "null", "{", "1", '{"seconds":"false","hourCycle":"bad"}']) {
    assert.deepEqual(parseCalendarSettings(raw), calendarDefaults);
  }
  assert.deepEqual(parseCalendarSettings('{"year":false,"seconds":true,"inWords":true,"hourCycle":"h23"}'),
    { ...calendarDefaults, year: false, inWords: true, hourCycle: "h23" });
  assert.deepEqual(parseCalendarSettings('{"seconds":true}'), calendarDefaults);
  assert.deepEqual(parseCalendarSettings('{"guides":false}'), { ...calendarDefaults, guides: false });
});
