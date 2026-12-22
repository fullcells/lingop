"use client";

import { lazy, Suspense, useRef, useState } from "react";
import { FloatingPortal } from "@floating-ui/react";
import { IconCalendarWeek } from "@tabler/icons-react";
import { useSpeechPlayback, type SpeechPlaybackOptions } from "../annotated-text-speech.js";
import { CalendarReading, dateOrder, SpeechNotice } from "./CalendarReading.js";
import { useCalendarSettingsPage } from "./CalendarOptions.js";
import { useCalendarLabels } from "./labels.js";
import { useCalendar } from "./useCalendar.js";
import { useCalendarPreferences, type CalendarPreferences } from "./useCalendarPreferences.js";

const CalendarDialog = lazy(() => import("./CalendarDialog.js"));

export type FocusCalendarProps = {
  guiLang: string;
  /** Defaults to the interface language when no focus language is selected. */
  focusLang?: string | null | undefined;
  /** Defaults to "lingop.calendar". Use a stable key for each independent clock. */
  storageKey?: string;
  speech?: SpeechPlaybackOptions;
};

/** Mount the returned calendar under SettingsProvider and register settingsPage in customPages. */
export function useFocusCalendar({ guiLang, focusLang, storageKey, speech }: FocusCalendarProps) {
  const lang = focusLang || guiLang;
  const preferences = useCalendarPreferences(lang, storageKey);
  const settingsPage = useCalendarSettingsPage(guiLang, lang, preferences);
  return {
    calendar: <CalendarControl key={lang} lang={lang} guiLang={guiLang} preferences={preferences} speech={speech} />,
    settingsPage,
  };
}

/** Use the quick clock settings alone, without registering a shared settings page. */
export function FocusCalendar(props: FocusCalendarProps) {
  return useFocusCalendar(props).calendar;
}

// Keep minute updates and playback state local to the clock, even when the
// preferences are shared with a settings page higher in the component tree.
function CalendarControl({ lang, guiLang, preferences, speech }: {
  lang: string;
  guiLang: string;
  preferences: CalendarPreferences;
  speech: SpeechPlaybackOptions | undefined;
}) {
  const { OAT } = useCalendarLabels(guiLang);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const playback = useSpeechPlayback(lang, speech);
  const calendar = useCalendar(lang, preferences.settings);
  if (!calendar) return <div className="lingop-calendar-nav" aria-hidden="true" />;

  const { now, display } = calendar;
  const tag = lang === "cmn-hant" ? "zh-Hant" : lang === "cmn-hans" ? "zh-Hans" : lang;
  const clock = { display, tag, playback, guiLang };
  const label = OAT("Calendar");
  function setDialogOpen(next: boolean) {
    playback.stop();
    setOpen(next);
  }

  return (
    <>
      <div className="lingop-calendar-nav" role="group" aria-label={label}>
        <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} title={label} aria-label={label}
          onClick={() => setDialogOpen(true)}>
          <IconCalendarWeek aria-hidden size="1em" stroke={1.8} />
        </button>
        <div className="lingop-calendar-nav-date">
          {dateOrder(display).map(part => <CalendarReading key={part} clock={clock} part={part} compact />)}
        </div>
        <CalendarReading clock={clock} part="time" compact />
        {!open && playback.unavailable && <SpeechNotice guiLang={guiLang} />}
      </div>
      {open && (
        // Keep the portal mounted when an annotated reading suspends to load a language font.
        <FloatingPortal>
          <Suspense fallback={null}>
            <CalendarDialog trigger={trigger} onOpenChange={setDialogOpen} lang={lang}
              now={now} clock={clock} preferences={preferences} />
          </Suspense>
        </FloatingPortal>
      )}
    </>
  );
}
