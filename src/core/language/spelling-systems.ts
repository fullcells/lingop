export enum SpellingSystem {
  JA_HIRAGANA = "JA_HIRAGANA",
  JA_ROMAJI = "JA_ROMAJI",
  JA_KATAKANA = "JA_KATAKANA",
  YUE_JYUTPING = "YUE_JYUTPING",
  YUE_JYUTPING_DIACRITICS_TZW = "YUE_JYUTPING_DIACRITICS_TZW",
  YUE_SLWONG_ROMAN_DIACRITICS = "YUE_SLWONG_ROMAN_DIACRITICS",
  YUE_IPA = "YUE_IPA",
  YUE_IPA_SLWONG_DIACRITCS = "YUE_IPA_SLWONG_DIACRITICS",
  YUE_IPA_TONE_NUMBERS = "YUE_IPA_TONE_NUMBER",
  YUE_YALE = "YUE_YALE",
  IPA = "IPA",
  TH_ROMANIZATION = "TH_ROMANIZATION",
  KO_ROMANIZATION = "KO_ROMANIZATION",
  ES_SYLLABLES = "ES_SYLLABLES",
  CMN_PINYIN = "CMN_PINYIN",
  CMN_BOPOMOFO = "CMN_BOPOMOFO",
  EN_ARPABET_CMU = "EN_ARPABET_CMU",
  EN_IPA = "EN_IPA",
  EN_CL_PHONEMES = "EN_CL_PHONEMES",
  EN_WIKI = "EN_WIKI",
  EN_CL_DIACRITICS = "EN_CL_DIACRITICS",
  EN_CL_DIACRITICS_BRE = "EN_CL_DIACRITICS_BRE",
  EN_CL_DIACRITICS_RP = "EN_CL_DIACRITICS_RP",
  EN_CL_DIACRITICS_SCOTLAND = "EN_CL_DIACRITICS_SCOTLAND",
  EN_CL_DIACRITICS_CARIBBEAN = "EN_CL_DIACRITICS_CARIBBEAN",
  EN_CL_DIACRITICS_LANCASTER = "EN_CL_DIACRITICS_LANCASTER",
  EN_CL_DIACRITICS_WEST_MIDLANDS = "EN_CL_DIACRITICS_WEST_MIDLANDS",
}

/**
 * The CSS font-family a spelling system needs, or undefined when the surrounding font will do. AnnotatedTextView uses it;
 * so should anything else that prints Lingop's readings. annotated-text.css bundles the fonts named first.
 */
export function spellingFontFamily(spellingSystem: SpellingSystem | null | undefined): string | undefined {
  if (!spellingSystem) return undefined;
  // LS Jyutping sets the tone numbers as tone marks.
  if (spellingSystem.startsWith("YUE_JYUTPING")) return "LS Jyutping";
  // Yale marks m (唔 m̀h). Unicode has no single m̀, and fonts that cannot place a mark on m, such as DM Sans, set it over
  // the h. Noto Sans places every mark Yale uses.
  if (spellingSystem === SpellingSystem.YUE_YALE) return '"Lingop Noto Sans Hints", "Noto Sans", Arial, sans-serif';
  // Dedicated IPA fonts can be finicky (e.g. Noto Sans italic); default fonts such as Arial render them reliably.
  if (spellingSystem.includes("IPA")) return "Arial";
  if (spellingSystem.startsWith("EN_CL_DIACRITICS")) return "Noto Sans, sans-serif";
  return undefined;
}

export const SpellingSystemsByLang: Record<string, SpellingSystem[]> = {
  // The first spelling system for each language is its default.
  ja: [
    SpellingSystem.JA_ROMAJI,
    SpellingSystem.JA_HIRAGANA,
    SpellingSystem.JA_KATAKANA,
  ],
  yue: [
    SpellingSystem.YUE_JYUTPING,
    SpellingSystem.YUE_JYUTPING_DIACRITICS_TZW,
    SpellingSystem.YUE_YALE,
    SpellingSystem.YUE_SLWONG_ROMAN_DIACRITICS,
    SpellingSystem.YUE_IPA,
    SpellingSystem.YUE_IPA_SLWONG_DIACRITCS,
    SpellingSystem.YUE_IPA_TONE_NUMBERS,
  ],
  "cmn-hant": [
    SpellingSystem.CMN_PINYIN,
    SpellingSystem.CMN_BOPOMOFO,
  ],
  en: [
    SpellingSystem.EN_CL_PHONEMES,
    SpellingSystem.EN_WIKI,
    SpellingSystem.EN_CL_DIACRITICS,
    SpellingSystem.EN_IPA,
    SpellingSystem.EN_ARPABET_CMU,
  ],
  // More languages can be added as their selectable spelling systems mature.
};
