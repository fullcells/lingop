import { useEffect, useMemo, useState } from "react";
import { createCalendarFormatter, type CalendarFormat } from "../../../calendar/format.js";

// Use local time after hydration. Sleeping tabs resume at the current minute.
function useLocalMinute() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const interval = 60000;
    let timer: number;
    function tick() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const date = new Date();
      setNow(date);
      timer = window.setTimeout(tick, interval - date.getTime() % interval);
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pageshow", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pageshow", tick);
    };
  }, []);

  return now;
}

export function useCalendar(lang: string, { year, weekday, inWords, hourCycle }: CalendarFormat) {
  const now = useLocalMinute();
  const format = useMemo(() => createCalendarFormatter(lang, {
    year, weekday, inWords, hourCycle,
  }), [lang, year, weekday, inWords, hourCycle]);
  const display = useMemo(() => now && format(now), [now, format]);
  return now && display ? { now, display } : null;
}
