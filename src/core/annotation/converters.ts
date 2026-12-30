import type {
  ATokenSubMorphemes,
  AnnotatedText,
  AnnotatedToken,
  AnnotationEntry,
  AnnotationEntry_LangTokens,
  AnnotationStorageFormat,
} from "./types.js";

type AnnotatedTokenConversionInput = {
  lang: string;
  lang_text: string;
  tokens: AnnotatedToken[];
  ref: unknown | null;
  owner_id: string | null;
};

function hasOwnOptionalField<T extends object>(value: T, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isAlignedLength(
  expectedLength: number,
  values: unknown[] | null | undefined,
): boolean {
  return values == null || (Array.isArray(values) && values.length === expectedLength);
}

/** Select one complete pair. Keep existing clients on the original columns. */
export function annotationColumns(format: AnnotationStorageFormat = "legacy"): string {
  const pair = format === "units" ? "lang_units, lang_phonetics_3" : "lang_gloss, lang_phonetics_2";
  return `id, lang, lang_text, lang_tokens, ${pair}, created_at, owner_id, ref`;
}

function reversibleUnits({ lang_units: units, lang_phonetics_3: readings }: AnnotationEntry): boolean {
  if (units === undefined || readings === undefined) return false;
  if (units !== null && (
    Object.keys(units).length !== 1 || !Array.isArray(units.glosses) ||
    units.glosses.some(g => g !== null && typeof g !== "string")
  )) return false;
  if (readings === null) return true;
  return Array.isArray(readings) && readings.every(reading => reading === null ||
    (Array.isArray(reading) && reading.every(part =>
      Array.isArray(part) && (part.length === 1 || part.length === 2) &&
      part.every(v => typeof v === "string")
    )));
}

function reportMalformedAnnotation(): null {
  console.error("Malformed annotation data.");
  return null;
}

export function convertAnnotatedEntryToAText(
  rawAnnotationEntry: AnnotationEntry,
  format?: AnnotationStorageFormat,
): AnnotatedText | null {
  if (!rawAnnotationEntry) return null;

  const {
    lang,
    lang_text,
    lang_tokens,
    ref,
    owner_id,
  } = rawAnnotationEntry;

  if (!Array.isArray(lang_tokens?.texts) || !Array.isArray(lang_tokens.isWordList)) {
    return reportMalformedAnnotation();
  }

  // A mixed SELECT * during backfill still belongs to the legacy reader.
  // Null on an explicitly selected side is intentional. Never mix sides.
  const hasLegacy = "lang_gloss" in rawAnnotationEntry || "lang_phonetics_2" in rawAnnotationEntry;
  const hasUnits = "lang_units" in rawAnnotationEntry || "lang_phonetics_3" in rawAnnotationEntry;
  const units = format === "units" || (format === undefined && !hasLegacy && hasUnits);
  if (units ? !reversibleUnits(rawAnnotationEntry) : (hasUnits && !hasLegacy)) {
    return reportMalformedAnnotation();
  }
  const lang_gloss = units ? rawAnnotationEntry.lang_units?.glosses : rawAnnotationEntry.lang_gloss;
  const lang_phonetics_2 = units ? rawAnnotationEntry.lang_phonetics_3 : rawAnnotationEntry.lang_phonetics_2;
  const tokenCount = lang_tokens.texts.length;

  if (
    lang_tokens.isWordList.length !== tokenCount ||
    !isAlignedLength(tokenCount, lang_gloss) ||
    !isAlignedLength(tokenCount, lang_phonetics_2)
  ) {
    return reportMalformedAnnotation();
  }

  const containsGloss = !!lang_gloss;
  const containsPhonetics = !!lang_phonetics_2;

  const tokens: AnnotatedToken[] = lang_tokens.texts.map((text, index) => {
    const token: AnnotatedToken = {
      text,
      isWord: lang_tokens.isWordList[index] ?? 0,
    };

    if (containsGloss) {
      token.gloss = lang_gloss[index] ?? null;
    }

    if (containsPhonetics) {
      token.phoneticToken = lang_phonetics_2[index] ?? null;
    }

    return token;
  });

  return {
    lang,
    lang_text,
    tokens,
    containsGloss,
    containsPhonetics,
    ref,
    owner_id,
  };
}

export function convertAnnotatedTokensToAEntry({
  lang,
  lang_text,
  tokens,
  ref,
  owner_id,
}: AnnotatedTokenConversionInput, format: AnnotationStorageFormat = "legacy"): AnnotationEntry {
  const tokensHadGloss = tokens.some((token) => hasOwnOptionalField(token, "gloss"));
  const tokensHadPhoneticToken = tokens.some((token) =>
    hasOwnOptionalField(token, "phoneticToken"),
  );

  const lang_tokens: AnnotationEntry_LangTokens = {
    texts: tokens.map((token) => token.text),
    isWordList: tokens.map((token) => token.isWord),
  };

  const entry: AnnotationEntry = {
    lang,
    lang_text,
    lang_tokens,
    ref,
    owner_id,
  };

  if (format === "units") {
    entry.lang_units = tokensHadGloss ? { glosses: tokens.map(token => token.gloss ?? null) } : null;
    entry.lang_phonetics_3 = tokensHadPhoneticToken ? tokens.map(token => token.phoneticToken ?? null) : null;
    return entry;
  }
  if (tokensHadGloss) {
    entry.lang_gloss = tokens.map((token) => token.gloss ?? null);
  }

  if (tokensHadPhoneticToken) {
    entry.lang_phonetics_2 = tokens.map((token) => token.phoneticToken ?? null);
  }

  return entry;
}

export function convertAnnotatedTokensToAText({
  lang,
  lang_text,
  tokens,
  ref,
  owner_id,
}: AnnotatedTokenConversionInput): AnnotatedText | null {
  const tokensHadGloss = tokens.some((token) => hasOwnOptionalField(token, "gloss"));
  const tokensHadPhoneticToken = tokens.some((token) =>
    hasOwnOptionalField(token, "phoneticToken"),
  );

  return {
    lang,
    lang_text,
    tokens,
    containsGloss: tokensHadGloss,
    containsPhonetics: tokensHadPhoneticToken,
    ref,
    owner_id,
  };
}

export function convertAnnotatedTextToFullPhoneticString(atext: AnnotatedText): string {
  return atext.tokens
    .map((token) =>
      token.phoneticToken?.length
        ? token.phoneticToken.map(([chars, spelling]) => spelling ?? chars).join("")
        : token.text,
    )
    .join(" ");
}

export function convertAnnotatedTextToFullGlossString(atext: AnnotatedText): string {
  return atext.tokens.map((token) => token.gloss ?? token.text).join(" ");
}

export function convertATokensToAEntryLangTokens(
  annotatedTokens: AnnotatedToken[],
): AnnotationEntry_LangTokens | null {
  if (!annotatedTokens) return null;

  return {
    texts: annotatedTokens.map((token) => token.text),
    isWordList: annotatedTokens.map((token) => token.isWord),
  };
}

// Handle root-and-pattern languages' raw AnnotatedText.
export function linearizeTemplaticAText(
  nonlinearTemplaticAText: AnnotatedText,
): {
  linearizedAText: AnnotatedText;
  morphemesPerLinearToken: ATokenSubMorphemes[];
} {
  const asMorphemes = (token: AnnotatedToken): ATokenSubMorphemes => [
    { morpheme: token.text, gloss: token.gloss ?? "" },
  ];
  const atext = nonlinearTemplaticAText;

  // Ordinary words (including Maltese labels with IPA) are already linear.
  // Only a root token can start or finish a nonconsecutive root-pattern pair.
  const isRoot = (token: AnnotatedToken | undefined): token is AnnotatedToken =>
    Boolean(token?.isWord && token.text.startsWith("√"));
  if (!["mt", "ar", "arz"].includes(atext.lang) || !atext.tokens.some(isRoot)) {
    return {
      linearizedAText: atext,
      morphemesPerLinearToken: atext.tokens.map(asMorphemes),
    };
  }
  if (atext.containsPhonetics) {
    console.warn(
      "linearizeTemplaticAText - wasn't expected to apply to languages with phonetics",
    );
  }

  const isPattern = (token: AnnotatedToken | undefined): token is AnnotatedToken =>
    Boolean(token?.isWord && token.text.includes("•"));

  const chars = (value: string): string[] => Array.from(value);
  const len = (value: string): number => chars(value).length;

  const weave = (root: string, pattern: string): string => {
    const rootChars = chars(root.replace(/^√/, "").replace(/[\s._-]/g, ""));
    let rootIndex = 0;

    return (
      chars(pattern)
        .map((char) => (char === "•" ? (rootChars[rootIndex++] ?? "") : char))
        .join("") + rootChars.slice(rootIndex).join("")
    );
  };

  const normalizeForComparison = (value: string): string =>
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f\u064B-\u065F\u0670]/g, "")
      .toLowerCase();

  let cursor = 0;
  const takeSurface = (length: number): string => {
    const surface = chars(atext.lang_text ?? "")
      .slice(cursor, cursor + length)
      .join("");
    cursor += length;
    return surface;
  };

  const outputTokens: AnnotatedToken[] = [];
  const morphemesPerLinearToken: ATokenSubMorphemes[] = [];

  for (let index = 0; index < atext.tokens.length; index++) {
    const currentToken = atext.tokens[index];
    if (!currentToken) continue;
    const nextToken = atext.tokens[index + 1];

    const pair =
      isRoot(currentToken) && isPattern(nextToken)
        ? { root: currentToken, pattern: nextToken }
        : isPattern(currentToken) && isRoot(nextToken)
          ? { root: nextToken, pattern: currentToken }
          : null;

    if (pair) {
      const made = weave(pair.root.text, pair.pattern.text);
      const surface = takeSurface(len(made));
      const gloss = [pair.root.gloss, pair.pattern.gloss]
        .filter(Boolean)
        .join(" ⚭ ");
      const outputToken: AnnotatedToken = {
        text:
          normalizeForComparison(surface) === normalizeForComparison(made)
            ? made
            : surface || made,
        isWord: 1,
      };
      if (gloss) outputToken.gloss = gloss;
      outputTokens.push(outputToken);

      morphemesPerLinearToken.push([
        { morpheme: pair.root.text, gloss: pair.root.gloss ?? "" },
        { morpheme: pair.pattern.text, gloss: pair.pattern.gloss ?? "" },
      ]);

      index++;
      continue;
    }

    takeSurface(len(currentToken.text));
    outputTokens.push({ ...currentToken });
    morphemesPerLinearToken.push(asMorphemes(currentToken));
  }

  return {
    linearizedAText: {
      ...atext,
      tokens: outputTokens,
    },
    morphemesPerLinearToken,
  };
}
