// Offline candidate screen. Supply the local LingoDex Spanish snapshot and
// UniMorph "spa" file. Reads no learner data and produces no approved links.
import { readFileSync } from "node:fs";
import { candidate, type Analysis } from "./option-e.js";

const [, , catalogFile, dictionaryFile] = process.argv;
if (!catalogFile || !dictionaryFile) throw Error("Expected a.es.json and spa");
type Entry = { tokens: { text: string; isWord?: boolean | number }[] };
const entries: Record<string, Entry> = JSON.parse(readFileSync(catalogFile, "utf8"));
const words = new Map<string, Analysis[]>();
for (const { tokens } of Object.values(entries)) {
  for (const { text, isWord } of tokens) {
    if (isWord && /^\p{L}+$/u.test(text)) words.set(text.toLowerCase(), []);
  }
}
for (const row of readFileSync(dictionaryFile, "utf8").split("\n")) {
  const [head, form, features] = row.trimEnd().split("\t");
  if (head && form && features) words.get(form)?.push({ head, features });
}
const groups = { missing: 0, ambiguous: 0, unchanged: 0, separate: 0, shared: 0 };
const shortlist: string[] = [];
let headInCatalog = 0;
for (const [form, analyses] of words) {
  const count = new Set(analyses.map(a => a.head.toUpperCase())).size;
  const link = candidate("es", form, analyses);
  if (!count) groups.missing++;
  else if (count > 1) groups.ambiguous++;
  else if (!link) groups.unchanged++;
  else if (!link.share) groups.separate++;
  else {
    groups.shared++;
    shortlist.push(form);
    if (words.has(link.head.toLowerCase())) headInCatalog++;
  }
}
console.log({ forms: words.size, groups, shortlist: shortlist.sort(), headInCatalog });
