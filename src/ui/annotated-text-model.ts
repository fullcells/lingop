import { linearizeTemplaticAText } from "../core/annotation/converters.js";
import type { AnnotatedText } from "../core/annotation/types.js";
import { stripDisambiguatorFromToken } from "../core/misc.js";

/** Prepare the same display tokens before spelling conversion on every platform. */
export function prepareDisplayText(annotation: AnnotatedText) {
  const model = linearizeTemplaticAText(annotation);
  const { linearizedAText } = model;
  const tokens = linearizedAText.tokens.map(stripDisambiguatorFromToken);
  if (tokens.every((token, i) => token === linearizedAText.tokens[i])) return model;
  return { ...model, linearizedAText: { ...linearizedAText, tokens } };
}
