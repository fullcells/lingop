import { useEffect, useMemo, useRef, useState } from "react";
import { useUserLingoPrefsData } from "../user-lingo-prefs.js";
import type { CalendarDisplay, CalendarSettings } from "../../../calendar/format.js";
import { getCalendarGuides, type CalendarGuides } from "../../../calendar/guides.js";

export function useCalendarGuides(lang: string, now: Date, display: CalendarDisplay, settings: CalendarSettings) {
  const { userPreferredSpellingSystems, englishPreferences } = useUserLingoPrefsData();
  const preferred = userPreferredSpellingSystems[lang];
  const { inWords, hourCycle, year, weekday, guides: enabled } = settings;
  const format = useMemo(() => ({
    inWords, hourCycle, year, weekday,
  }), [inWords, hourCycle, year, weekday]);

  const [result, setResult] = useState<{ display: CalendarDisplay; key: string; guides: CalendarGuides }>();
  // A minute tick invalidates the time alone. Include the full local day
  // even when the displayed date omits the year.
  const key = JSON.stringify([lang, now.toDateString(), display.date, display.weekday,
    inWords, preferred, lang === "en" && englishPreferences]);
  const cached = useRef<typeof result>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const reuse = cached.current?.key === key ? cached.current.guides : undefined;
    getCalendarGuides(lang, now, format, display, preferred, englishPreferences, reuse)
      .then(guides => {
        if (cancelled) return;
        cached.current = { display, key, guides };
        setResult(cached.current);
      })
      .catch(() => {
        // Leave the unannotated clock usable if a language module is unavailable.
      });
    return () => { cancelled = true; };
  }, [enabled, key, now, lang, display, format, preferred, englishPreferences]);

  if (!enabled || result?.key !== key) return;
  if (result.display === display) return result.guides;
  return { date: result.guides.date, weekday: result.guides.weekday, time: undefined };
}
