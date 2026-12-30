import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractOATAnnotations } from "../oat/build/extract-annotations.js";
import { runPrebakeAnnotations } from "../prebake/build/annotations.js";
import { checkedAnnotationBatch } from "../core/annotation/validation.js";

function annotation(lang: string, text: string) {
  return {
    lang, lang_text: text, tokens: [{ text, isWord: 1 }],
    containsGloss: false, containsPhonetics: false, ref: { dev: "prebake" }, owner_id: null,
  };
}

it("accepts repeated source texts in any response order and preserves null glosses", () => {
  const a = annotation("es", "los gatos"), b = annotation("es", ".");
  const response = { annotatedTexts: [b, a, a] };
  expect(checkedAnnotationBatch(response, "es", ["los gatos", ".", "los gatos"], false)).toEqual([a,b,a]);
  expect(() => checkedAnnotationBatch(response, "es", ["los gatos", ".", "."], false)).toThrow();
});

describe.each(["oat", "prebake"])("%s annotation artifacts", kind => {
  let temp: string;
  afterEach(() => {
    if (temp) fs.rmSync(temp, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function fixture(full: boolean) {
    vi.spyOn(console, "log").mockImplementation(() => {});
    temp = fs.mkdtempSync(path.join(os.tmpdir(), "annotation-assets-"));
    const root = path.join(temp, "work");
    const oat = kind === "oat";
    const dir = path.join(root, oat ? "i18n/static-a8ns" : "i18n/var/annotations");
    const translations = path.join(root, "i18n/oat");
    const metadata = path.join(root, oat ? "i18n/oat/oa._metadata.json" : "i18n/var/metadata.json");
    const now = new Date("2026-12-30T10:00:00Z");
    const texts = Array.from({ length: 11 }, (_, i) => "text-" + i);
    const languages = ["es", "fr"];
    const file = (lang: string) => path.join(dir, "a." + lang + ".json");
    const read = (lang: string) => JSON.parse(fs.readFileSync(file(lang), "utf8"));
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(translations, { recursive: true });
    for (const lang of languages) {
      fs.writeFileSync(path.join(translations, "oa." + lang + ".json"),
        JSON.stringify(Object.fromEntries(texts.map(t => [t, { t }]))));
      fs.writeFileSync(file(lang), JSON.stringify(Object.fromEntries(texts.map(t => [t, annotation(lang,t)]))));
    }
    if (!full) fs.writeFileSync(metadata, JSON.stringify({
      annotations_last_full_refresh: now.toISOString(),
      translations_last_full_refresh: "2020-01-01T00:00:00Z",
    }));
    const requested: string[][] = [];
    function run(bad?: string) {
      const services = {
        privateOverrideKey: "fixture", supabaseUrl: "https://fixture.invalid", supabasePublicKey: "fixture",
        now: () => now,
        fetchImpl: async (url: RequestInfo | URL, init?: RequestInit) => {
          if (String(url).endsWith("/api/reset-core-sbwords")) return Response.json({});
          expect(String(url)).toMatch(/\/api\/annotate$/);
          const { lang, texts: batch } = JSON.parse(String(init?.body)) as { lang: string; texts: string[] };
          requested.push(batch);
          const rows = batch.map(text => annotation(lang,text));
          if (lang === "fr" && batch.includes("text-10")) {
            if (bad === "preview") Object.assign(rows[0]!, { preview: true });
            if (bad === "missing") rows.pop();
            if (bad === "mismatch") rows[0]!.lang_text = "another";
            if (bad === "malformed") rows[0]!.tokens = [];
            if (bad === "lost") throw Error("transport detail");
          }
          return Response.json({ annotatedTexts: rows.reverse() });
        },
      };
      if (oat) return extractOATAnnotations({
        generatedAssetsRoot: root, scanDirs: [], allFocusLangs: languages, allGuiLangs: [],
        focusLangsByScope: {}, guiLangsByScope: {},
      }, services, { staticFocusTextsByScope: { test: texts }, focusTextsByScope: {}, guiTextsByScope: {} });
      return runPrebakeAnnotations({
        generatedAssetsRoot: root, translationRootListTitle: "_public", allLangs: languages, guiLangs: [],
      }, services, { annotationsByLang: { es: texts, fr: texts }, translationsByLangPair: {} }, false);
    }
    return { file, read, dir, metadata, run, requested };
  }

  it.each(["preview","missing","mismatch","malformed","lost"])("keeps prior files on a late %s result", async bad => {
    const { file, dir, metadata, run, requested } = fixture(true);
    fs.writeFileSync(file("es"), '{"old":"first"}');
    fs.writeFileSync(file("fr"), '{"old":"second"}');
    await expect(run(bad)).rejects.toMatchObject({
      code: bad === "preview" ? "ANNOTATION_PREVIEW" : "ANNOTATION_SAVE_UNCONFIRMED",
    });
    expect(requested.map(batch => batch.length)).toEqual([10,1,10,1]);
    expect(fs.readFileSync(file("es"), "utf8")).toBe('{"old":"first"}');
    expect(fs.readFileSync(file("fr"), "utf8")).toBe('{"old":"second"}');
    expect(fs.existsSync(metadata)).toBe(false);
    expect(fs.readdirSync(dir).sort()).toEqual(["a.es.json","a.fr.json"]);
  });

  it("resumes a failed full annotation refresh after translations were already saved", async () => {
    const { run, requested, metadata } = fixture(false);
    const earlier = {
      translations_last_full_refresh: "2026-12-30T09:00:00Z",
      ...(kind === "oat" ? { annotations_refresh_pending: "true" }
        : { annotations_last_full_refresh: "2026-12-29T00:00:00Z" }),
    };
    fs.writeFileSync(metadata, JSON.stringify(earlier));
    await expect(run("preview")).rejects.toMatchObject({ code: "ANNOTATION_PREVIEW" });
    expect(JSON.parse(fs.readFileSync(metadata, "utf8"))).toEqual(earlier);
    requested.length = 0;
    await run();
    expect(requested.map(batch => batch.length)).toEqual([10,1,10,1]);
    requested.length = 0;
    await run();
    expect(requested).toEqual([]);
  });

  it("refreshes cached previews without re-requesting completed entries", async () => {
    const { run, requested, file, read } = fixture(false);
    const existing = read("fr");
    existing["text-10"].preview = true;
    existing.obsolete = { ...annotation("fr", "obsolete"), preview: true };
    fs.writeFileSync(file("fr"), JSON.stringify(existing));
    await run();
    expect(requested).toEqual([["text-10"]]);
    const fresh = read("fr");
    expect(Object.keys(fresh)).toHaveLength(11);
    expect(fresh["text-10"]).toEqual(annotation("fr","text-10"));
    expect(fresh["text-0"]).toEqual(existing["text-0"]);
    await run();
    expect(requested).toHaveLength(1);
  });
});
