import { Fragment, type ReactNode, type Ref } from "react";
import { useCalendarLabels } from "./labels.js";
import { SpeakableText, type ReadingGuide } from "../speakable-text.js";
import type { SpeechPlayback } from "../annotated-text-speech.js";
import type { CalendarDisplay } from "../../../calendar/format.js";

type Part = "date" | "time" | "weekday";
export type ClockReadings = {
  display: CalendarDisplay;
  tag: string;
  guiLang: string;
  playback: SpeechPlayback;
};

export function dateOrder(display: CalendarDisplay): Part[] {
  return display.weekdayFirst ? ["weekday", "date"] : ["date", "weekday"];
}

export function CalendarReading({ part, clock, compact = false, guide, buttonRef, before }: {
  part: Part;
  clock: ClockReadings;
  compact?: boolean;
  guide?: ReadingGuide | undefined;
  buttonRef?: Ref<HTMLButtonElement>;
  before?: ReactNode;
}) {
  const { OAT } = useCalendarLabels(clock.guiLang);
  const { display, tag, playback } = clock;
  if (!display[part]) return null;
  const time = part === "time";
  // Keep digits visible in pronunciation-only mode. Written readings follow Lingop's preference.
  const numeric = !display.words && part !== "weekday";
  const label = time ? OAT("Listen to the time") : part === "date"
    ? OAT("Listen to the date") : OAT("Listen to the day of the week");
  const short = time ? display.shortTime : part === "date" ? display.shortDate : display.shortWeekday;
  const period = display.timeParts[0]?.type === "dayPeriod" ? "start"
    : display.timeParts.at(-1)?.type === "dayPeriod" ? "end" : undefined;
  return (
    <SpeakableText ref={buttonRef} className={"lingop-calendar-" + part} textClassName="lingop-calendar-reading"
      lang={tag} label={label} playback={playback} readingId={part} text={compact ? short : display[part]}
      spokenText={time ? display.spokenTime : display[part]} guide={guide} before={before}
      {...(numeric && { showMainText: true })}
      {...(time && numeric && {
        singleLine: true,
        astyle: { mainTextCSS: { alignSelf: "center", lineHeight: 1 } },
        textAttributes: { "data-period": period },
      })}>
      {!compact && !guide && display.words ? wrapReading(display[part])
        : !compact && !guide && time ? display.timeParts.map(({ type, value }, i) =>
          type === "dayPeriod" ? <small key={i}>{value}</small> : value)
        : undefined}
    </SpeakableText>
  );
}

// Give unspaced dates and times natural line breaks without changing speech.
function wrapReading(text: string) {
  return text.split(/(?<=[零一二三四五六七八九十兩两][年月日號号時點点])(?=.)/).map((part, i) =>
    <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>);
}

export function SpeechNotice({ guiLang }: { guiLang: string }) {
  const { OAT } = useCalendarLabels(guiLang);
  return (
    <p role="status" className="lingop-calendar-notice">
      {OAT("Speech is unavailable for this language on this device.")}
    </p>
  );
}
