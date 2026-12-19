import greekUtils from "greek-utils";

// Modern Greek, in the same learner-facing Latin conventions as greek-utils.
// The second letter of αυ/ευ/ηυ is /v/ before a vowel or voiced consonant,
// /f/ before a voiceless consonant or at the end of a word. A diaeresis or
// stress on the first vowel prevents the two letters forming a digraph.
const vowel: Record<string, string> = { α: "a", ε: "e", η: "i" };
const stressed: Record<string, string> = { α: "á", ε: "é", η: "í" };

function romanizeWord(source: string): string {
  const word = source.normalize("NFC");
  const lower = word.toLowerCase();
  const converted = lower
    .replace(/([αεη])([υύ])/gu, (_, first: string, second: string, index: number) => {
      const next = lower[index + 2];
      const nucleus = (second === "ύ" ? stressed : vowel)[first]!;
      // The adjacent consonant already supplies the sound in ευφορία / Εύβοια.
      if (next === "φ" || next === "β") return nucleus;
      const voiced = next && (!/[θκξπςστχψ]/u.test(next) || lower.startsWith("τζ", index + 2));
      return nucleus + (voiced ? "v" : "f");
    })
    .replace(/γγ/g, "ng")
    .replace(/γχ/g, "nkh")
    .replace(/γξ/g, "nx")
    // Consume ου first in sequences like ουι so that its υ isn't read twice.
    .replace(/ου|υί|υι/gu, pair => pair === "ου" ? "ou" : pair === "υί" ? "í" : "i")
    .replace(/[ΐΰ]/gu, "ï\u0301")
    // Include ευ/εύ already converted above, as in γεύμα.
    .replace(/γ(?=[έήίύη]|[eé][vf])/gu, "y");
  const latin = greekUtils.toPhoneticLatin(converted);
  if (word === lower) return latin;
  if (word.length > 1 && word === word.toUpperCase()) return latin.toUpperCase();
  return word[0] === lower[0] ? latin : latin.charAt(0).toUpperCase() + latin.slice(1);
}

/** Preserve other scripts, punctuation, spacing and the original script in the source token. */
export function romanizeGreek(text: string): string {
  return text.replace(/(?:\p{Script=Greek}\p{M}*)+/gu, romanizeWord);
}
