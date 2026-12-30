import type { AnnotatedText } from "./types.js";
import { AnnotationRequestError } from "./errors.js";

export function isAnnotatedText(data: unknown): data is AnnotatedText {
  if (!data || typeof data !== "object") return false;
  const row = data as Partial<AnnotatedText>;
  return (
    typeof row.lang === "string" && typeof row.lang_text === "string" &&
    Array.isArray(row.tokens) && row.tokens.length > 0 &&
    row.tokens.every(token => token && typeof token.text === "string" && typeof token.isWord === "number" &&
      (token.gloss == null || typeof token.gloss === "string") &&
      (token.phoneticToken == null || (Array.isArray(token.phoneticToken) &&
        token.phoneticToken.every(part => Array.isArray(part) && (part.length === 1 || part.length === 2) &&
          part.every(v => typeof v === "string"))))) &&
    typeof row.containsGloss === "boolean" && typeof row.containsPhonetics === "boolean" &&
    (row.owner_id === null || typeof row.owner_id === "string") && "ref" in row &&
    (row.preview === undefined || row.preview === true)
  );
}

export function matchesAnnotation(value: unknown, lang: string, text: string): value is AnnotatedText {
  const language = lang.toLowerCase();
  return isAnnotatedText(value) && value.lang === (language === "mndn" ? "cmn-hant" : language)
    && value.lang_text === text;
}

/** Matching by source text preserves order, repeated requests and historical
 * token shapes whose joined tokens do not reconstruct the source. */
export function checkedAnnotationBatch(
  body: unknown, lang: string, texts: string[], allowPreview: boolean,
): AnnotatedText[] {
  const items = (body as { annotatedTexts?: unknown } | null)?.annotatedTexts;
  const invalid = () => new AnnotationRequestError("ANNOTATION_SAVE_UNCONFIRMED");
  if (!Array.isArray(items) || items.length !== texts.length) throw invalid();
  const byText = new Map<string, AnnotatedText[]>();
  for (const item of items) {
    if (!isAnnotatedText(item)) throw invalid();
    if (item.preview && !allowPreview) throw new AnnotationRequestError("ANNOTATION_PREVIEW");
    const matches = byText.get(item.lang_text) ?? [];
    matches.push(item);
    byText.set(item.lang_text, matches);
  }
  return texts.map(text => {
    const item = byText.get(text)?.shift();
    if (!matchesAnnotation(item, lang, text)) throw invalid();
    return item;
  });
}
