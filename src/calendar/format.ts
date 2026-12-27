import { calendarFallbacks, createFallbackFormatter } from "./fallbacks.js";
import { calendarWords, supportsCalendarWords } from "./words/index.js";
import { cantonesePeriod, chineseTime } from "./words/eastAsian.js";

export type CalendarSettings = {
  hourCycle: "auto" | "h12" | "h23";
  inWords: boolean;
  guides: boolean;
  weekday: boolean;
  year: boolean;
  analog: boolean;
};

export type CalendarFormat = Pick<CalendarSettings, "hourCycle" | "inWords" | "year" | "weekday">;

export const calendarDefaults: CalendarSettings = {
  hourCycle: "auto", inWords: false, guides: true, weekday: true, year: true, analog: true,
};

export function parseCalendarSettings(value: string | null): CalendarSettings {
  const settings = { ...calendarDefaults };
  if (!value) return settings;
  try {
    const stored = JSON.parse(value);
    if (stored?.hourCycle === "h12" || stored?.hourCycle === "h23") {
      settings.hourCycle = stored.hourCycle;
    }
    for (const key of ["inWords", "guides", "weekday", "year", "analog"] as const) {
      if (typeof stored?.[key] === "boolean") settings[key] = stored[key];
    }
  } catch {
    // Discard malformed saved preferences.
  }
  return settings;
}

// Some browsers lack a dedicated locale for these languages. Keep script,
// date order and local clock conventions without changing the speech language.
const locales: Record<string, string[]> = {
  "cmn-hans": ["zh-Hans-CN"],
  "cmn-hant": ["zh-Hant-TW"],
  yue: ["yue-HK", "zh-HK"],
  hak: ["hak", "zh-TW"],
  nan: ["nan", "zh-TW"],
  wuu: ["wuu", "zh-CN"],
};

// Keep the local reading order even when the weekday is on its own line.
const dateFirst = new Set(["ja", "ko", "cmn-hans", "cmn-hant", "yue", "hak", "nan", "wuu", "kk", "eu", "si"]);

function weekdayNames(lang: string, locale: string | string[]) {
  const full = new Intl.DateTimeFormat(locale, { weekday: "long" });
  const short = new Intl.DateTimeFormat(locale, { weekday: "short" });
  // A single character like 日 is ambiguous next to a date in the header.
  const keepFull = ["ja", "ko", "nan", "wuu", "yue"].includes(lang);
  return (now: Date) => {
    let weekday = full.format(now);
    if (lang === "nan") weekday = weekday.replace("星期", "拜");
    if (lang === "wuu") weekday = weekday.replace("星期", "礼拜");
    if (lang === "ta") {
      weekday = ["ஞாயிற்றுக்கிழமை", "திங்கட்கிழமை", "செவ்வாய்க்கிழமை", "புதன்கிழமை",
        "வியாழக்கிழமை", "வெள்ளிக்கிழமை", "சனிக்கிழமை"][now.getDay()]!;
    }
    return { weekday, shortWeekday: keepFull ? weekday : short.format(now) };
  };
}

function spokenTime(lang: string, now: Date, parts: Intl.DateTimeFormatPart[]) {
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value;
  const period = part("dayPeriod") ?? "";
  const hour = Number(part("hour"));
  const minutes = now.getMinutes();

  // Explicit units keep voices from reading a digital time as a decimal or score.
  if (lang === "yue") return chineseTime(lang, period, hour, minutes);
  if (lang === "ja" || lang === "ko" || lang.startsWith("cmn-")) {
    const korean = lang === "ko";
    const unit = lang === "ja" ? "時" : korean ? "시" : lang === "cmn-hans" ? "点" : "點";
    const values = [period, hour + unit];
    if (minutes) values.push(minutes + (korean ? "분" : "分"));
    return values.filter(Boolean).join(korean ? " " : "");
  }
  return parts.map(p => p.value).join("");
}

export function calendarLocale(lang: string): string | string[] {
  if (Object.hasOwn(locales, lang)) return locales[lang]!;

  try {
    return Intl.getCanonicalLocales(lang);
  } catch {
    return "en";
  }
}

function createNumericFormatter(lang: string, settings: CalendarFormat) {
  const locale = calendarLocale(lang);
  const shortDate = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
  const longDate = new Intl.DateTimeFormat(locale, {
    year: settings.year ? "numeric" : undefined,
    month: "long", day: "numeric",
  });
  if (Object.hasOwn(calendarFallbacks, lang) && (
    longDate.resolvedOptions().locale.split("-")[0] !== lang ||
    longDate.formatToParts(0).some(part => part.type === "month" && /^M\d\d$/.test(part.value))
  )) {
    return createFallbackFormatter(lang, settings);
  }
  const weekdays = settings.weekday ? weekdayNames(lang, locale) : null;
  const time = new Intl.DateTimeFormat(locale, {
    hourCycle: settings.hourCycle === "auto" ? undefined : settings.hourCycle,
    hour: "numeric", minute: "2-digit",
  });

  return (now: Date) => {
    const timeParts = time.formatToParts(now).map(part =>
      lang === "yue" && part.type === "dayPeriod"
        ? { ...part, value: cantonesePeriod(now.getHours()) }
        : part,
    );
    const dateParts = longDate.formatToParts(now).map(part =>
      lang === "yue" && part.type === "literal" && part.value === "日"
        ? { ...part, value: "號" } : part,
    );
    const compactDate = shortDate.format(now);
    return {
      shortDate: lang === "yue" ? compactDate.replace(/(\d)日/, "$1號") : compactDate,
      date: dateParts.map(part => part.value).join(""),
      dateParts,
      ...(weekdays ? weekdays(now) : { weekday: "", shortWeekday: "" }),
      time: timeParts.map(p => p.value).join(""),
      timeParts,
      spokenTime: spokenTime(lang, now, timeParts),
      monthName: dateParts.find(p => p.type === "month")?.value ?? "",
    };
  };
}

export function calendarCapabilities(lang: string) {
  const supported = supportsCalendarWords(lang);
  // Vietnamese spelling already marks tones, including in calendar words.
  return { inWords: supported, guides: supported && lang !== "vi" };
}

export type CalendarDisplay = ReturnType<ReturnType<typeof createCalendarFormatter>>;

export function createCalendarFormatter(lang: string, settings: CalendarFormat) {
  const numeric = createNumericFormatter(lang, settings);
  return (now: Date) => {
    const display = numeric(now);
    // Keep the header compact. Both sets of buttons speak the presentation text.
    const words = settings.inWords ? calendarWords(lang, now, settings, display.monthName) : undefined;
    return {
      ...display,
      weekdayFirst: !dateFirst.has(lang),
      shortTime: display.time,
      words,
      ...(words && { date: words.date, time: words.time, spokenTime: words.time }),
    };
  };
}
