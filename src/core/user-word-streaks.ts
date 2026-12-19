import { canonicalStreaks, wordFormKey } from "./word-form-key.js";
import { nextStreak } from "./word-form-attempts.js";
import {
  asSupabaseRuntimeClient,
  type SupabaseClientLike,
  type SupabaseRuntimeClient,
} from "./supabase.js";

export type WordStreaksForLang = Record<string, number>;

export type UserWordStreaksByLang = Record<string, WordStreaksForLang>;

export type SBUserWordStreaks = {
  user_id: string;
  lang: string;
  word_streaks: WordStreaksForLang;
  updated_at: string;
};

type SupabaseError = { message?: string } | unknown | null;

export type SupabaseUserWordStreaksClient = SupabaseClientLike;

export const userWordStreaksColumns =
  "user_id, lang, word_streaks, updated_at";

function errorMessage(error: SupabaseError): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }

  return JSON.stringify(error);
}

async function resolveSupabaseUserID({
  supabaseClient,
  supabaseUserID,
}: {
  supabaseClient: SupabaseRuntimeClient;
  supabaseUserID?: string | undefined;
}): Promise<string | null> {
  if (supabaseUserID) return supabaseUserID;

  const userResult = await supabaseClient.auth?.getUser?.();
  return userResult?.data.user?.id ?? null;
}

function isSBUserWordStreaks(data: unknown): data is SBUserWordStreaks {
  return (
    data !== null &&
    typeof data === "object" &&
    typeof (data as SBUserWordStreaks).user_id === "string" &&
    typeof (data as SBUserWordStreaks).lang === "string" &&
    typeof (data as SBUserWordStreaks).updated_at === "string" &&
    (data as SBUserWordStreaks).word_streaks !== null &&
    typeof (data as SBUserWordStreaks).word_streaks === "object" &&
    !Array.isArray((data as SBUserWordStreaks).word_streaks)
  );
}

export function setWordStreaksToValue(
  current: WordStreaksForLang | undefined,
  words: string[],
  streakValue: number,
): WordStreaksForLang {
  return {
    ...canonicalStreaks(current ?? {}),
    ...Object.fromEntries(words.map((word) => [wordFormKey(word), streakValue])),
  };
}

export function setWordStreaksByDelta(
  current: WordStreaksForLang | undefined,
  wordStreakDeltas: { word: string; streakDelta: number }[],
): WordStreaksForLang {
  const updatedLang = { ...canonicalStreaks(current ?? {}) };

  for (const { word, streakDelta } of wordStreakDeltas) {
    const WORD = wordFormKey(word);
    updatedLang[WORD] = nextStreak(updatedLang[WORD], streakDelta);
  }

  return updatedLang;
}

export function deleteWordStreaks(
  current: WordStreaksForLang | undefined,
  words: string[],
): WordStreaksForLang {
  // Deletes all Words that case-insensitively match.
  const normalizedWords = new Set(words.map((word) => wordFormKey(word)));
  return Object.fromEntries(
    Object.entries(canonicalStreaks(current ?? {})).filter(
      ([word]) => !normalizedWords.has(wordFormKey(word)),
    ),
  );
}

export function setWordStreaksToMin1(
  current: WordStreaksForLang | undefined,
  words: string[],
): { wordStreaks: WordStreaksForLang; newWords: string[] } {
  const wordStreaks = canonicalStreaks(current ?? {});
  const unseen = new Set<string>();
  for (const word of words) {
    const key = wordFormKey(word);
    if (!Object.hasOwn(wordStreaks, key)) unseen.add(key);
  }
  const newWords = [...unseen];

  if (newWords.length === 0) return { wordStreaks, newWords };

  return {
    wordStreaks: setWordStreaksToValue(wordStreaks, newWords, 1),
    newWords,
  };
}

export function areWordStreaksDifferent(
  a: WordStreaksForLang,
  b: WordStreaksForLang,
): boolean {
  return (
    Object.keys(a).length !== Object.keys(b).length ||
    Object.entries(a).some(([word, streak]) => b[word] !== streak)
  );
}

export async function getSBUserWordStreaksForLang({
  supabaseClient,
  supabaseUserID,
  lang,
}: {
  supabaseClient: SupabaseUserWordStreaksClient;
  supabaseUserID?: string | undefined;
  lang: string;
}): Promise<SBUserWordStreaks | null> {
  const runtimeSupabaseClient = asSupabaseRuntimeClient(supabaseClient);
  if (!runtimeSupabaseClient) {
    console.error("A Supabase client is required to load user word streaks.");
    return null;
  }

  const userID = await resolveSupabaseUserID({
    supabaseClient: runtimeSupabaseClient,
    supabaseUserID,
  });
  if (!userID) {
    console.error("Supabase User Id not found.");
    return null;
  }

  const { data, error } = await runtimeSupabaseClient
    .from("user_word_streaks")
    .select(userWordStreaksColumns)
    .eq("lang", lang)
    .eq("user_id", userID);

  if (error) {
    console.error("Error getting user_word_streaks:", errorMessage(error));
    return null;
  }

  const row = data?.[0];
  return isSBUserWordStreaks(row) ? { ...row, word_streaks: canonicalStreaks(row.word_streaks) } : null;
}

export async function upsertSBUserWordStreaksForLang({
  supabaseClient,
  supabaseUserID,
  lang,
  wordStreaks,
}: {
  supabaseClient: SupabaseUserWordStreaksClient;
  supabaseUserID?: string | undefined;
  lang: string;
  wordStreaks: WordStreaksForLang;
}): Promise<SBUserWordStreaks | null> {
  const runtimeSupabaseClient = asSupabaseRuntimeClient(supabaseClient);
  if (!runtimeSupabaseClient) {
    console.error("A Supabase client is required to upsert user word streaks.");
    return null;
  }

  const userID = await resolveSupabaseUserID({
    supabaseClient: runtimeSupabaseClient,
    supabaseUserID,
  });
  if (!userID) {
    console.error("Supabase User Id not found.");
    return null;
  }

  const row: SBUserWordStreaks = {
    user_id: userID,
    lang,
    word_streaks: canonicalStreaks(wordStreaks),
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await runtimeSupabaseClient
    .from("user_word_streaks")
    .upsert(row)
    .select(userWordStreaksColumns);

  if (error) {
    console.error("Error upserting user_word_streaks:", errorMessage(error));
    return null;
  }

  const returnedRow = data?.[0];
  return isSBUserWordStreaks(returnedRow) ? returnedRow : row;
}
