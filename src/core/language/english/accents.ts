import { SpellingSystem } from "../spelling-systems.js";

export const englishAccents = {
  us: { label: "US", detail: "🇺🇸", voice: "gmw/en-US" },
  british: { label: "UK English", detail: "🇬🇧", voice: "gmw/en" },
  rp: { label: "BBC English", detail: "🇮🇳🇵🇰🇿🇦🇭🇰🇸🇬🇳🇬🇲🇾🇧🇩🇰🇪🇿🇼🇹🇿🇺🇬🇿🇲🇱🇰🇬🇭🇫🇯", voice: "gmw/en-GB-x-rp" },
  scottish: { label: "Scotland", detail: "🏴󠁧󠁢󠁳󠁣󠁴󠁿", voice: "gmw/en-GB-scotland" },
  caribbean: { label: "Caribbean", detail: "🇯🇲🇹🇹🇧🇸🇬🇾🇧🇧🇧🇿🇬🇩🇱🇨🇦🇬🇻🇨🇩🇲🇰🇳🇰🇾🇹🇨🇻🇬🇲🇸🇦🇮", voice: "gmw/en-029" },
  lancaster: { label: "Lancastrian", detail: "Northern England", voice: "gmw/en-GB-x-gbclan" },
  midlands: { label: "West Midlands", detail: "Central England", voice: "gmw/en-GB-x-gbcwmd" },
  nyc: { label: "New York City English", detail: "🇺🇸", voice: "gmw/en-US-nyc" },
} as const;

export type EnglishAccent = keyof typeof englishAccents;
export type EnglishReading = { mode: "one"; accent: EnglishAccent }
  | { mode: "diff"; source: EnglishAccent; target: EnglishAccent };

export const defaultEnglishReading = { mode: "one", accent: "us" } as const;
export const legacyDiacriticAccents: Partial<Record<SpellingSystem, EnglishAccent>> = {
  [SpellingSystem.EN_CL_DIACRITICS_BRE]: "british",
  [SpellingSystem.EN_CL_DIACRITICS_RP]: "rp",
  [SpellingSystem.EN_CL_DIACRITICS_SCOTLAND]: "scottish",
  [SpellingSystem.EN_CL_DIACRITICS_CARIBBEAN]: "caribbean",
  [SpellingSystem.EN_CL_DIACRITICS_LANCASTER]: "lancaster",
  [SpellingSystem.EN_CL_DIACRITICS_WEST_MIDLANDS]: "midlands",
};

export function isCampEnglishSystem(system?: SpellingSystem | null) {
  return system === SpellingSystem.EN_CL_PHONEMES || system?.startsWith("EN_CL_DIACRITICS") === true;
}

export function englishReadingKey(reading: EnglishReading) {
  return reading.mode === "one" ? reading.accent : reading.source + "/" + reading.target;
}

export type EnglishSpellingPreferences = {
  mode: "one" | "diff";
  accent: EnglishAccent;
  source: EnglishAccent;
  target: EnglishAccent;
  diacritics: EnglishAccent;
};

export const defaultEnglishPreferences: EnglishSpellingPreferences = {
  mode: "one", accent: "us", source: "us", target: "british", diacritics: "us",
};

export function parseEnglishPreferences(value: unknown): EnglishSpellingPreferences {
  const result = { ...defaultEnglishPreferences };
  if (!value || typeof value !== "object") return result;
  const stored = value as Record<string, unknown>;
  if (stored.mode === "diff") result.mode = "diff";
  for (const key of ["accent", "source", "target", "diacritics"] as const) {
    const accent = stored[key];
    if (typeof accent === "string" && Object.hasOwn(englishAccents, accent)) result[key] = accent as EnglishAccent;
  }
  if (result.source === result.target) result.target = result.source === "british" ? "us" : "british";
  return result;
}

export function selectedEnglishReading(system: SpellingSystem, prefs: EnglishSpellingPreferences): EnglishReading {
  if (system !== SpellingSystem.EN_CL_PHONEMES) return { mode: "one", accent: legacyDiacriticAccents[system] ?? prefs.diacritics };
  return prefs.mode === "one" ? { mode: "one", accent: prefs.accent } : { mode: "diff", source: prefs.source, target: prefs.target };
}
