import { dateFields } from "../dateFields.js";
import { count } from "./eastAsian.js";
import { clockParts, type ClockWords, type DateWords } from "./numbers.js";
import type { AnnotatedToken, PhoneticPart } from "../../core/annotation/types.js";
import type { CalendarDisplay } from "../format.js";

// Irregular dates like 一日 have one reading for the entire word.
const days: Record<number, string> = {
  1: "ついたち", 2: "ふつか", 3: "みっか", 4: "よっか", 5: "いつか",
  6: "むいか", 7: "なのか", 8: "ようか", 9: "ここのか", 10: "とおか",
  14: "じゅうよっか", 20: "はつか", 24: "にじゅうよっか",
};
const weekdays = ["にち", "げつ", "か", "すい", "もく", "きん", "ど"];
const sounds: Record<string, string> = {
  零: "れい", 一: "いち", 二: "に", 三: "さん", 四: "よん", 五: "ご", 六: "ろく", 七: "なな",
  八: "はち", 九: "きゅう", 十: "じゅう", 百: "ひゃく", 千: "せん",
  年: "ねん", 月: "がつ", 日: "にち", 時: "じ", 分: "ふん", 半: "はん",
  正: "しょう", 午: "ご", 前: "ぜん", 後: "ご",
};
const before: Record<string, Record<string, string>> = {
  千: { 八: "はっ" },
  百: { 六: "ろっ", 八: "はっ" },
  年: { 四: "よ" },
  月: { 四: "し", 七: "しち", 九: "く" },
  日: { 七: "しち", 九: "く" },
  時: { 四: "よ", 七: "しち", 九: "く" },
  分: { 一: "いっ", 六: "ろっ", 八: "はっ", 十: "じゅっ" },
};

function kana(char: string, previous = "", next = "") {
  if (char === "千" && previous === "三") return "ぜん";
  if (char === "百" && previous === "三") return "びゃく";
  if (char === "百" && /[六八]/.test(previous)) return "ぴゃく";
  if (char === "分" && /[一三四六八十]/.test(previous)) return "ぷん";
  return before[next]?.[char] ?? sounds[char] ?? char;
}

function word(text: string, parts: PhoneticPart[]): AnnotatedToken {
  return { text, isWord: 1, phoneticToken: parts };
}

function annotate(text: string, spoken: string, day: number): AnnotatedToken {
  const irregular = days[day];
  if (spoken.endsWith("日") && irregular) return word(text, [[text, irregular]]);
  const readings = Array.from(spoken, (c, i) => kana(c, spoken[i - 1], spoken[i + 1]));
  if (text === spoken) return word(text, readings.map((reading, i) => [text.charAt(i), reading]));
  // A number such as 2026 is pronounced as a count, not digit by digit.
  if (/^\d+[年月日]$/.test(text)) {
    return word(text, [[text.slice(0, -1), readings.slice(0, -1).join("")], [text.slice(-1), readings.at(-1)!]]);
  }
  return word(text, [[text, readings.join("")]]);
}

export function japaneseDate(now: Date, display: CalendarDisplay, units: DateWords) {
  if (display.words) return Object.values(units).filter((text): text is string => !!text).map(text => annotate(text, text, now.getDate()));
  return dateFields(display.dateParts, units).map(({ text, spoken }): AnnotatedToken =>
    spoken ? annotate(text, spoken, now.getDate()) : { text, isWord: 0 });
}

export function japaneseWeekday(now: Date, weekday: string) {
  return weekday ? [word(weekday, [
    [weekday.charAt(0), weekdays[now.getDay()]!], ["曜", "よう"], ["日", "び"],
  ])] : [];
}

export function japaneseTime(now: Date, display: CalendarDisplay, units: ClockWords) {
  return display.words
    ? clockParts(units).map(text => annotate(text, text, 0))
    : display.timeParts.map(({ type, value }): AnnotatedToken => {
      if (type === "dayPeriod") return annotate(value, value, 0);
      if (type === "hour") return annotate(value, count(Number(value)) + "時", 0);
      if (type === "minute" && now.getMinutes()) return annotate(value, count(now.getMinutes()) + "分", 0);
      return { text: value, isWord: 0 };
    });
}
