import type { DateWords } from "./words/numbers.js";

// Keep counters with their number. Depending on the locale, Intl may return
// the counter inside the field (12월) or in the following literal (12 + 月).
export function dateFields(parts: Intl.DateTimeFormatPart[], words: DateWords) {
  const fields: { text: string; spoken: string; type: string }[] = [];
  for (const { type, value } of parts) {
    if (type === "year" || type === "month" || type === "day") {
      fields.push({ type, text: value, spoken: words[type] || "" });
      continue;
    }
    let literal = value;
    const previous = fields.at(-1);
    const suffix = literal.match(/^(?:[年月日號号년월일]|ren)/u)?.[0];
    if (suffix && previous?.spoken.endsWith(suffix)) {
      previous.text += suffix;
      literal = literal.slice(suffix.length);
    }
    if (literal) {
      // Include pronounced connectors without reading punctuation.
      const spoken = literal.trim();
      fields.push({ type, text: literal, spoken: ["de", "ta’"].includes(spoken) ? spoken : "" });
    }
  }
  return fields;
}
