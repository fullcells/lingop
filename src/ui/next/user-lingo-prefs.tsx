"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { SpellingSystem } from "../../core/language/spelling-systems.js";
import { defaultEnglishPreferences, legacyDiacriticAccents, parseEnglishPreferences, type EnglishSpellingPreferences } from "../../core/language/english/accents.js";
import { ilike } from "../../core/misc.js";
import { useOAT } from "../../oat/react/index.js";
import {
  isTripleDisplayState,
  type TripleDisplayState,
} from "../types.js";

export type SpellingSystemInfo = {
  label: string;
  shortLabel?: string;
  tagline?: string;
};

export type UserLingoPrefsDefaults = {
  showMainTextReadingGuide: boolean;
  fadeNonCoreWords: boolean;
  showNonCoreSpelling: TripleDisplayState;
  showNonCoreGlossEmoji: TripleDisplayState;
  showNonCoreGlossText: TripleDisplayState;
  prefShowSpelling: TripleDisplayState;
  prefShowMainText: boolean;
  prefShowGlossText: TripleDisplayState;
  prefShowGlossEmoji: TripleDisplayState;
};

export const DEFAULT_USER_LINGO_PREFS: UserLingoPrefsDefaults = {
  showMainTextReadingGuide: true,
  fadeNonCoreWords: false,
  showNonCoreSpelling: "ALWAYS",
  showNonCoreGlossEmoji: "NEVER",
  showNonCoreGlossText: "NEVER",
  prefShowSpelling: "ALWAYS",
  prefShowMainText: true,
  prefShowGlossText: "ON_HINT",
  prefShowGlossEmoji: "ON_HINT",
};

export type UserLingoPrefsContextType = {
  /** Scope the opt-in to the current course, including on bilingual screens. */
  readingGuideLang?: string | null;
  // Spelling System
  englishPreferences: EnglishSpellingPreferences;
  updateEnglishPreferences: (patch: Partial<EnglishSpellingPreferences>) => void;
  userPreferredSpellingSystems: Record<string, SpellingSystem>;
  setUserPreferredSpellingSystem: (input: {
    lang: string;
    spellingSystem: SpellingSystem;
  }) => void;
  /** @deprecated Use setUserPreferredSpellingSystem. */
  setUserPrefferedSpellingSystem: (input: {
    lang: string;
    spellingSystem: SpellingSystem;
  }) => void;
  spellingSystemsInfo: Record<string, SpellingSystemInfo>;
  showMainTextReadingGuide: boolean;
  setShowMainTextReadingGuide: (show: boolean) => void;

  // NonCore
  fadeNonCoreWords: boolean;
  setFadeNonCoreWords: (fade: boolean) => void;
  showNonCoreSpelling: TripleDisplayState;
  setShowNonCoreSpelling: (value: TripleDisplayState) => void;
  showNonCoreGlossEmoji: TripleDisplayState;
  setShowNonCoreGlossEmoji: (value: TripleDisplayState) => void;
  showNonCoreGlossText: TripleDisplayState;
  setShowNonCoreGlossText: (value: TripleDisplayState) => void;

  // General Language/Annotation Display Prefs
  prefShowSpelling: TripleDisplayState;
  setPrefShowSpelling: (value: TripleDisplayState) => void;
  prefShowMainText: boolean;
  setPrefShowMainText: (value: boolean) => void;
  prefShowGlossText: TripleDisplayState;
  setPrefShowGlossText: (value: TripleDisplayState) => void;
  prefShowGlossEmoji: TripleDisplayState;
  setPrefShowGlossEmoji: (value: TripleDisplayState) => void;
};

export type UserLingoPrefsDataProviderProps = {
  children: ReactNode;
  /**
   * The consumer owns site-specific defaults. Stored user preferences take
   * precedence over these values.
   */
  defaultPrefs?: Partial<UserLingoPrefsDefaults>;
  /**
   * Selects language-specific reading defaults and English spelling behaviour.
   */
  focusLang?: string | null;
};

const UserLingoPrefsContext = createContext<
  UserLingoPrefsContextType | undefined
