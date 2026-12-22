import { useId } from "react";
import { doesLangMainScriptHaveReadingGuide, SpellingSystemsByLang } from "../../../core/language/index.js";
import { useCalendarLabels } from "./labels.js";
import { TripleVisibilityToggleRow, type SettingsPage } from "../settings-voices-n-annotations.js";
import { useUserLingoPrefsData } from "../user-lingo-prefs.js";
import type { CalendarPreferences } from "./useCalendarPreferences.js";

export function useCalendarSettingsPage(guiLang: string, lang: string, preferences: CalendarPreferences): SettingsPage {
  const { OAT } = useCalendarLabels(guiLang);
  const { prefShowSpelling, setPrefShowSpelling } = useUserLingoPrefsData();
  const hasGuideControls = SpellingSystemsByLang[lang]?.length || doesLangMainScriptHaveReadingGuide(lang);
  return {
    title: OAT("Clock settings"), section: OAT("Date & Time"), icon: "📅",
    render: () => <CalendarOptions guiLang={guiLang} {...preferences} />,
    overview: preferences.capabilities.guides && !hasGuideControls && (
      <TripleVisibilityToggleRow label={OAT("Phonetic guides")} value={prefShowSpelling}
        onChange={setPrefShowSpelling} guiLang={guiLang} focusLang={lang} />
    ),
  };
}

export function CalendarOptions({ guiLang, settings, changeSettings: onChange, capabilities }: CalendarPreferences & { guiLang: string }) {
  const { OAT } = useCalendarLabels(guiLang);
  const group = useId();
  const formats = [
    ["auto", OAT("Automatic")], ["h12", OAT("12-hour")], ["h23", OAT("24-hour")],
  ] as const;
  const toggles = [
    ["inWords", OAT("Date and time in words")], ["guides", OAT("Phonetic guides")],
    ["analog", OAT("Analog clock")],
    ["weekday", OAT("Day of the week")], ["year", OAT("Year")],
  ] as const;
  const visible = toggles.filter(([key]) => key === "inWords" || key === "guides" ? capabilities[key] : true);

  return (
    <div className="lingop-calendar-controls">
      <fieldset>
        <legend>{OAT("Time format")}</legend>
        <div className="lingop-calendar-options">
          {formats.map(([hourCycle, text]) => (
            <label key={hourCycle}>
              <input type="radio" className="lingop-calendar-sr-only" name={group}
                checked={settings.hourCycle === hourCycle}
                onChange={() => onChange({ ...settings, hourCycle })} />
              {text}
            </label>
          ))}
        </div>
      </fieldset>
      {visible.map(([key, text]) => (
        <label key={key} className="lingop-calendar-toggle">
          {text}
          <input type="checkbox" role="switch" checked={settings[key]}
            onChange={e => onChange({ ...settings, [key]: e.target.checked })} />
        </label>
      ))}
    </div>
  );
}
