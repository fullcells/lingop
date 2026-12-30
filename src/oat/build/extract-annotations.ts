import path from "node:path";
import { buildAnnotationFiles } from "../../build/annotation-files.js";
import { OAT_ASSET_DIRS, OAT_SOURCE_LANG } from "../constants.js";
import {
  annotateOATTexts,
  resetOATCoreWordsCache,
  type OATBuildServices,
} from "./api.js";
import type { OATConfig } from "./config.js";
import { readOATJsonFile, writeOATJsonFile } from "./file-io.js";
import { collectAllOATSourceData } from "./source-data.js";
import type { OATSourceData } from "../types.js";

export async function extractOATAnnotations(
  config: OATConfig,
  services: OATBuildServices,
  sourceData: OATSourceData = collectAllOATSourceData(config),
): Promise<void> {
  const translationsOutputDir = path.join(
    config.generatedAssetsRoot,
    OAT_ASSET_DIRS.translations,
  );
  const staticAnnotationsOutputDir = path.join(
    config.generatedAssetsRoot,
    OAT_ASSET_DIRS.staticAnnotations,
  );

  // Get list of 'enTexts' (for Requested AText) from code files' getStaticFocusLangAText.
  const enTextsByFocusLangPath = sourceData.staticFocusTextsByScope;

  // Get enTexts (sourceTexts of the Requested AText) by FocusLang.
  const enTextsByTargetLang: Record<string, Set<string>> = {};
  for (const [scope, siteTexts] of Object.entries(enTextsByFocusLangPath)) {
    const langsForScope = config.focusLangsByScope[scope] ?? config.allFocusLangs;
    for (const lang of langsForScope) {
      for (const text of siteTexts) {
        (enTextsByTargetLang[lang] ??= new Set<string>()).add(text);
      }
    }
  }

  // Create/Refresh /static-a8ns/a.{lang}.json
  // - :{[text:string]:AnnotatedText} <- keyed by atext.text, not enText.langText
  console.log("🏁 extract-oat-a8n function");

  const metadataPath = path.join(translationsOutputDir, "oa._metadata.json");
  const metadata = await readOATJsonFile<Record<string, string>>(metadataPath, {});
  const needsFullRefresh = !metadata.translations_last_full_refresh ||
    metadata.annotations_refresh_pending === "true";

  const textsByLang: Record<string, string[]> = {};

  for (const [targetLang, enTextsSet] of Object.entries(enTextsByTargetLang)) {
    // GET L10NS MATCHING ENTEXTS
    const enTexts = [...enTextsSet];
    const localizationFilePath = path.join(
      translationsOutputDir,
      `oa.${targetLang}.json`,
    );
    const rawLocalizations = await readOATJsonFile<Record<string, { t: string }>>(
      localizationFilePath,
      {},
    );
    let matchedLocalizations = enTexts
      .filter((text) => text in rawLocalizations)
      .map((text) => rawLocalizations[text]?.t)
      .filter((text): text is string => text !== undefined);
    const missingEnTexts = enTexts.filter((text) => !(text in rawLocalizations));
    if (targetLang !== OAT_SOURCE_LANG && missingEnTexts.length > 0) {
      console.warn(
        `> ⚠️  ${targetLang.toUpperCase()}: MissingEnTexts: ${missingEnTexts}.`,
      );
    }
    // Source-language case (where /i18n/oat/oa.en.json will not exist).
    if (targetLang === OAT_SOURCE_LANG) matchedLocalizations = enTexts;

    if (matchedLocalizations.length) textsByLang[targetLang] = matchedLocalizations;
  }

  let reset = false;
  await buildAnnotationFiles({
    outputDir: staticAnnotationsOutputDir,
    textsByLang,
    fullRefresh: needsFullRefresh,
    async reset(lang) {
      if (!reset) await resetOATCoreWordsCache(lang, services);
      reset = true;
    },
    annotate: (lang, texts) => annotateOATTexts(lang, texts, services),
  });
  if (metadata.annotations_refresh_pending === "true") {
    delete metadata.annotations_refresh_pending;
    writeOATJsonFile(metadataPath, metadata);
  }
  console.log("✅ OAT-A8NS - Complete");
}