>(undefined);

export type UserTopicCoverage = {
  topic: string;
  covered: number;
  size: number;
};

// LOCALSTORE VARS
// - SPELLING SYSTEM
const LOCALSTORE_ENGLISH_PREFS = "UI_PREF_ENGLISH_SPELLING";
const LOCALSTORE_PREF_SPELLING_SYSTEMS = "UI_PREF_SPELLING_SYSTEMS";
// - NONCORE
const LOCALSTORE_PREF_FADE_NONCORE_WORDS = "UI_PREF_FADE_NONCORE_WORDS";
const LOCALSTORE_PREF_NONCORE_SPELLING = "UI_PREF_NONCORE_SPELLING";
const LOCALSTORE_PREF_NONCORE_GLOSS_EMOJI = "UI_PREF_NONCORE_GLOSS_EMOJI";
const LOCALSTORE_PREF_NONCORE_GLOSS_TEXT = "UI_PREF_NONCORE_GLOSS_TEXT";
// - GENERAL DISPLAY PREFS
const LOCALSTORE_PREF_SHOW_MAIN_TEXT_READING_GUIDE =
  "UI_PREF_SHOW_MAIN_TEXT_READING_GUIDE";
const LOCALSTORE_PREF_SHOW_SPELLING = "UI_PREF_SHOW_SPELLING";
const LOCALSTORE_PREF_SHOW_MAIN_TEXT = "UI_PREF_SHOW_MAIN_TEXT";
const LOCALSTORE_PREF_SHOW_GLOSS_EMOJI = "UI_PREF_SHOW_GLOSS_EMOJI";
const LOCALSTORE_PREF_SHOW_GLOSS_TEXT = "UI_PREF_SHOW_GLOSS_TEXT";

function readStorage(key: string): string | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Preferences remain usable in memory when browser storage is unavailable.
  }
}

function readBooleanPreference(key: string, fallback: boolean): boolean {
  const stored = readStorage(key);
  if (stored === null) return fallback;
  return ilike(stored, "true");
}

function readTripleDisplayPreference(
  key: string,
  fallback: TripleDisplayState,
): TripleDisplayState {
  const stored = readStorage(key);
  return isTripleDisplayState(stored) ? stored : fallback;
}

