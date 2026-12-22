import { useId, useRef, useState, type RefObject } from "react";
import { FloatingFocusManager, FloatingOverlay, useFloating } from "@floating-ui/react";
import { IconChevronRight, IconSettings, IconX } from "@tabler/icons-react";
import { getCalendarTitleGuide } from "../../../calendar/guides.js";
import { calendarTranslations } from "../../../calendar/translations.js";
import { AnchoredPopover } from "../anchored-popover.js";
import { useOptionalSettingsDialog } from "../settings-provider.js";
import { BilingualLabel } from "../speakable-text.js";
import { CalendarOptions } from "./CalendarOptions.js";
import { CalendarReading, dateOrder, SpeechNotice, type ClockReadings } from "./CalendarReading.js";
import { ClockFace, Landscape } from "./ClockFace.js";
import { useCalendarLabels } from "./labels.js";
import { useCalendarGuides } from "./useCalendarGuides.js";
import type { CalendarPreferences } from "./useCalendarPreferences.js";

type CalendarDialogProps = {
  now: Date;
  clock: ClockReadings;
  lang: string;
  preferences: CalendarPreferences;
  onOpenChange: (open: boolean) => void;
  trigger: RefObject<HTMLButtonElement | null>;
};

export default function CalendarDialog({ onOpenChange, trigger, clock, lang, preferences, now }: CalendarDialogProps) {
  const { guiLang, playback, display } = clock;
  const { settings } = preferences;
  const { OAT, OAT2, getStaticFocusLangAText } = useCalendarLabels(guiLang);
  const guides = useCalendarGuides(lang, now, display, settings);
  const shared = useOptionalSettingsDialog();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const nested = optionsOpen || !!shared?.open;
  const timeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const { refs, context } = useFloating({ open: true, onOpenChange });
  const night = now.getHours() < 6 || now.getHours() >= 18;
  const title = OAT("Date & Time");
  const translated = lang === guiLang ? title : calendarTranslations[lang]?.["Date & Time"] ?? OAT2("Date & Time");
  const label = OAT("Clock settings");

  return (
    <FloatingOverlay lockScroll className="lingop-calendar-overlay"
      onPointerDown={event => {
        if (!nested && event.target === event.currentTarget) onOpenChange(false);
      }}>
      <FloatingFocusManager context={context} initialFocus={timeButton} returnFocus={trigger} disabled={!!shared?.open}>
        <div ref={refs.setFloating} className="lingop-calendar-scene" data-night={night}
          role="dialog" aria-modal="true" aria-labelledby={titleId}
          onKeyDown={event => {
            // Portaled settings handle their own Escape, even when the host
            // changes its open state in the same keyboard event.
            if (event.key !== "Escape" || nested || !event.currentTarget.contains(event.target as Node)) return;
            event.stopPropagation();
            onOpenChange(false);
          }}>
          <Landscape night={night} />
          <div className="lingop-calendar-toolbar">
            <h2 id={titleId} className="lingop-calendar-title">
              <BilingualLabel label={title} translation={translated}
                lang={clock.tag} {...(!preferences.capabilities.guides && { showSpelling: "NEVER" })}
                prepared={getStaticFocusLangAText("Date & Time")} fallback={getCalendarTitleGuide}
                playback={playback} readingId="title" tooltip={OAT("Audio")}
                translationClass="lingop-calendar-translation" textClassName="lingop-calendar-reading" />
            </h2>
            <button ref={setAnchor} type="button" className="lingop-calendar-icon" aria-label={label} title={label}
              onClick={() => setOptionsOpen(open => !open)}>
              <IconSettings aria-hidden size="1em" stroke={1.8} />
            </button>
            <AnchoredPopover anchor={anchor} open={optionsOpen} onOpenChange={setOptionsOpen}
              placement="bottom-end" ariaLabel={label} className="lingop-calendar-settings">
              <h3 className="lingop-calendar-settings-title">{label}</h3>
              <CalendarOptions guiLang={guiLang} {...preferences} />
              {shared && (
                <button type="button" className="lingop-calendar-voice-settings" aria-haspopup="dialog"
                  onClick={() => { setOptionsOpen(false); shared.show(null); }}>
                  {OAT("Voice & pronunciation")} <IconChevronRight aria-hidden size="1em" />
                </button>
              )}
            </AnchoredPopover>
            <button type="button" className="lingop-calendar-icon" aria-label={OAT("Close")}
              onClick={() => onOpenChange(false)}>
              <IconX aria-hidden size="1em" stroke={1.8} />
            </button>
          </div>
          <div className="lingop-calendar-presentation" data-words={settings.inWords} data-guides={settings.guides}>
            <CalendarReading part="time" clock={clock} buttonRef={timeButton} guide={guides?.time}
              before={settings.analog && <ClockFace now={now} lang={clock.tag} />} />
            {dateOrder(display).map(part => (
              <CalendarReading key={part} part={part} clock={clock} guide={guides?.[part]} />
            ))}
            {playback.unavailable && <SpeechNotice guiLang={guiLang} />}
          </div>
        </div>
      </FloatingFocusManager>
    </FloatingOverlay>
  );
}
