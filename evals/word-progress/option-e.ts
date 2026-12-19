// Offline candidate checks only. Shipped reads live in src/core/headword-progress.ts.
const key = (text: string) => text.toUpperCase(); // Match existing persisted keys.
export type Analysis = { head: string; features: string };
export type Approval = readonly [surface: string, head: string, evidence: readonly Analysis[]];
export type Link = { head: string; share: boolean };
export type Rules = { lang: string; links: ReadonlyMap<string, Link> };

// Offline. The input must include competing analyses, including the spelling itself.
// A review can settle a disputed head for the whole spelling, never per occurrence.
export function candidate(
  lang: string,
  surface: string,
  analyses: readonly Analysis[],
  reviewedHead?: string,
): Link | undefined {
  const form = key(surface);
  const heads = new Set(analyses.map(a => key(a.head)));
  const head = reviewedHead === undefined
    ? (heads.size === 1 ? [...heads][0] : undefined)
    : key(reviewedHead);
  if (!head || head === form || !heads.has(head)) return;
  const supported = analyses.filter(a => key(a.head) === head);
  const share = supported.every(({ features }) => {
    const [pos, ...tags] = features.split(";");
    if (pos === "N" && tags.includes("PL")) {
      return (lang === "es" || lang === "en") &&
        (form === head + "S" || form === head + "ES");
    }
    if (lang !== "es" || pos !== "ADJ" || !head.endsWith("O")) return false;
    const ending = tags.includes("FEM")
      ? (tags.includes("PL") ? "AS" : tags.includes("SG") ? "A" : "")
      : tags.includes("MASC") && tags.includes("PL") ? "OS" : "";
    return ending !== "" && form === head.slice(0, -1) + ending;
  });
  return { head, share };
}

// Pass reviewed, course-compatible links only. Reject a bad release wholesale
// so no rule can depend on insertion order, a chain, or a learner's vocabulary.
export function compileRules(lang: string, approved: readonly Approval[]): Rules {
  const links = new Map<string, Link>();
  for (const [surface, reviewedHead, evidence] of approved) {
    const form = key(surface);
    const link = candidate(lang, form, evidence, reviewedHead);
    if (!form || !link || links.has(form)) throw Error("Unsupported or duplicate link");
    links.set(form, link);
  }
  for (const { head } of links.values()) {
    if (links.has(head)) throw Error("A head cannot also be an alias");
  }
  return { lang, links };
}
