import type { ClockWords, DateWords } from "./numbers.js";
import type { CalendarFormat } from "../format.js";
import { eastAsian } from "./eastAsian.js";
import { european } from "./european.js";
import { southAsian } from "./southAsian.js";
import { otherReadings } from "./otherReadings.js";

export type Fields = {
  year: number;
  month: number;
  monthName: string;
  day: number;
  hour: number;
  minute: number;
  localHour: number;
  twelve: boolean;
  inWords: boolean;
};

export type Readings = Record<string, (fields: Fields) => { time: string; date: string; dateUnits: DateWords; units: ClockWords }>;
const readings: Readings = { ...eastAsian, ...european, ...southAsian, ...otherReadings };

// Spoken Japanese and several other languages use day periods even when their
// standard digital displays use a 24-hour clock. Explicit hour choices win.
const default24 = new Set(["de", "fr", "lb", "uz", "kk", "mk", "th", "vi"]);

export const calendarWordLanguages: readonly string[] = Object.freeze(Object.keys(readings));

export function supportsCalendarWords(lang: string) {
  return Object.hasOwn(readings, lang);
}

export function calendarWords(lang: string, now: Date, settings: CalendarFormat, monthName: string) {
  const read = supportsCalendarWords(lang) && readings[lang];
  if (!read) return undefined;
  const localHour = now.getHours();
  const twelve = settings.hourCycle === "h12" || (settings.hourCycle === "auto" && !default24.has(lang));
  return read({
    year: settings.year ? now.getFullYear() : 0,
    month: now.getMonth() + 1,
    monthName,
    day: now.getDate(),
    hour: twelve ? localHour % 12 || 12 : localHour,
    minute: now.getMinutes(),
    localHour,
    twelve,
    inWords: settings.inWords,
  });
}
