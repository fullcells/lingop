import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const consumer = mkdtempSync(join(tmpdir(), "lingop-smoke-"));
try {
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "lingop-release-smoke", private: true, type: "module", scripts: { "update:lingop": "lingop-update" } }));
  const npmPath = process.env.npm_execpath;
  const npm = (args) => execFileSync(npmPath ? process.execPath : "npm", npmPath ? [npmPath, ...args] : args, { cwd: consumer, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  // Do not disable lifecycle scripts: this verifies the shipped artifact needs
  // neither a source build nor its build-time dependencies during installation.
  console.log(npm(["install", "--no-audit", "--no-fund", join(root, "releases", `lingop-${version}.tgz`)]));
  const installed = join(consumer, "node_modules", "lingop");
  const pkg = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
  assert.equal(pkg.version, version);
  assert.equal(pkg.scripts, undefined);
  assert.equal(pkg.devDependencies, undefined);
  const assertPaths = (entry) => {
    if (typeof entry === "string") assert.ok(existsSync(join(installed, entry)), `Missing ${entry}`);
    else Object.values(entry).forEach(assertPaths);
  };
  assertPaths(pkg.exports);
  assertPaths(pkg.bin);
  // Only the English morphology module can be dropped behind the dynamic import.
  const morphology = join(installed, "dist/core/morphology/package.json");
  assert.equal(JSON.parse(readFileSync(morphology, "utf8")).sideEffects, false);
  console.log(npm(["run", "update:lingop", "--", "--help"]));
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { prepareGlossEmoji, renderGlossEmojiHTML } from "lingop/ui";
    import { GlossEmoji, FocusCalendar, subscribeToSpeechPlayback } from "lingop/ui/next";
    import { getMorphemeStringsForEnWord, TranslationInputTooLongError } from "lingop/core";
    assert.equal(typeof subscribeToSpeechPlayback(() => {}), "function");
    assert.equal(getMorphemeStringsForEnWord("cats").noun, "cat");
    assert.equal(new TranslationInputTooLongError().code, "TRANSLATION_INPUT_TOO_LONG");
    import { useFocusCalendar } from "lingop/ui/next/calendar";
    import { createCalendarFormatter, calendarDefaults, getCalendarTitleGuide } from "lingop/calendar";
    assert.equal(typeof FocusCalendar, "function");
    assert.equal(typeof useFocusCalendar, "function");
    const format = createCalendarFormatter("ja", { ...calendarDefaults, inWords: true });
    assert.equal(format(new Date(2026, 0, 1, 10, 9)).time, "午前十時九分");
    assert.ok(await getCalendarTitleGuide("en", "Date & Time"));
    import { loadAnnotationAssets } from "lingop/annotation-assets";
    assert.equal(typeof loadAnnotationAssets, "function");
    import { annotationColumns, convertAnnotatedEntryToAText, convertAnnotatedTokensToAEntry } from "lingop/annotation";
    assert.equal(annotationColumns(), annotationColumns("legacy"));
    assert.match(annotationColumns(), /lang_gloss, lang_phonetics_2/);
    assert.match(annotationColumns("units"), /lang_units, lang_phonetics_3/);
    const legacy = {
      lang: "ja", lang_text: "水。", owner_id: null, ref: null,
      lang_tokens: { texts: ["水", "。"], isWordList: [1, 0] },
      lang_gloss: ["water", null], lang_phonetics_2: [[["水", "みず"]], null],
    };
    const model = convertAnnotatedEntryToAText({ ...legacy, lang_units: null, lang_phonetics_3: null });
    assert.deepEqual(convertAnnotatedTokensToAEntry(model), legacy);
    const units = convertAnnotatedTokensToAEntry(model, "units");
    assert.deepEqual(units.lang_units, { glosses: legacy.lang_gloss });
    assert.deepEqual(units.lang_phonetics_3, legacy.lang_phonetics_2);
    assert.deepEqual(convertAnnotatedEntryToAText(units, "units"), model);
    assert.equal(typeof GlossEmoji, "function");
    assert.equal(prepareGlossEmoji("🧭⬆️", { monochrome: true })[1].text, "🡹");
    assert.match(renderGlossEmojiHTML("⬆️"), /heavy-barb-arrow/);
  `], { cwd: consumer, stdio: "inherit" });
  execFileSync(process.execPath, ["--input-type=module", "-e", 'await import("lingop/utils/string"); await import("lingop/stroke-order"); await import("lingop/content/lingodex"); const images = await import("lingop/images"); if (typeof images.createImageClient !== "function") throw new Error("Missing image client export");'], { cwd: consumer, stdio: "inherit" });
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { registerHooks } from "node:module";
    registerHooks({
      resolve(specifier, context, nextResolve) {
        assert.doesNotMatch(specifier, /(?:lingo-data-client\\.js$|^(?:wink-lemmatizer|phonemizer|html2canvas)$)/,
          "Standalone sign-in should load without language or rendering dependencies");
        return nextResolve(specifier, context);
      },
    });
    const { CampLingoAuthForm } = await import("lingop/ui/next/camp-lingo-auth-form");
    assert.equal(typeof CampLingoAuthForm, "function");
  `], { cwd: consumer, stdio: "inherit" });
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { registerHooks } from "node:module";
    registerHooks({
      resolve(specifier, context, nextResolve) {
        assert.doesNotMatch(specifier, /^wink-lemmatizer$/, "Standalone speech should load without the English lemmatizer");
        return nextResolve(specifier, context);
      },
    });
    const speech = await import("lingop/ui/next/speech-synth-tts");
    assert.equal(typeof speech.speak, "function");
    assert.equal(typeof speech.getActiveVoiceForLang, "function");
  `], { cwd: consumer, stdio: "inherit" });
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { localStrokeDataProvider } from "lingop/stroke-order";
    // Exercise the browser loader against the static modules in the installed tarball.
    const moduleURL = new URL("./browser-provider.js", import.meta.resolve("lingop/stroke-order"));
    const { localStrokeDataProvider: webProvider } = await import(moduleURL);
    for (const [character, language] of [["字", "ja"], ["あ", "ja"], ["我", "zh-TW"], ["喫", "cmn-hant"], ["嚟", "yue"]]) {
      const options = { centrelines: true };
      const expected = await localStrokeDataProvider.get(character, language, options);
      assert.ok(expected?.strokes.length);
      assert.deepEqual(await webProvider.get(character, language, options), expected);
    }
  `], { cwd: consumer, stdio: "inherit" });
  console.log("Prebuilt package installation, exports, and updater smoke checks passed.");
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
