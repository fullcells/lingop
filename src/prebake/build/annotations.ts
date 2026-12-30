import path from "node:path";
import { buildAnnotationFiles } from "../../build/annotation-files.js";
import {
  PREBAKE_ASSET_DIRS,
  PREBAKE_DEFAULT_ASSETS_DIR,
  PREBAKE_METADATA_FILENAME,
} from "../constants.js";
import {
  annotatePrebakeTexts,
  resetPrebakeCoreWordsCache,
  type PrebakeBuildServices,
} from "./api.js";
import type { PrebakeConfig } from "./config.js";
import { readPrebakeJsonFile, writePrebakeJsonFile } from "./file-io.js";
import type { PrebakeNeeds } from "./word-list-needs.js";

const ANNOTATION_REFRESH_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

// Running full annotation refreshes during a production server start caused
// live-server crashes in OmniAccess. Keep prebake-preflight in predev/prebuild,
// not prestart. Confirmed 20260728.
//
// These annotation assets are still required by OmniAccess; only the unused
// React-context annotation API was removed from the Lingop port.
export async function runPrebakeAnnotations(
  config: PrebakeConfig,
  services: PrebakeBuildServices,
  needs: PrebakeNeeds,
  translationsWereFullyRefreshed: boolean,
): Promise<void> {
  const assetsRoot = path.join(
    config.generatedAssetsRoot,
    PREBAKE_DEFAULT_ASSETS_DIR,
  );
  const outputDir = path.join(assetsRoot, PREBAKE_ASSET_DIRS.annotations);
  const metadataPath = path.join(assetsRoot, PREBAKE_METADATA_FILENAME);
  const metadata = await readPrebakeJsonFile<Record<string, string>>(
    metadataPath,
    {},
  );
  const now = services.now?.() ?? new Date();
  const refreshKey = "annotations_last_full_refresh";
  const lastRefresh = metadata[refreshKey]
    ? new Date(metadata[refreshKey])
    : null;
  const needsFullRefresh =
    translationsWereFullyRefreshed ||
    !lastRefresh ||
    // A previous run may have finished its translations just before an
    // annotation request failed. Keep that refresh due until it succeeds.
    Date.parse(metadata.translations_last_full_refresh ?? "") > lastRefresh.getTime() ||
    lastRefresh.getTime() < now.getTime() - ANNOTATION_REFRESH_INTERVAL_MS;

  if (needsFullRefresh) {
    console.log("🍳 Prebaked Annotations are stale — running full refresh...");
  } else {
    console.log(
      "🍳 Prebaked Annotations are fresh — generating only missing values...",
    );
  }

  await buildAnnotationFiles({
    outputDir,
    textsByLang: needs.annotationsByLang,
    fullRefresh: needsFullRefresh,
    reset: lang => resetPrebakeCoreWordsCache(lang, services),
    annotate: (lang, texts) => annotatePrebakeTexts({ lang, texts, ref: { dev: "prebake" }, services }),
  });

  if (needsFullRefresh) {
    metadata[refreshKey] = now.toISOString();
    writePrebakeJsonFile(metadataPath, metadata);
    console.log("✅ Prebaked Annotations - Full Refresh Completed");
  } else {
    console.log("✅ Prebaked Annotations - Done");
  }
}
