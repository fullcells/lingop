import { useEffect, useMemo, useRef, useState } from "react";
import { doesLangMainScriptHaveReadingGuide } from "../../../core/language/index.js";
import { useUserLingoPrefsData } from "../user-lingo-prefs.js";
import { calendarCapabilities, calendarDefaults, parseCalendarSettings, type CalendarSettings } from "../../../calendar/format.js";

export function useCalendarPreferences(lang: string, storageKey = "lingop.calendar") {
  const [saved, setSaved] = useState(calendarDefaults);
  const { prefShowSpelling, setPrefShowSpelling, showMainTextReadingGuide, setShowMainTextReadingGuide } = useUserLingoPrefsData();
  const localScript = doesLangMainScriptHaveReadingGuide(lang);
  const capabilities = calendarCapabilities(lang);
  const visible = capabilities.guides && (localScript ? showMainTextReadingGuide : prefShowSpelling !== "NEVER");
  const lastVisible = useRef<"ALWAYS" | "ON_HINT">("ALWAYS");
  const settings = useMemo(() => ({
    ...saved, inWords: saved.inWords && capabilities.inWords, guides: visible,
  }), [saved, capabilities.inWords, visible]);

  useEffect(() => {
    try {
      const stored = parseCalendarSettings(localStorage.getItem(storageKey));
      setSaved(stored);
      lastVisible.current = localStorage.getItem(storageKey + ".lastGuide") === "ON_HINT" ? "ON_HINT" : "ALWAYS";
      // Migrate the legacy clock-only opt-out once. Lingop owns visibility.
      if (!stored.guides) {
        if (!localStorage.getItem("UI_PREF_SHOW_SPELLING")) setPrefShowSpelling("NEVER");
        if (!localStorage.getItem("UI_PREF_SHOW_MAIN_TEXT_READING_GUIDE")) setShowMainTextReadingGuide(false);
        localStorage.setItem(storageKey, JSON.stringify({ ...stored, guides: undefined }));
      }
    } catch {
      // Storage may be disabled.
    }
  }, [storageKey, setPrefShowSpelling, setShowMainTextReadingGuide]);

  function changeSettings(next: CalendarSettings) {
    if (next.guides !== visible) {
      if (!capabilities.guides) return;
      if (localScript) {
        setShowMainTextReadingGuide(next.guides);
      } else {
        if (prefShowSpelling !== "NEVER") {
          lastVisible.current = prefShowSpelling;
          try { localStorage.setItem(storageKey + ".lastGuide", prefShowSpelling); } catch { /* In-memory only. */ }
        }
        setPrefShowSpelling(next.guides ? lastVisible.current : "NEVER");
      }
      return;
    }
    const format = { ...next, inWords: capabilities.inWords ? next.inWords : saved.inWords };
    setSaved(format);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...format, guides: undefined }));
    } catch {
      // Keep the in-memory settings in private browsing.
    }
  }

  return { settings, changeSettings, capabilities };
}

export type CalendarPreferences = ReturnType<typeof useCalendarPreferences>;
