import { linearizeTemplaticAText } from "../../core/annotation/converters.js";
import type { AnnotatedText } from "../../core/annotation/types.js";
import { getLang, getLangScript } from "../../core/language/utils.js";
import { stripDisambiguatorFromToken } from "../../core/misc.js";
import { groupAnnotatedTokenLinesToPreventWidows } from "../annotated-text-utils.js";

/** Keep source indices across explicit line breaks and templatic linearization. */
export function prepareAnnotatedText(annotatedText: AnnotatedText) {
  const { linearizedAText, morphemesPerLinearToken } =
    linearizeTemplaticAText(annotatedText);
  const tokens = linearizedAText.tokens.map(stripDisambiguatorFromToken);

  const lang = getLang(annotatedText.lang);
  const direction: "ltr" | "rtl" = lang && getLangScript(lang.g_script)?.is_ltr === false
    ? "rtl"
    : "ltr";

  return {
    direction,
    tokens,
    morphemesPerLinearToken,
    // Shared with the web view, which renders the same lines.
    lines: groupAnnotatedTokenLinesToPreventWidows(tokens),
  };
}
