export type PhoneticPart = [chars: string] | [chars: string, spelling: string];
export type PhoneticToken = PhoneticPart[];
export type AnnotationEntry_LangPhonetics = (PhoneticToken | null)[];
export type AnnotationStorageFormat = "legacy" | "units";
// The migration only writes the reversible subset. Richer analyses are a
// separate language rollout and cannot be flattened into AnnotatedToken.
export type AnnotationEntry_LangUnits = { glosses: (string | null)[] };

export type AnnotatedToken = {
  text: string;
  isWord: number;
  gloss?: string | null;
  phoneticToken?: PhoneticToken | null;
};

export type ATokenSubMorphemes = {
  morpheme: string;
  gloss: string;
}[];

export type AnnotatedText = {
  /** Partial response for this request only. Never treat it as a saved hit. */
  preview?: true;
  // Migrated shape: legacy AnnotatedText currently does not include an id.
  lang: string;
  lang_text: string;
  tokens: AnnotatedToken[];
  containsGloss: boolean;
  containsPhonetics: boolean;
  ref: unknown | null;
  owner_id: string | null;
};

export type AnnotationEntry_LangTokens = {
  texts: string[];
  isWordList: number[];
};

export type AnnotationEntry = {
  // Migrated shape: legacy AnnotatedText currently does not include an id.
  lang: string;
  lang_text: string;
  lang_tokens: AnnotationEntry_LangTokens;
  lang_gloss?: (string | null)[] | null;
  lang_phonetics_2?: AnnotationEntry_LangPhonetics | null;
  lang_units?: AnnotationEntry_LangUnits | null;
  lang_phonetics_3?: AnnotationEntry_LangPhonetics | null;
  ref: unknown | null;
  owner_id: string | null;
};
