import { useOAT } from "../../../oat/react/index.js";
import { calendarTranslations } from "../../../calendar/translations.js";

// Scope reviewed wording to calendar controls. Other interface languages
// and shared labels still use the host's OAT catalogs.
export function useCalendarLabels(guiLang: string) {
  const { OAT: translate, OAT2, getStaticFocusLangAText } = useOAT();
  return {
    OAT: (text: string) => calendarTranslations[guiLang]?.[text] ?? translate(text),
    OAT2,
    getStaticFocusLangAText,
  };
}
