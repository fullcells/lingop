import { clock, dateWords } from "./numbers.js";
import type { Fields, Readings } from "./index.js";

export function cantonesePeriod(hour: number) {
  if (hour < 5) return "凌晨";
  if (hour < 12) return "朝早";
  if (hour === 12) return "中午";
  return hour < 18 ? "下晝" : "夜晚";
}

const digits = "零一二三四五六七八九";

// Japanese and Korean read the year as a count. Chinese varieties read each digit.
export function count(value: number, numbers = digits, units = "十百千") {
  if (!value) return numbers.charAt(0);
  let text = "";
  for (let place = 3; place >= 0; place--) {
    const digit = Math.floor(value / 10 ** place) % 10;
    if (digit && (digit !== 1 || !place)) text += numbers[digit];
    if (digit && place) text += units[place - 1];
  }
  return text;
}

function chineseUnits(lang: string, period: string, hour: number, minute: number) {
  const simplified = lang === "cmn-hans" || lang === "wuu";
  const h = hour === 2 ? (simplified ? "两" : "兩") : count(hour);
  const m = !minute ? "" : minute === 30 ? "半" : (minute < 10 ? "零" : "") + count(minute) + "分";
  return { dayPeriod: period, hour: h + (simplified ? "点" : "點"), minute: m };
}

export function chineseTime(lang: string, period: string, hour: number, minute: number) {
  return Object.values(chineseUnits(lang, period, hour, minute)).join("");
}

const chinese =
  (lang: string, periods: [string, string, string, string, string] | null, suffix: string) =>
  ({ year, month, day, localHour, twelve, hour, minute }: Fields) => {
    const y = year
      ? String(year)
          .split("")
          .map((d) => digits[Number(d)])
          .join("") + "年"
      : "";
    const period =
      !periods
        ? cantonesePeriod(localHour)
        : periods[localHour < 5 ? 0 : localHour < 12 ? 1 : localHour === 12 ? 2 : localHour < 18 ? 3 : 4];
    const units = chineseUnits(lang, twelve ? period : "", hour, minute);
    return {
      ...dateWords({ year: y, month: count(month) + "月", day: count(day) + suffix }, ""),
      ...clock(units, ""),
    };
  };

const mandarin: [string, string, string, string, string] = ["凌晨", "上午", "中午", "下午", "晚上"];
const korean = (n: number) => count(n, "영일이삼사오육칠팔구", "십백천");
const koreanHours = "영 한 두 세 네 다섯 여섯 일곱 여덟 아홉 열 열한 열두".split(" ");

export const eastAsian: Readings = {
  "cmn-hans": chinese("cmn-hans", mandarin, "日"),
  "cmn-hant": chinese("cmn-hant", mandarin, "日"),
  yue: chinese("yue", null, "號"),
  hak: chinese("hak", ["半夜", "朝晨", "當晝", "下晝", "暗晡頭"], "號"),
  nan: chinese("nan", ["半暝", "頂晡", "中晝", "下晡", "暗時"], "日"),
  wuu: chinese("wuu", ["半夜", "上半日", "中浪向", "下半日", "夜里"], "号"),
  ja({ year, month, day, hour, localHour, twelve, minute }) {
    const period = !twelve ? "" : localHour < 12 ? "午前" : "午後";
    const minutes = minute === 30 ? "半" : minute ? count(minute) + "分" : "";
    return {
      ...dateWords({ year: year && count(year) + "年", month: count(month) + "月", day: count(day) + "日" }, ""),
      ...clock(twelve && localHour === 12 && !minute
        ? { hour: "正午" }
        : { dayPeriod: period, hour: count(twelve ? hour % 12 : hour) + "時", minute: minutes }, ""),
    };
  },
  ko({ year, month, day, hour, localHour, twelve, minute }) {
    const period = !twelve ? "" : localHour < 12 ? "오전" : "오후";
    const monthText = month === 6 ? "유월" : month === 10 ? "시월" : korean(month) + "월";
    const hours = (koreanHours[hour] ?? korean(hour)) + " 시";
    return {
      ...dateWords({ year: year && korean(year) + "년", month: monthText, day: korean(day) + "일" }),
      ...clock({ dayPeriod: period, hour: hours, minute: minute === 30 ? "반" : minute && korean(minute) + " 분" }),
    };
  },
};
