import fs from "node:fs";
import path from "node:path";
import type { AnnotatedText } from "../core/annotation/types.js";
import { matchesAnnotation } from "../core/annotation/validation.js";

type BuildPlan = {
  outputDir: string;
  textsByLang: Record<string, string[]>;
  fullRefresh: boolean;
  reset(lang: string): Promise<void>;
  annotate(lang: string, texts: string[]): Promise<AnnotatedText[]>;
};

function reusableEntries(file: string, lang: string) {
  const entries = new Map<string, AnnotatedText>();
  if (!fs.existsSync(file)) return { entries, removed: false };
  const old = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  let removed = false;
  for (const [text, row] of Object.entries(old)) {
    if (matchesAnnotation(row, lang, text) && !row.preview) entries.set(text, row);
    else removed = true;
  }
  return { entries, removed };
}

/** Stage one language at a time to bound memory. A failed request leaves
 * every previous annotation file intact. Each final rename is atomic. */
export async function buildAnnotationFiles(plan: BuildPlan): Promise<void> {
  const pending: [string, string][] = [];
  let staging: string | undefined;
  try {
    for (const [lang, texts] of Object.entries(plan.textsByLang)) {
      const output = path.join(plan.outputDir, `a.${lang}.json`);
      const { entries, removed } = plan.fullRefresh
        ? { entries: new Map<string, AnnotatedText>(), removed: false }
        : reusableEntries(output, lang);
      const missing = Array.from(new Set(texts)).filter(text => !entries.has(text));
      if (!missing.length && !plan.fullRefresh && !removed) continue;
      if (missing.length) await plan.reset(lang);
      for (let i = 0; i < missing.length; i += 10) {
        const batch = missing.slice(i, i + 10);
        const generated = await plan.annotate(lang, batch);
        for (const [index, text] of batch.entries()) {
          const row = generated[index];
          if (!matchesAnnotation(row, lang, text) || row.preview) {
            throw new Error(`Incomplete ${lang} annotation batch. Previous files preserved.`);
          }
          entries.set(text, row);
        }
      }
      if (!staging) {
        fs.mkdirSync(plan.outputDir, { recursive: true });
        staging = fs.mkdtempSync(path.join(plan.outputDir, ".annotation-work-"));
      }
      const temp = path.join(staging, String(pending.length));
      const sorted = Object.fromEntries([...entries].sort(([a], [b]) => a.localeCompare(b)));
      fs.writeFileSync(temp, JSON.stringify(sorted, null, 2));
      pending.push([temp, output]);
    }
    for (const [temp, output] of pending) fs.renameSync(temp, output);
  } finally {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
  }
}