export function UserLingoPrefsDataProvider({
  children,
  defaultPrefs,
  focusLang,
}: UserLingoPrefsDataProviderProps) {
  const { OAT } = useOAT();
  // Neither opt-in inherits the legacy all-script preference.
  const optInGuide = focusLang === "el" || focusLang === "th";
  const guideKey = optInGuide
    ? LOCALSTORE_PREF_SHOW_MAIN_TEXT_READING_GUIDE + "." + focusLang
    : LOCALSTORE_PREF_SHOW_MAIN_TEXT_READING_GUIDE;
  const resolvedDefaults = {
    ...DEFAULT_USER_LINGO_PREFS,
    ...(optInGuide && { showMainTextReadingGuide: false }),
    ...defaultPrefs,
  } satisfies UserLingoPrefsDefaults;

  const [englishPreferences, setEnglishPreferences] = useState(defaultEnglishPreferences);
  const updateEnglishPreferences = useCallback((patch: Partial<EnglishSpellingPreferences>) => {
    setEnglishPreferences(previous => {
      const next = parseEnglishPreferences({ ...previous, ...patch });
      writeStorage(LOCALSTORE_ENGLISH_PREFS, JSON.stringify(next));
      return next;
    });
  }, []);
  const [userPreferredSpellingSystems, setUserPreferredSpellingSystems] =
    useState<Record<string, SpellingSystem>>({}); // localStorage is browser-only, so it is set in useEffect.
  const [guidePref, setGuidePref] = useState<{ key: string; show: boolean }>();
  const showMainTextReadingGuide = guidePref?.key === guideKey
    ? guidePref.show
    : resolvedDefaults.showMainTextReadingGuide;
  const [fadeNonCoreWords, setFadeNonCoreWordsState] = useState(
    resolvedDefaults.fadeNonCoreWords,
  );
  const [showNonCoreSpelling, setShowNonCoreSpellingState] = useState(
    resolvedDefaults.showNonCoreSpelling,
  );
  const [showNonCoreGlossEmoji, setShowNonCoreGlossEmojiState] = useState(
    resolvedDefaults.showNonCoreGlossEmoji,
  );
  const [showNonCoreGlossText, setShowNonCoreGlossTextState] = useState(
    resolvedDefaults.showNonCoreGlossText,
  );

  const [savedShowSpelling, setPrefShowSpellingState] = useState<TripleDisplayState | null>(null);
  const defaultEnglishSystem = userPreferredSpellingSystems.en ?? SpellingSystem.EN_CL_PHONEMES;
  const phonemeHints = focusLang === "en" && defaultEnglishSystem === SpellingSystem.EN_CL_PHONEMES
    && englishPreferences.mode === "one";
  const prefShowSpelling = savedShowSpelling ?? (phonemeHints ? "ON_HINT" : resolvedDefaults.prefShowSpelling);
  const [prefShowMainText, setPrefShowMainTextState] = useState(
    resolvedDefaults.prefShowMainText,
  );
  const [prefShowGlossText, setPrefShowGlossTextState] = useState(
    resolvedDefaults.prefShowGlossText,
  );
  const [prefShowGlossEmoji, setPrefShowGlossEmojiState] = useState(
    resolvedDefaults.prefShowGlossEmoji,
  );

  // ------------------------------------------------
  // SPELLING SYSTEMS
  const spellingSystemsInfo = useMemo<Record<string, SpellingSystemInfo>>(
    () => ({
      // JA
      [SpellingSystem.JA_ROMAJI]: {
        label: "romaji (ローマ字)",
        tagline: OAT("For Beginners"),
      },
      [SpellingSystem.JA_HIRAGANA]: {
        label: "ひらがな (Hiragana)",
        tagline: OAT("Official Spelling"),
      },
      [SpellingSystem.JA_KATAKANA]: {
        label: "カタカナ (Katakana)",
        tagline: OAT("For Practice"),
      },
      // YUE
      [SpellingSystem.YUE_JYUTPING]: {
        label: "jyut⁶ ping³ (粵拼)",
        tagline: OAT("Popular Spelling"),
      },
      [SpellingSystem.YUE_JYUTPING_DIACRITICS_TZW]: {
        label: "jyu̱t ping (粵拼) – Ta̖amZíWa̖ng Diacritics (談梓泓分音符號)",
        shortLabel: "jyu̱t ping",
        tagline: OAT("Popular Spelling with diacritics"),
      },
      [SpellingSystem.YUE_SLWONG_ROMAN_DIACRITICS]: {
        label:
          "ˌwong ¯sek ˌling (S. L. Wong / 黃錫凌) – Romanization + Diacritics",
        shortLabel: "S. L. Wong",
        tagline: OAT("Designed for English speakers"),
      },
      [SpellingSystem.YUE_IPA]: {
        label: "IPA",
        tagline: OAT("International Phonetic Alphabet"),
      },
      [SpellingSystem.YUE_IPA_SLWONG_DIACRITCS]: {
        label: "IPA - S. L. Wong Diacritics",
        tagline: OAT("International Phonetic Alphabet"),
      },
      [SpellingSystem.YUE_IPA_TONE_NUMBERS]: {
        label: "IPA - " + OAT("Tone Numbers"),
        tagline: OAT("International Phonetic Alphabet"),
      },
      [SpellingSystem.YUE_YALE]: {
        label: "yèh lóuh (Yale / 耶魯拼法)",
        tagline: OAT("Designed for English speakers"),
      },
      // CMN
      [SpellingSystem.CMN_PINYIN]: {
        label: "hàn yǔ pīn yīn (漢語拼音)",
      },
      [SpellingSystem.CMN_BOPOMOFO]: {
        label: "ㄅㄆㄇㄈ (Bopomofo) (注音符號/Zhuyin)",
      },
      // EN
      [SpellingSystem.EN_ARPABET_CMU]: {
        label: "ARPAbet",
        tagline: OAT("For Advanced Users"),
      },
      [SpellingSystem.EN_IPA]: {
        label: "IPA",
        tagline: OAT("International Phonetic Alphabet"),
      },
      [SpellingSystem.EN_WIKI]: {
        label: "English Wikipedia Style",
        shortLabel: "Wiki",
        tagline: OAT("For Beginners"),
      },
      [SpellingSystem.EN_CL_PHONEMES]: {
        label: "Camp Lingo Phonemes",
        tagline: OAT("For Beginners"),
      },
      [SpellingSystem.EN_CL_DIACRITICS]: {
        label: "Camp Lingo Diacritics",
        tagline: OAT("For Beginners"),
      },
      // More spelling systems can be added alongside their rendering support.
    }),
    [OAT],
  );

  useEffect(() => {
    let prefs = defaultEnglishPreferences;
    try {
      prefs = parseEnglishPreferences(JSON.parse(readStorage(LOCALSTORE_ENGLISH_PREFS) ?? "null"));
    } catch { /* A damaged browser preference can use the defaults. */ }
    setEnglishPreferences(prefs);
    const stored = readStorage(LOCALSTORE_PREF_SPELLING_SYSTEMS);
    if (!stored) return;
    try {
      const parsed = JSON.parse(stored) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const systems = parsed as Record<string, SpellingSystem>;
        const accent = systems.en && legacyDiacriticAccents[systems.en];
        if (accent) {
          const migrated = { ...prefs, diacritics: accent };
          setEnglishPreferences(migrated);
          writeStorage(LOCALSTORE_ENGLISH_PREFS, JSON.stringify(migrated));
          systems.en = SpellingSystem.EN_CL_DIACRITICS;
          writeStorage(LOCALSTORE_PREF_SPELLING_SYSTEMS, JSON.stringify(systems));
        }
        setUserPreferredSpellingSystems(systems);
      }
    } catch {
      // Ignore malformed preference data and retain the consumer defaults.
    }
  }, []);

  const setUserPreferredSpellingSystem = useCallback(
    ({
      lang,
      spellingSystem,
    }: {
      lang: string;
      spellingSystem: SpellingSystem;
    }) => {
      const legacyAccent = legacyDiacriticAccents[spellingSystem];
      if (lang === "en" && legacyAccent) {
        updateEnglishPreferences({ diacritics: legacyAccent });
        spellingSystem = SpellingSystem.EN_CL_DIACRITICS;
      }
      // If EN: if EN_CL_DIACRITICS* then turn off prefShowMainText, if other EN then turn it on.
      if (ilike(lang, "en")) {
        const showMainText = !spellingSystem.startsWith("EN_CL_DIACRITICS");
        // Prevent MainText + Spelling from both being invisible.
        if (!showMainText && prefShowSpelling === "NEVER") {
          writeStorage(LOCALSTORE_PREF_SHOW_SPELLING, "ALWAYS");
          setPrefShowSpellingState("ALWAYS");
        }
        writeStorage(
          LOCALSTORE_PREF_SHOW_MAIN_TEXT,
          JSON.stringify(showMainText),
        );
        setPrefShowMainTextState(showMainText);
      }

      setUserPreferredSpellingSystems((previous) => {
        const next = { ...previous, [lang]: spellingSystem };
        writeStorage(
          LOCALSTORE_PREF_SPELLING_SYSTEMS,
          JSON.stringify(next),
        );
        return next;
      });
    },
    [prefShowSpelling, updateEnglishPreferences],
  );

  // ------------------------------------------------
  // NONCORE
  useEffect(() => {
    setFadeNonCoreWordsState(
      readBooleanPreference(
        LOCALSTORE_PREF_FADE_NONCORE_WORDS,
        resolvedDefaults.fadeNonCoreWords,
      ),
    );
    setShowNonCoreSpellingState(
      readTripleDisplayPreference(
        LOCALSTORE_PREF_NONCORE_SPELLING,
        resolvedDefaults.showNonCoreSpelling,
      ),
    );
    setShowNonCoreGlossEmojiState(
      readTripleDisplayPreference(
        LOCALSTORE_PREF_NONCORE_GLOSS_EMOJI,
        resolvedDefaults.showNonCoreGlossEmoji,
      ),
    );
    setShowNonCoreGlossTextState(
      readTripleDisplayPreference(
        LOCALSTORE_PREF_NONCORE_GLOSS_TEXT,
        resolvedDefaults.showNonCoreGlossText,
      ),
    );
  }, [
    resolvedDefaults.fadeNonCoreWords,
    resolvedDefaults.showNonCoreGlossEmoji,
    resolvedDefaults.showNonCoreGlossText,
    resolvedDefaults.showNonCoreSpelling,
  ]);

  const setFadeNonCoreWords = useCallback((fade: boolean) => {
    writeStorage(LOCALSTORE_PREF_FADE_NONCORE_WORDS, JSON.stringify(fade));
    setFadeNonCoreWordsState(fade);
  }, []);

  const setShowNonCoreSpelling = useCallback(
    (value: TripleDisplayState) => {
      writeStorage(LOCALSTORE_PREF_NONCORE_SPELLING, value);
      setShowNonCoreSpellingState(value);
    },
    [],
  );

  const setShowNonCoreGlossEmoji = useCallback(
    (value: TripleDisplayState) => {
      writeStorage(LOCALSTORE_PREF_NONCORE_GLOSS_EMOJI, value);
      setShowNonCoreGlossEmojiState(value);
    },
    [],
  );

  const setShowNonCoreGlossText = useCallback(
    (value: TripleDisplayState) => {
      writeStorage(LOCALSTORE_PREF_NONCORE_GLOSS_TEXT, value);
      setShowNonCoreGlossTextState(value);
    },
    [],
  );

  // ------------------------------------------------
  // GENERAL DISPLAY PREFS
  useEffect(() => {
    const storedSpelling = readStorage(LOCALSTORE_PREF_SHOW_SPELLING);
    setPrefShowSpellingState(isTripleDisplayState(storedSpelling) ? storedSpelling : null);
    setPrefShowMainTextState(
      readBooleanPreference(
        LOCALSTORE_PREF_SHOW_MAIN_TEXT,
        resolvedDefaults.prefShowMainText,
      ),
    );
    setPrefShowGlossEmojiState(
      readTripleDisplayPreference(
        LOCALSTORE_PREF_SHOW_GLOSS_EMOJI,
        resolvedDefaults.prefShowGlossEmoji,
      ),
    );

    // Backup check retained from OmniAccess for the old LingoDex key.
    const storedGlossText =
      readStorage(LOCALSTORE_PREF_SHOW_GLOSS_TEXT) ??
      readStorage("LINGODEX_UI_SHOW_GLOSS_TEXT");
    setPrefShowGlossTextState(
      isTripleDisplayState(storedGlossText)
        ? storedGlossText
        : resolvedDefaults.prefShowGlossText,
    );
  }, [
    resolvedDefaults.prefShowGlossEmoji,
    resolvedDefaults.prefShowGlossText,
    resolvedDefaults.prefShowMainText,
    resolvedDefaults.prefShowSpelling,
  ]);

  useEffect(() => {
    setGuidePref({
      key: guideKey,
      show: readBooleanPreference(guideKey, resolvedDefaults.showMainTextReadingGuide),
    });
  }, [guideKey, resolvedDefaults.showMainTextReadingGuide]);

  const setPrefShowSpelling = useCallback(
    (value: TripleDisplayState) => {
      // If spelling changes to Never, turn MainText on again. This especially
      // matters after selecting an EN_CL_DIACRITICS spelling system.
      const preferredEnglishSpelling = userPreferredSpellingSystems.en;
      if (
        value === "NEVER" &&
        ilike(focusLang, "en") &&
        preferredEnglishSpelling?.startsWith("EN_CL_DIACRITICS") &&
        !prefShowMainText
      ) {
        writeStorage(LOCALSTORE_PREF_SHOW_MAIN_TEXT, JSON.stringify(true));
        setPrefShowMainTextState(true);
      }
      writeStorage(LOCALSTORE_PREF_SHOW_SPELLING, value);
      setPrefShowSpellingState(value);
    },
    [focusLang, prefShowMainText, userPreferredSpellingSystems],
  );

  const setShowMainTextReadingGuide = useCallback((show: boolean) => {
    writeStorage(guideKey, JSON.stringify(show));
    setGuidePref({ key: guideKey, show });
  }, [guideKey]);

  const setPrefShowMainText = useCallback(
    (value: boolean) => {
      // Prevent MainText + Spelling from both being invisible.
      if (!value && prefShowSpelling === "NEVER") {
        writeStorage(LOCALSTORE_PREF_SHOW_SPELLING, "ALWAYS");
        setPrefShowSpellingState("ALWAYS");
      }
      writeStorage(LOCALSTORE_PREF_SHOW_MAIN_TEXT, JSON.stringify(value));
      setPrefShowMainTextState(value);
    },
    [prefShowSpelling],
  );

  const setPrefShowGlossEmoji = useCallback(
    (value: TripleDisplayState) => {
      writeStorage(LOCALSTORE_PREF_SHOW_GLOSS_EMOJI, value);
      setPrefShowGlossEmojiState(value);
    },
    [],
  );

  const setPrefShowGlossText = useCallback(
    (value: TripleDisplayState) => {
      writeStorage(LOCALSTORE_PREF_SHOW_GLOSS_TEXT, value);
      setPrefShowGlossTextState(value);
    },
    [],
  );

  const value = useMemo<UserLingoPrefsContextType>(
    () => ({
      readingGuideLang: focusLang ?? null,
      englishPreferences,
      updateEnglishPreferences,
      userPreferredSpellingSystems,
      setUserPreferredSpellingSystem,
      // Retain the misspelled OmniAccess name during consumer migration.
      setUserPrefferedSpellingSystem: setUserPreferredSpellingSystem,
      spellingSystemsInfo,
      showMainTextReadingGuide,
      setShowMainTextReadingGuide,
      fadeNonCoreWords,
      setFadeNonCoreWords,
      showNonCoreSpelling,
      setShowNonCoreSpelling,
      showNonCoreGlossEmoji,
      setShowNonCoreGlossEmoji,
      showNonCoreGlossText,
      setShowNonCoreGlossText,
      prefShowSpelling,
      setPrefShowSpelling,
      prefShowMainText,
      setPrefShowMainText,
      prefShowGlossText,
      setPrefShowGlossText,
      prefShowGlossEmoji,
      setPrefShowGlossEmoji,
    }),
    [
      focusLang,
      fadeNonCoreWords,
      prefShowGlossEmoji,
      prefShowGlossText,
      prefShowMainText,
      prefShowSpelling,
      setFadeNonCoreWords,
      setPrefShowGlossEmoji,
      setPrefShowGlossText,
      setPrefShowMainText,
      setPrefShowSpelling,
      setShowMainTextReadingGuide,
      setShowNonCoreGlossEmoji,
      setShowNonCoreGlossText,
      setShowNonCoreSpelling,
      setUserPreferredSpellingSystem,
      showMainTextReadingGuide,
      showNonCoreGlossEmoji,
      showNonCoreGlossText,
      showNonCoreSpelling,
      spellingSystemsInfo,
      englishPreferences,
      updateEnglishPreferences,
      userPreferredSpellingSystems,
    ],
  );

  return (
    <UserLingoPrefsContext.Provider value={value}>
      {children}
    </UserLingoPrefsContext.Provider>
  );
}

export function useUserLingoPrefsData(): UserLingoPrefsContextType {
  const context = useContext(UserLingoPrefsContext);
  if (context === undefined) {
    throw new Error(
      "useUserLingoPrefsData must be used within a UserLingoPrefsDataProvider",
    );
  }
  return context;
}

/** Allows shared components to retain standalone explicit-prop behavior. */
export function useOptionalUserLingoPrefsData():
  | UserLingoPrefsContextType
  | undefined {
  return useContext(UserLingoPrefsContext);
}
