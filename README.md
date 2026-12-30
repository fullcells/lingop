# lingop (⚠️ Internal Package Only - Not Ready for Unapproved Apps Yet)

Shared TypeScript code for Lingo projects.

This codebase is intended to be used from both web apps, such as Next.js TypeScript apps, and native apps, such as React Native TypeScript apps.

## Images

`lingop/images` provides public reads of `image_sets` and `image_files`, S3 URLs,
and admin requests to Lingoprocessor. It has no UI dependencies. The Supabase
client belongs to the consumer; credentials for S3, OpenAI and database writes
stay in Lingoprocessor.

```ts
import { createImageClient, createImageFileId, getImageFileURL, ImageRequestError } from "lingop/images";

const images = createImageClient({
  supabaseClient,
  backendTarget: "production", // existing Replit host; or "staging" / "gcloud-run"
});
const sets = await images.findWordImageSets("yue", ["貓", "狗"]);
const files = await images.getImageFiles(sets.map(set => set.id));
const urls = files.map(getImageFileURL);
const search = await images.searchImageFiles({
  artist: "Change C.C.", service: "pexels", offset: 0, limit: 50,
});
// Also available: getImageSets(ids), getImageFile(id), and literal prompt search:
// searchImageFiles({ prompt: "watercolour", imageSetId: "optional-set-id" }).
// File reads exclude is_archived=true by default. Admin review can opt in:
// getImageFiles(ids, { includeArchived: true }), getImageFile(id, { includeArchived: true }),
// searchImageFiles({ includeArchived: true }). Archives retain their original image_set_id.
```

Word lookups use exact `{type: "word", lang, word}` reference fields, returning
all matching sets (including distinct senses). LingoDex can keep storing its
set IDs directly. Reads batch IDs/words and paginate past the database row cap.
Batch and ID reads cache for 30 seconds per client; mutations and `clearCache()`
invalidate them. Search returns `{files, count}` with explicit pagination.

```ts
const auth = { accessToken: session.access_token }; // signed-in superadmin
const setId = crypto.randomUUID();
await images.createImageSet({
  id: setId, ref: { type: "word", lang: "yue", word: "貓" },
}, auth);

// Original filename stays in metadata; original bytes go to <id>/original.ext.
await images.uploadImageFile({
  file_id: createImageFileId(), image_set_id: setId,
  file, filename: file.name, is_ai: false,
  attribution: { artist: "Change C.C.", service: "pexels" },
}, auth);

// Keep this UUID in UI state/storage BEFORE sending; reuse it for recovery.
const fileId = createImageFileId();
try {
  const generated = await images.generateImage({
    file_id: fileId, image_set_id: setId,
    attribution: { artist: "Watercolour animal illustrator" },
    prompt: "A watercolour illustration of a cat on a plain background",
    model: "gpt-image-2.5-sunburst", quality: "high",
    size: "1024x1024", output_format: "png",
  }, auth);
  console.log(getImageFileURL(generated));
} catch (error) {
  if (!(error instanceof ImageRequestError) || !error.uncertain) throw error;
  const recovery = await images.recoverImage(fileId, auth);
  // complete: use recovery.file; pending: check again after a short delay.
  // uncertain: require an explicit choice before starting a new paid generation.
  // not_found: no operation/result was found at the time of checking.
  // expired: the old ID cannot start generation; only an intentional new attempt
  // should allocate a new ID.
}
```

Uploads accept PNG, JPEG, WebP and GIF up to 10 MiB, with a matching extension.
`uploadImage` accepts raw base64 for environments without a `Blob` implementation.
Both require `is_ai` and an attribution object with a nonblank `artist`; uploads
may include existing `ai_meta`. Generated images set `is_ai: true` and attribution
`service: "openai"`. No compression or resizing occurs.

Generation is one long HTTP request. The client consumes backend keep-alive
messages and waits up to 285 seconds by default; request options also accept
`signal`, `timeoutMs`, and `backendTarget`. Aborting the client does not cancel
provider billing or guarantee the backend stopped. No automatic retry starts
another generation. Reusing a file ID with changed inputs is rejected; a new
intentional variant needs a new UUID. `recoverImage` never generates and can
finish saving metadata for an image already uploaded to S3.

Upload/generation accepts optional `is_archived` (default
false); admin candidates can start archived with `is_archived: true`. Recovery
returns completed files even if archived and never generates another image.
Archiving is a display/lookup filter, not an access-control boundary.

Use `createImageFileId()` for upload/generation IDs (UUIDv7), not
`crypto.randomUUID()` (UUIDv4). New requests must start within 24 hours of ID
creation, allowing five minutes of future clock skew. Existing operations can
still be recovered afterwards. The timestamp remains part of the ID, preventing
expired requests from being replayed after their temporary tracking is purged.
Image-set IDs remain arbitrary nonblank strings.

S3 paths are `images/camplingo/<file_id>/original.<extension>`, with a lowercase
extension derived from `filename`. JPG, JPEG, PNG, WebP and GIF remain distinct
formats; the UUID doesn't dictate a format. `image_tmp_operations` is private
backend state, removed atomically when the final `image_files` row is saved.
The current Camp Lingo daily maintenance reconciles/purges unfinished operations
after seven days. There are no S3 request/result JSON files.

`ai_meta` preserves the prompt, requested/returned model and settings, provider
request ID, elapsed time and full raw `usage` including token breakdowns when
provided. Missing usage is `null`, not zero. Cost estimates must apply the rates
for that model/date to the individual usage categories. All image metadata is
public under the tables' read policies.

## Sign-language data

`lingop/sign-language` exposes the shared SignWords language names, available
gloss languages, and directional supplementary-lexicon relationships used by
SignWriting products:

```ts
import {
  GLOSS_LANGUAGE_NAMES,
  SIGN_LANGUAGE_GLOSS_LANGUAGES,
  SIGN_LANGUAGE_NAMES,
  SIGN_LANGUAGE_SUPPLEMENTARY_LEXICON_SOURCES,
} from "lingop/sign-language";
```

Formal SignWriting (`fsw`) remains a searchable notation rather than a gloss
language, so consumers should add it as a product-specific search option.

## Local stroke-order data

`lingop/stroke-order` exposes a unified provider for Japanese Kanji and Kana
and Traditional Chinese characters. WordDetails uses the same provider for its
**Strokes** tab. Lingop ships all data in lazy code-point buckets. Native and
Node consumers can load the data offline.

The Next.js stroke view loads the buckets it needs from the app's own static
assets. Next.js generates their URLs during compilation, including any
configured base path. Deploy the complete Next.js static directory as usual.
Node and React Native use local module imports for the same packaged data.

The build-time source priority is:

- Japanese Kanji: KanjiVG, then AnimCJK.
- Japanese Kana: AnimCJK.
- Traditional Chinese: Make Me a Hanzi / Hanzi Writer Data, then AnimCJK.
- Cantonese (`yue` and `zh-HK`): the Traditional Chinese sources above, then
  a bundled GlyphWiki/KAGE supplement for common gaps. Its writing order is
  derived component by component from AnimCJK zh-Hant / Make Me a Hanzi
  reference order and checked against CNS11643/Rime stroke-type sequences.

AnimCJK draws some looped kana strokes (あ, ぬ, ね, の, る…) as two or three
shapes so overlapping parts can be layered in order. The data keeps every
shape; `StrokeCharacterData.continuations` marks the shapes that continue the
previous stroke, and `getPenStrokes(data)` groups them into the strokes a
learner writes. Both WordDetails renderers show one step per pen stroke.

### Stroke views

`StrokeOrderView` (web and React Native) offers five views of each character,
chosen with a picker above the characters:

- **Steps** (default): one image per stroke, as before.
- **Numbers**: the whole character with a numbered badge at each stroke start.
- **Arrows**: a faded character with a smooth arrow along each stroke.
- **Colors**: strokes and badges coloured from blue (first) to red (last).
- **Animated**: the character draws itself stroke by stroke, with Replay. It
  honours `prefers-reduced-motion` on the web and Reduce Motion on native.

The web view remembers the user's choice in browser storage.

Single-image views draw from stroke centrelines, which load lazily in separate
buckets only when such a view is selected:
`provider.get(character, lang, { centrelines: true })`. Label placement,
arrows, colours and animation timing come from the platform-neutral
`getStrokeFigure(data)`, which is cached per character and size, so both
renderers draw the same layout. Labels stay a fixed on-screen size and may sit
in a margin around the character with a leader line to the stroke start.

Run `npm run generate:stroke-data` after changing source package versions.
Maintainers can refresh the pinned Cantonese supplement with
`npm run update:stroke-data:cantonese`; this networked conversion is not part
of normal builds or runtime loading. It keeps the GlyphWiki versions recorded in
the committed data unless `LINGOP_STROKE_GLYPHS=latest` is set. The order
derivation is tested offline with `npm run test:stroke-data:cantonese`, and the
centreline helpers with `npm run test:stroke-data:centrelines`.
Generated TypeScript is intentionally ignored by Git and recreated before
build, typecheck, and test. See `THIRD_PARTY_NOTICES.md` and `licenses/` for
the required source attribution and redistribution terms.

## Shared Learning Content

Lingop is the source of truth for the static LingoDex and classic CL Learn CEFR datasets. Import the specific dataset subpath so consumers only bundle the content they need:

```ts
import { LingoDexData } from "lingop/content/lingodex";
import { cefrConcepts } from "lingop/content/cl-learn-cefr";
```

`lingop/content` also exposes the datasets as the non-colliding `lingoDex` and `clLearnCEFR` namespaces. Runtime-neutral string helpers such as `ilike` and `toCleanFilename` are available from `lingop/utils/string` without importing the broader core or UI surfaces.

Starting in 0.7.976, each nonempty LingoDex image slot (`i1` through `i5`)
contains a serialized `image_sets.ref`, such as
`{"type":"lingodex","key":"cheap house"}`. Resolve the complete ref in Supabase,
select an active `image_files` row for the set, and pass it to `getImageFileURL`
from `lingop/images`. An empty variant slot can use `i1`. Consumers upgrading
from 0.7.975 or earlier must replace filename-based URL construction.
The `LingoDexImgFolderURL` export was removed in 0.7.976.

## OAT: Build-Time UI Localization

OAT is separate from `LingoDataClient` and has a different lifecycle:

- **OAT is build-time plus lightweight runtime lookup.** Consumers run `oat-preflight` before development/build to scan `OAT(...)`, `OAT2(...)`, and `getStaticFocusLangAText(...)` calls and generate the application's translation and annotation assets. The React provider then loads and looks up those generated assets.
- **`LingoDataClient` is live application data.** It is a long-lived runtime/session client for live localization, annotation, Supabase, caching, and authenticated operations.

### Consumer setup

Create an `oat.config.ts` in the consumer's project root:

```ts
import { defineOATConfig } from "lingop/oat/build";

export default defineOATConfig({
  scanDirs: ["components", "pages", "contexts"],
  guiLangsByScope,
  focusLangsByScope,
  allGuiLangs,
  allFocusLangs,
  generatedAssetsRoot: "public",
});
```

OAT owns the relative `i18n/oat` and `i18n/static-a8ns` layout beneath `generatedAssetsRoot`, and uses English as its source language.

Make the override key available to the build environment, and include the compiled CLI in the consumer workflow:

```json
{
  "scripts": {
    "oat-preflight": "oat-preflight",
    "predev": "npm run oat-preflight",
    "prebuild": "npm run oat-preflight"
  }
}
```

`oat-preflight` loads the consumer's `.env`, reads `H_PERSONAL_OVERRIDE_KEY`, loads the root `oat.config.ts`, generates translations, then generates static annotations. The legacy `_H_PERSONAL_OVERRIDE_KEY` name remains supported during migration. Variables already supplied by the process environment are preserved.

OAT and Prebake use Lingop's shared backend selection. Production is the default; set `LINGOP_USE_STAGING_BACKEND=true` for both build CLIs to use Lingop's staging backend.

Lingop developers write normal `OAT("source text")`, `OAT2("source text")`, and `getStaticFocusLangAText("source text")` calls directly in shared components. Lingop's build scans those calls and generates `lingopOATSourceData`; the packaged `oat-preflight` inherently combines it with the consumer's locally scanned calls. Consumers do not maintain a separate string list or configure shared source data.

Each preflight parses each consumer source file once and shares the collected
texts between translation and annotation preparation. Every invocation reads
the source again, so edits are picked up without a scan-cache invalidation step.
OAT and Prebake stage annotation files until every requested language passes validation. An incomplete batch, preview or failed request leaves previous annotation files in place. The next run retries an unfinished refresh. Normal incremental runs reuse verified entries. Each final file rename is atomic. Translation files and V3 enrichment checkpoints have their own lifecycle.

At runtime, import `OATDataProvider` and `useOAT` from `lingop/oat/react`. The provider receives `guiLang` and `focusLang` read-only plus consumer-provided `loadTranslations` and `loadStaticAnnotations` functions. Web consumers can load the generated files with `fetch`; React Native consumers can use an asset manifest or another native-compatible loader.

## Prebake: Build-Time Content Translations and Annotations

Prebake complements OAT but has a narrower job. OAT discovers literal UI calls in source code; Prebake reads the public word-list data and generates translations for word-list titles plus annotations for localized word-list words. It preserves OmniAccess's `i18n/var/translations/t.{source}-to-{target}.json` and `i18n/var/annotations/a.{lang}.json` layout.

### Build setup

Create `prebake.config.ts` in the consumer project root:

```ts
import { definePrebakeConfig } from "lingop/prebake/build";

export default definePrebakeConfig({
  generatedAssetsRoot: "public",
  translationRootListTitle: "_public",
  allLangs,
  guiLangs,
});
```

Add the CLI to predevelopment and prebuild workflows:

```json
{
  "scripts": {
    "prebake-preflight": "prebake-preflight",
    "predev": "npm run prebake-preflight",
    "prebuild": "npm run prebake-preflight"
  }
}
```

`prebake-preflight` loads the consumer's `.env`. It reads the public word-list tables directly using `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY`), so consumers do not construct or inject a Supabase client and no user authentication is involved. `H_PERSONAL_OVERRIDE_KEY` remains required for the backend translation and annotation generation calls; the legacy `_H_PERSONAL_OVERRIDE_KEY` name is also accepted. Variables already supplied by the process environment are preserved.

Translations fully refresh every three days. Annotations fully refresh every seven days and whenever translations receive a full refresh; otherwise both stages generate only missing values. Annotation requests retain OmniAccess's batches of ten and reset each language's backend core-word cache before generation.

Do not run annotation prebaking in `prestart`: full annotation refreshes during production server startup caused live-server crashes in OmniAccess. Keep generation in `predev` and `prebuild`.

### Runtime setup

The React provider mirrors OmniAccess's translation-only context. Browsers load generated files from `public/i18n/var/translations`. Server rendering avoids relative asset requests; consumers that need translated SSR output can pass `initialTranslationsByLangPair`.

```tsx
import { PrebakedDataProvider, usePrebaked } from "lingop/prebake/react";

<PrebakedDataProvider>
  <App />
</PrebakedDataProvider>;

function ContentLabel() {
  const { PrebakedT9n } = usePrebaked();
  const label = PrebakedT9n("Animals", "en", "es");
  // `label` is "…" while its language-pair asset loads; a missing translation
  // falls back to the source text once the asset has loaded.
}
```

## Shared Lingop client data in React

`LingopClientDataProvider` creates one `LingoDataClient` for its React subtree.
Configure the consumer's existing platform-configured Supabase client, backend
choice, and optional cloud-voice access profile once; compatible Lingop UI
components then share that configuration and the client's in-memory caches.
The consumer still owns entitlement/account policy—Lingop does not infer it
from a host or route.

```tsx
import {
  LingopClientDataProvider,
  useLingopClientData,
  useSupabaseSignedInStatus,
} from "lingop/react";

<LingopClientDataProvider
  supabaseClient={supabaseClient}
  useStagingBackend={process.env.NODE_ENV === "development"}
  apiVoiceAccessProfile="ONE_PER_LANG"
>
  <App />
</LingopClientDataProvider>;

function Example() {
  const { lingopClient } = useLingopClientData();
  const { signedInStatus, userEmail, enabledSubProd } = useSupabaseSignedInStatus();
  // The same client and account state are available to web and native components.
}
```

`AnnotatedTextView`, `CampLingoAuthForm`, `UserWordStreaksDataProvider`, and `useSupabaseSignedInStatus()` use the provider when present. Their explicit Supabase-client inputs remain temporarily available for migration or intentional overrides. Non-React APIs, including `speechSynthTTS`, cannot read React context and retain explicit client options.

`lingop/react` works with Next.js and React Native and imports no UI renderer,
CSS, browser speech, or Expo modules. Its `"use client"` directive preserves the
Next.js client boundary; native React can use the same exports. Existing
`lingop/ui/next` provider and account-hook imports remain compatibility exports
of this implementation, so mixing the two paths does not create separate contexts.
The client remains stable when only `apiVoiceAccessProfile` changes; replacing
the Supabase client or backend environment creates a new client and caches.

The host creates its Supabase client and owns platform-specific auth persistence,
auto-refresh lifecycle, and sign-in redirects. Pass that client to the provider
on either platform. No browser globals or native storage modules are configured
by this entry point. Native Lingop views that accept `lingopClient` as a prop can
receive it from `useLingopClientData()`; their existing prop APIs are unchanged.
`useSupabaseSignedInStatus()` uses the provider by default, accepts an explicit
Supabase client for standalone auth state, and accepts `null` to disable auth.
Its subscription fields use the provider's client only when no override is passed.

## Web speech and word details

`subscribeToSpeechPlayback(listener)` from `lingop/ui/next` returns an unsubscribe
function. It reports `requested` and the first `started` for each tagged playback,
including playback that spans several languages. Events contain the language,
surface and optional source and target languages. They exclude the text.
`BiTextView` tags examples and translations. Word references use the `word`
surface. Set `playbackSource: { surface: "annotation" }` on `speak` for a passage.
Apps decide how to handle events.

For localized character meanings, pass a `HancharGloss` component to
`LingopClientDataProvider`. Web word details pass it `{ literal, enGloss }` for
each component, including nested parts. The default displays the English gloss.
The client reads two levels of components and readings per request and follows
deeper branches as needed.

## Images in web word details

`L10nWordDetailContent` automatically shows a compact, horizontally scrollable
image strip when the exact word and language have non-archived image files.
Images link to their full-size originals; photographs retain their saved credits
and license links. Empty sets, unavailable images, and read failures leave no
placeholder. The image lookup runs only while details are mounted, independently
of annotation loading, using the provider's existing Supabase client.

The existing image client caches reads for 30 seconds and deduplicates concurrent
requests, including across popover reopenings. No image generation, translation,
extra annotation, or whole-list image preparation is performed. This applies to
the Next.js/web detail component; native word details are unchanged.

## Shared user language-display preferences

`UserLingoPrefsDataProvider` persists the browser user's spelling, main-text,
gloss, reading-guide, and non-core display preferences. It must be rendered
within `OATDataProvider` because its spelling-system labels are localized.
Consumers retain ownership of route/site defaults and pass only the resolved
defaults plus the optional current focus language:

```tsx
import {
  UserLingoPrefsDataProvider,
  type UserLingoPrefsDefaults,
} from "lingop/ui/next";

const defaultPrefs: Partial<UserLingoPrefsDefaults> = {
  prefShowGlossEmoji: "NEVER",
  prefShowGlossText: "ON_HINT",
};

<UserLingoPrefsDataProvider
  defaultPrefs={defaultPrefs}
  focusLang={focusLang}
>
  <App />
</UserLingoPrefsDataProvider>;
```

`AnnotatedTextView` uses these preferences when the provider is present.
Explicit `showSpelling`, `showMainText`, `showGlossText`, `showGlossEmoji`,
`showLocalMainTextReadingGuide`, and `localShouldFadeNonCoreWords` props take
precedence for an individual view.
Without the provider, its existing standalone defaults remain unchanged.

The corresponding shared phonetic-part formatter can be used by Lingop or
consumer-owned annotated-text views:

```ts
import {
  getSpellingContent,
  SpellingSystem,
} from "lingop/core/language";

const spelling = await getSpellingContent(
  "en",
  ["cat", "K AE1 T"],
  SpellingSystem.EN_IPA,
  true,
);
// "ˈkæt"
```

`getMainScriptReadingGuidePart(lang, text)` provides the same locally generated
Sinhala, Greek, Korean, Egyptian Arabic, and Toki Pona reading guides used
by `AnnotatedTextView` when backend phonetics are unavailable.

For Thai (`th`), pass `focusLang="th"` to `UserLingoPrefsDataProvider`.
The reading guide starts off, independently of the spelling display and other
scripts. Supply aligned `phoneticToken: [[text, reading]]` values from
Lingoprocessor and set `containsPhonetics` when readings are present. Missing
readings stay blank. The main-script helpers return null for Thai. To render
an explicitly selected guide outside the provider, use
`showLocalMainTextReadingGuide={true}`. For offline place names and UI labels,
`annotateOfflineLabel` uses a frozen export of reviewed readings from
Lingoprocessor. No Thai dictionaries or pronunciation rules run in the browser.

For Modern Greek (`el`), the main-text reading guide uses Latin letters and
retains written stress. It handles context such as Ευρώπη → Evrópi and
Αυστρία → Afstría. It does not infer missing stress or provide IPA.
Pass `focusLang="el"` to `UserLingoPrefsDataProvider` for the default-off
Greek preference, stored separately from other scripts. Explicit overrides
still take precedence.

`annotateOfflineLabel` no longer supplies game-specific IPA. Previously
supported IPA languages retain the text and word boundaries with null
phonetics. For Greek, enable the local reading guide on `AnnotatedTextView`
or use the main-script helpers directly.

`getMainScriptReadingGuideToken(lang, text)` returns those guides in the full
`PhoneticToken` shape consumed by annotated-text renderers. Korean readings are
aligned per grapheme (for example, `선생님` becomes `선/seon`, `생/saeng`,
`님/nim`); the other local guides remain a single whole-token part.

Korean local guides use lazily loaded `koroman@1.0.16`. The entire Hangul token
is converted before splitting its pronunciation into syllables, preserving
contextual changes: `국물` → `국/gung`, `물/mul`; `같이` → `같/ga`, `이/chi`.
Lingop also handles final ㅅ before 하-/해-. For example, `깨끗하다` reads
`깨/kkae`, `끗/kkeu`, `하/ta`, `다/da`.
A final consonant can move to the next onset, as in `음악` → `음/eu`, `악/mak`.
For boundaries that depend on the word, the reader uses compact hints compiled
from the Korean Basic Dictionary. For example, `동영상` gains an n, and `필요`
has a single r. Matching lexemes carry these decisions into compounds and
inflected forms. Generation and attribution are documented in THIRD_PARTY_NOTICES.md.
The guides follow Koroman’s romanization conventions.
NFC normalization and edge `‿` markers are preserved. Mixed-script tokens or
unrecognized intermediate structures receive a whole-token guide instead of
speculative alignment. Joined syllable guides must equal the full conversion.
The version is pinned because alignment uses Koroman's intermediate jamo
representation; upgrade it together with the Korean alignment regression tests.
Mutable custom dictionaries are disabled to keep the local output deterministic.
Backend-provided phonetics still take precedence over these local fallbacks.

## One settings dialog for multiple features

Mount `SettingsProvider` inside the existing `LingopClientDataProvider`,
`OATDataProvider` and `UserLingoPrefsDataProvider`. The app supplies its
accessible dialog or sheet. Lingop mounts one `SettingsVoicesNAnnotationsUI`
when opened, so hidden settings do no voice or preview work.

```tsx
import { SettingsProvider, useOpenSettings } from "lingop/ui/next";
import "lingop/ui/next/settings-voices-n-annotations.css";

function Toolbar() {
  const open = useOpenSettings();
  const openPractice = useOpenSettings("practice");
  return <>
    <button onClick={open}>Settings</button>
    <button onClick={openPractice}>Practice settings</button>
  </>;
}

<SettingsProvider guiLang={guiLang} focusLang={focusLang}
  customPages={{
    practice: {
      section: "Exercises", icon: "✏️", title: "Practice settings",
      render: goBack => <PracticeOptions onDone={goBack} />,
    },
  }}
  renderDialog={({ open, onOpenChange, children }) => (
    <AppDialog title="Settings" open={open} onOpenChange={onOpenChange}>
      {children}
    </AppDialog>
  )}>
  <Toolbar />
  <App />
</SettingsProvider>;
```

`AppDialog` and `PracticeOptions` are app components. Localize the supplied
labels in the app. The same `customPages` works directly on
`SettingsVoicesNAnnotationsUI` for a dedicated settings screen. Set `section`
to add a navigation row before Audio and optionally supply `overview` for
extra controls beneath it. Omit `section` when creating the link yourself with
`overviewContent={pageLink => ...}`. Back returns to the overview. A missing
page also opens the overview.

## Focus calendar in Next.js

Import `lingop/ui/next/calendar.css` and render `<FocusCalendar guiLang="en" focusLang="ja" />`
from `lingop/ui/next/calendar` inside `OATDataProvider` and `UserLingoPrefsDataProvider`.
Pass the same language codes to the providers. With no focus language, the clock
uses the GUI language. Tapping the calendar icon opens the presentation. The
time, date, weekday and translated title each speak independently.

For a shared settings page, call `useFocusCalendar` once in the component that
registers your app's settings. Use the providers and app dialog described above.

```tsx
"use client";

import { SettingsProvider, type SettingsProviderProps } from "lingop/ui/next";
import { useFocusCalendar, type FocusCalendarProps } from "lingop/ui/next/calendar";
import "lingop/ui/next/settings-voices-n-annotations.css";
import "lingop/ui/next/calendar.css";

function Header({ renderDialog, guiLang, focusLang }: FocusCalendarProps & Pick<SettingsProviderProps, "renderDialog">) {
  const { calendar, settingsPage } = useFocusCalendar({ guiLang, focusLang });
  return (
    <SettingsProvider guiLang={guiLang} focusLang={focusLang || guiLang}
      customPages={{ calendar: settingsPage }} renderDialog={renderDialog}>
      <header>{calendar}</header>
    </SettingsProvider>
  );
}
```

The quick controls and the registered page share one set of preferences.
The **Voice & pronunciation** shortcut appears when a `SettingsProvider`
is present. Keep the host settings dialog above the clock and popover
(default layers 1300 and 1301, adjustable with `--lingop-calendar-z-index` on
the document root). The optional `storageKey` defaults to `lingop.calendar`.
The `speech` option accepts `SpeechPlaybackOptions` and honors the app's voice
access policy. A standalone clock can use browser speech without a backend.

The clock uses local time after hydration. The dialog loads on demand, and
minute changes reuse the current day's readings. For custom renderers,
`lingop/calendar` provides `createCalendarFormatter`, `calendarDefaults`,
`getCalendarGuides`, `getCalendarTitleGuide` and `calendarCapabilities`.
`calendarWordLanguages` lists languages with dates and times in words.
Check `calendarCapabilities(lang).guides` separately before offering phonetic
guides. Vietnamese uses its regular spelling and tone marks in both clock
formats. Languages outside this list retain the numeric display and speech controls.
`calendarTranslations` contains reviewed calendar labels. OAT preflight
discovers the shared labels and the annotated title automatically.

The vocabulary in `src/calendar/pronunciations.ts` loads on demand. English
entries use Lingop ARPAbet. Filipino, Galician and Hausa use broad phonetic
transcriptions. Other entries started with eSpeak NG word transcriptions
from `@echogarden/espeak-ng-emscripten` 0.3.5 with separators and stress
markers removed and some language-specific corrections. These readings
approximate connected speech and dialects. Thai terms in
`src/calendar/words/thaiGuide.ts` use Lingoprocessor's Thai reading guide.
Supply readings for new terms and run `npx vitest run src/calendar` to check
vocabulary and alignment in digital and written forms.

## Camp Lingo Auth Form in Next.js

`CampLingoAuthForm` is the shared Camp Lingo browser login/signup UI. It owns the common Camp Lingo branding and labels, email/password flows, Google Identity Services integration, and forgot-password destination. It uses basic DOM elements and stable class names so consumers can override its appearance without taking on a UI-framework dependency.

Use `lingop/ui/next/camp-lingo-auth-form` for sign-in pages that load the form on its own. It keeps unrelated Lingop UI out of the login bundle. Wrap the form in `OATDataProvider` and supply the current GUI language. Pass your browser Supabase client directly for a standalone form. In apps already using `LingopClientDataProvider`, the form can share its client.

```tsx
import {
  CampLingoAuthForm,
  CampLingoAuthFormMode,
} from "lingop/ui/next/camp-lingo-auth-form";
import "lingop/ui/next/camp-lingo-auth-form.css";

<CampLingoAuthForm
  guiLang={guiLang}
  supabaseClient={browserClient}
  initialMode={CampLingoAuthFormMode.LOG_IN}
  onSuccessfulAuth={(mode) => handleSuccessfulAuth(mode)}
/>;
```

The form calls `onSuccessfulAuth` only after Supabase returns a session. Keep the form mounted until then. On success it stays busy while the consumer navigates or unmounts it. A signup without a session stays in the same dialog for email verification. A password login that returns `email_not_confirmed` also opens this screen and offers to send a code on request. Verification continues the original action using the original form mode. Consumers should leave confirmation messaging, resend and verification to Lingop.

Use [the confirmation email](docs/auth/confirm-signup.html) for the Supabase **Confirm signup** template with the subject **Verify your Camp Lingo email**. It needs the plain `{{ .Token }}` value. The form accepts 6–10 digits and preserves leading zeros. Check delivery in a capture inbox before activation. Keep Google, password recovery and address-change settings separate. Deploy compatible clients before enabling confirmation on a shared project.

For separate login and signup routes, pass `modeSwitchHref` with the appropriate return destination. For an embedded form, omit the link to switch modes in place. `onGoogleRedirect` lets a consumer keep an existing OAuth redirect instead of the default Google Identity Services button. A redirect alone does not complete sign-in.

The stylesheet provides the default Camp Lingo appearance. Consumers can override the `lingop-camp-lingo-auth-form*` classes or pass an additional root `className`.

## Word Lists V3 selector and view in Next.js

`WordListsSelectorV3` and `WordListViewV3` use plain React and CSS. Consumers
supply a Word Lists V3 tree already filtered for their public/staging root and
language pair, its metadata, and any saved title glosses. Both use
`LingopClientDataProvider` and `UserWordStreaksDataProvider`; the detail view
also uses `OATDataProvider`. Neither requires `PrebakedDataProvider`.

```tsx
import { WordListsSelectorV3, WordListViewV3 } from "lingop/ui/next";
import "lingop/ui/next/word-lists-selector.css";
import "lingop/ui/next/word-list-view.css";

<WordListsSelectorV3
  tree={tree}
  metadata={metadata}
  titleGlosses={titleGlosses}
  guiLang={guiLang}
  focusLang={focusLang}
  onSelect={({ id }) => openSession(id)}
  onDetails={(id) => openDetails(id)}
  secondaryAction={{
    icon: <CustomActionIcon />,
    label: ({ title }) => `Practice ${title}`,
    onSelect: ({ id }) => openPractice(id),
  }}
/>;

<WordListViewV3
  tree={selectedTree}
  metadata={metadata}
  titleGlosses={titleGlosses}
  guiLang={guiLang}
  focusLang={focusLang}
/>;
```

`secondaryAction` is optional and appears beside level-one branch headings.
Supply icon content (not a button), a localized per-list accessible label, and
an action callback. Lingop renders a separate keyboard-accessible button; the
heading keeps calling `onSelect`. Cards and deeper lists retain their existing
controls. The secondary action has no built-in lesson or review semantics.

The detail view renders each list's own words with `WordChipsArrayView` and
provides list streak actions. Its aggregate stylesheet includes word-chip and
word-details styles. Consumers can override the isolated
`lingop-word-list-view*` classes or retain their own word-card renderer.

## Install

Use the prebuilt package attached to a [GitHub Release](https://github.com/fullcells/lingop/releases).
For the first install or migration from a Git dependency:

```sh
npm install https://github.com/fullcells/lingop/releases/download/v0.7.953/lingop-0.7.953.tgz
```

Replace both version numbers when selecting a different release. These are public
downloads; consumers do not need a GitHub account, token, or registry configuration.
The archive includes compiled JavaScript, declarations, fonts, and stroke data.
It does not compile lingop or install its build-time dependencies on the consumer.

Add this to the consumer's existing `package.json` scripts:

```json
"update:lingop": "lingop-update"
```

```sh
npm run update:lingop                 # Latest stable GitHub Release
npm run update:lingop -- --check       # Show latest release without changing files
npm run update:lingop -- 0.7.953       # Select a specific version, including rollback

# pnpm consumers use the same update:lingop script:
pnpm update:lingop
pnpm update:lingop --check
pnpm update:lingop 0.7.953
```

The updater ships inside lingop and updates along with it. Run it from the
consumer's package directory. It preserves whether lingop is a production,
development, or optional dependency and saves a version-specific archive URL.
The updater recognizes npm and pnpm from `packageManager` and the invoking CLI,
falling back to the local lockfile when invoked directly (npm if neither exists).
Conflicting declared and active managers are rejected before installing.
Commit `package.json` and the matching lockfile (`package-lock.json` or
`pnpm-lock.yaml`) together. Regular installs and deployments continue to use
`npm ci` or `pnpm install --frozen-lockfile`; do not run the updater automatically
during builds. `npm update lingop` does not discover new versions of an archive URL.
Release discovery uses GitHub's anonymous API (60 requests/hour per public IP);
normal installs of an already pinned URL do not perform this lookup.

Migration is per consumer: existing `github:fullcells/lingop` dependencies and
their source-build `prepare` hook remain supported. Imports do not change.

## Release a New Version

1. Update the version in `package.json` and `package-lock.json` (for example,
   `npm version patch --no-git-tag-version --ignore-scripts`). The patch
   number runs from 0 to 999 (at most three digits); once it would pass 999,
   bump the minor version instead (`npm version minor …`, for example
   0.8.999 → 0.9.0). Write versions without leading zeros (0.9.0, not
   0.9.000): npm treats zero-padded versions as invalid. 0.7.1000 was
   republished unchanged as 0.8.0 for this reason; use 0.8.0 or later.
2. Commit and push the source changes, then push a matching `vX.Y.Z` tag.
3. The **Release prebuilt lingop** GitHub Actions workflow builds, tests, packages,
   verifies a clean installation, and publishes `lingop-X.Y.Z.tgz` on the release.

For example, after committing and pushing version `0.7.953`:

```sh
git tag -a v0.7.953 -m "Release v0.7.953"
git push origin v0.7.953
```

The workflow can also be run manually against an existing version tag. GitHub
provides its publishing token automatically; no personal token or npm registry
account is required. A version is available to archive consumers only after the
workflow succeeds. Do not delete old release assets or replace a published
version: pinned consumer builds depend on those exact archives. Publish a new
version for fixes. The workflow deliberately fails if the release already exists.

Local release checks:

```sh
npm run test:release
npm run release:pack
npm run release:smoke
```

`release:pack` builds once and creates the archive under ignored `releases/`.
Only the archive's manifest omits build scripts and development dependencies;
the source manifest retains them for Git consumers. GitHub's automatic source
ZIP/tar downloads are not substitutes for the prebuilt `.tgz` asset.

## Shared emoji glosses

Use `GlossEmoji` for saved clues and `AnnotatedTextView` for annotated words.
The web view skips emoji requests when `showGlossEmoji` is `"NEVER"`, even with
Word help enabled. The English morphology module has its own side-effect-free
package scope so bundlers can defer its lexicon until the first lookup.

Both render the same glyphs. The standalone component does not need a provider or a lookup.

```tsx
import { GlossEmoji } from "lingop/ui/next";
import "lingop/ui/next/annotated-text.css";

<GlossEmoji text="🧭⬆️" monochrome colorFont="NOTO" />
```

For standalone HTML, import `renderGlossEmojiHTML` from `lingop/ui` and load
`lingop/ui/gloss-emoji.css` alongside the host's emoji fonts. The annotated
text stylesheet already includes this CSS. Use `--lingop-atv-color-emoji-font-family`
and `--lingop-atv-bw-emoji-font-family` for custom stacks.

Pass the original string with its emoji presentation selectors to
`prepareGlossEmoji(text, options)` from `lingop/ui`. The resulting array keeps
joined emoji and number groups intact. The same options work with standalone
HTML and React. Set `colorFont` to `NOTO`, `APPLE` or `OTHER` for the selected
colour font. The monochrome option uses Noto and applies grayscale only to
glyphs needing colour fallback. An optional `resolveImage(glyph)` can return
a trusted `{ src, alt }` for individual glyphs. Annotated React views accept
`resolveGlossEmojiImage`. The HTML annotation API accepts `glossEmojiOptions`.

```ts
import { prepareGlossEmoji, loadGlossEmojiAssets, measureGlossEmoji, drawGlossEmoji } from "lingop/ui";

const parts = prepareGlossEmoji("🧭⬆️", { monochrome: true });
const fonts = { monoFamily: '"Noto Emoji", sans-serif' };
const images = await loadGlossEmojiAssets(parts, fonts);
const settings = { ...fonts, size: 24, images };
const width = measureGlossEmoji(context, parts, settings);
context.textBaseline = "middle";
drawGlossEmoji(context, parts, width / 2, 12, settings);
```

## Lingo Data Usage

For localization, translation, annotation, word-explicitation, emoji, and SBWords workflows, prefer `createLingoDataClient()` from `lingop/core`.

The client owns its in-memory annotation and translation caches. Runtime-specific dependencies, such as Supabase setup and token access, are dependency-injected by the app.

Create one long-lived `LingoDataClient` per user-facing runtime/session and reuse it across pages, routes, or screens.

Low-level annotation API calls, `callAnnotate_storedForOwner()` remains public and calls backend `/api/annotate`.

## `LingoDataClient` Public API

`createLingoDataClient()` returns a long-lived client instance with these callable methods:

- `supabaseUserID`, `userEmail`, `signedInStatus`, and `enabledSubProd`: current Supabase auth/subscription state derived from the injected Supabase client. `signedInStatus` starts as `null` while auth is loading; `enabledSubProd` starts as `undefined` until the first `users_info.enabled_sub_prod` lookup completes.
- `refreshEnabledSubProd()`: reloads `users_info.enabled_sub_prod` for the current Supabase user and updates `enabledSubProd`.
- `fetchLocalization({ l10n_lang, sourceContent, isPublic?, retryAfterFailure? })`: returns the newest localization for a source-content record, using the client cache first and generating/fetching as needed. Results, including failures, are cached for the runtime by default; pass `retryAfterFailure: true` to fetch again on the next call after a null or rejected result (for example a failed public phrase request). `invalidateFetchLocalizationCache` (from `lingop/core`) clears one entry for a manual retry.
- `createTransientTranslation({ sourceLang, sourceText, targetLang })`: creates and session-caches a reference-less Oral-to-Oral translation through the limited-anonymous backend. A server HTTP 413 rejects with `TranslationInputTooLongError` (code `TRANSLATION_INPUT_TOO_LONG`) without reading the response body. Retry is supported.
- `createOralToSignedTranslation({ sourceLang, sourceText, targetLang })`: creates and session-caches an ordered SignWord/fingerspelling translation. Its rich response preserves related-Sign-Language provenance and warnings.
- `createSignedToOralTranslation({ sourceLang, sourceSignWordIds, targetLang })`: creates and session-caches natural Oral Language text from an ordered SignWord ID sequence.
- `updateTranslationsCaches(rows)`: merges translation rows into the owned translation cache and keeps the newest entries first.
- `getT9nCacheDateBySC(sourceContent)`: reads the last cache timestamp tracked for a source-content record.
- `_updateT9nCacheDatesBySCs(sourceContents)`: updates cache timestamps for one or more source-content records.
- `retranslate({ id })`: loads the existing translation row, generates fresh text through backend `/api/translate-create-limited-anon`, updates that Supabase row's `target_text`, `created_at`, and backend-reported `translator`, then refreshes the client cache.
- `updateTranslationWithHumanEdit({ id, targetText })`: updates an existing Supabase translation row's `target_text`, `created_at`, and `translator: "USER"`, then refreshes the client cache.
- `fetchAnnotation({ localization })`: returns annotation data for a localization, using cache/Supabase/backend lookup as needed.
- `createTransientAnnotation({ lang, text })`: creates a reference-less annotation through the limited-anonymous backend, forwarding the current session token when available and reusing the result for the lifetime of the client.
- `reGenOwnerAnnotation({ localization, skipDeletionOfExisting? })` asks the processor to replace an annotation without deleting it first. Passing `skipDeletionOfExisting: true` requests the existing lookup-or-create behaviour. Keep previews out of other application caches.
- `reAnnotateWithExistingData(input)`: re-runs backend annotation generation from existing stored annotation data and updates the annotation cache with the returned rows.
- `loadWordExplicitationsRows()`: loads and caches Supabase `word_explicitations` rows.
- `getOneWayWordExplicitations({ source_lang, source_word, target_lang })`: filters the cached word-explicitation rows into the legacy one-way shape.
- `loadWordLists()`, `loadWordListMetaData()`, and `loadSBCacheWordListsForLang(lang)`: load and cache public word-list source and localization rows. They use the injected Supabase client but do not inspect or require an authenticated user.
- `loadWordListMetaDataV3()`, `loadWordListsV3(lang)`, `getWordListL10nV3(listId, lang)`, and `getDescendantL10nsOfWordListsV3(listIds, lang)`: read exclusively from `word_lists_v3`, `word_list_words`, and `word_list_sublists`. These functions have no dependency on `word_lists` or `cache_word_list_l10n_words` and will continue working when those legacy tables are removed. See the v3 migration example below.
- `clearWordListsV3Cache()`: invalidate this Supabase client's v3 catalog and language data after editing lists, words, or sublist relationships.
- `loadWordScoreKeys()`, `getWordScores(words, lang, scoreKeyId)`, and `clearWordScoresCache()`: load scoring methods and batched, cached word scores. Use the standalone `sortWordsByScore()` helper to order and display scored words. See the scoring example below.
- `preloadEmojiData()`, `loadEmojiData()`, `generateEmoji(en_gloss, study_word?, study_lang?)`, and `generateEmojis(en_glosses)`: warm Lingop's persistent browser cache, load shared Supabase emoji rows, and generate emoji text for English glosses. `preloadEmojiData()` also warms the small non-core-word dataset used to resolve compound or non-exact glosses. `generateEmojis()` deduplicates a view's glosses, initiates that preload itself, and resolves all results as one keyed batch. Cached emoji rows survive page reloads and browser restarts; stale data is served immediately while Lingop checks the row count and newest `created_at` value in the background. When editing an existing emoji row, advance its `created_at` value so clients detect the revision.
- Emoji matching prefers a whole-gloss match, then the longest contiguous stored phrase at each position before falling back to individual words. For example, `Cola ice cream float` retains `ice cream`, and `Sweet and sour pork` retains `sweet and sour`. Matching ignores case and repeated whitespace, preserves word order, and keeps slash alternatives and bracketed notes separate.
- Accented English plurals preserve their spelling: `HK Cafés` matches `HK Café`. Canonically equivalent Unicode spellings also match, while distinct accented and unaccented entries remain separate.
- A hyphenated English gloss such as `north-east` first uses its exact catalogue row. When that row is missing, it tries `northeast` before `north east`. Store an exact hyphenated row where the hyphen changes the meaning.
- Inflected final words also retain stored compounds and phrases: `dishes` → `dish`, `slow-simmered` → `slow-simmer`, `stir-fried` → `stir-fry`, and `blind man's biscuit` uses `blind man` for the possessive phrase. Exact stored spellings take precedence. A small explicit set of adjective families covers forms such as `cheesy` → `cheese`, `saucy` → `sauce`, and `silken`/`silky` → `silk`; arbitrary adjective endings are not stripped. These fallbacks use the existing local row index and lemmatizer, without additional database reads or dependencies. Existing consumers receive them when updating Lingop; no calling-code changes are required.
- `traceEmoji(en_gloss, study_word?, study_lang?)`: opt-in inspection of the emoji entries that contribute to the result. Clients returned by `createLingoDataClient()` expose this method; it is optional on the base `LingoDataClient` type to keep consumer-provided implementations compatible. Existing generation methods and their return values are unchanged. See the inspection example below.
- `isNotCoreWord(word_lang, word, gloss?)`, `getSBWordsForLangDir(word_lang, gloss_lang)`, `refreshCoreSBWordsCache(word_lang, gloss_lang)`, and `fetchAndGenGloss({ source_lang, source_word, target_lang })`: use the shared dictionary for core-word checks and one-word gloss generation. Gloss requests batch saved lookups by language pair and cache each word per client for five minutes. Set `generateIfMissing: false` for saved-only lookups. Special senses take priority.
- `getHancharDecomposition(literal)`: returns one Unicode character's canonical component tree and available Japanese, Cantonese, and Mandarin readings from the public Han-character dataset. Repeated successful lookups are cached by the client instance.
- `createWordExposureRow(...)`, `addWORDExposureNow(...)`, `getWORDExposureRow(...)`, and `deleteWORDExposureRow(...)`: manage the authenticated user's per-word exposure rows through the Supabase client already owned by `LingoDataClient`.

#### Inspecting EmojiGloss source entries

Use the tracing API when opening an inspector, rather than for ordinary rendering:

```ts
import { createLingoDataClient, traceEmojiFromRows } from "lingop/core";

const client = createLingoDataClient({ supabaseClient });
const trace = await client.traceEmoji("Cola ice cream float");
console.log(trace.emoji); // The same matching/rendering rules as generateEmoji().
for (const match of trace.matches) {
  console.log(match.input, match.lookup, match.kind);
  console.log(match.row.id, match.row.en_gloss, match.row.emoji, match.row.created_at);
}

// Or inspect an exact caller-owned snapshot with no network requests:
await traceEmojiFromRows("running", [
  { id: 1, en_gloss: "RUN", emoji: "🏃" },
  { id: 2, en_gloss: "-ING", emoji: "…" },
]);
```

`traceEmoji()` and `traceEmojiFromRows()` are also standalone exports from
`lingop/core`, `lingop/emojify`, and the root package. Supply `supabaseClient`
in their options; the standalone tracer also accepts `isNotCoreWord` and
`cacheKey`. The client method uses its existing project key and core-word resolver.

The result contains `en_gloss`, `emoji`, and ordered `matches`. Each match has
the handled `input`, actual `lookup`, `kind` (`exact`, `plural`, `normalized`,
`lemma`, `affix`, or `annotation`), zero-based `rowIndex`, and a copy of the
source `row`. Repeated uses are separate matches. Only contributing entries
are reported: skipped non-core words, unused alternatives/suffixes, and generated
separators or formatting do not acquire fictitious source rows. A row's emoji may
itself contain several symbols; matching is by the generator's selection, not by
reverse-searching those visible symbols. `traceEmojiFromRows()` accepts ordinary
`EmojiRow[]` too, with IDs and timestamps retained when the caller supplies them.

Inspection reuses the existing lightweight emoji snapshot used by generation.
It fetches `id, emoji, en_gloss, created_at` only for distinct contributing
entries, one row per lookup, in parallel. The row-position index is built lazily
once per snapshot and reused across clicks. There is no separate inspection
snapshot, expiry timer, or full-table metadata reload. Normal generation keeps
its existing data/result caches and collects no trace. To refresh the emoji data,
use the existing `loadEmojiData({ supabaseClient, cacheKey, forceRefresh: true })`.

The trace preserves the cached EmojiGloss and source values. Metadata describes
the first current database entry matching that normalized gloss (case and
whitespace insensitive). If its emoji differs or it has disappeared, its ID and
timestamp are unavailable; an inspector should offer the existing data refresh.
Metadata query failures reject. This does not recover historical row identities:
identical duplicate entries may have changed since the snapshot was loaded.
`traceEmojiFromRows()` avoids all metadata queries and preserves any IDs in the
provided snapshot. No Supabase schema changes or writes are involved.

Additional core helpers:

- `getBinderDoc({ supabaseClient, id })`: fetches one `user_binder_docs` row by its primary-key ID.
- `annotateBinderMarkdownLines({ lines, binder, doc, fetchAnnotation, ... })`: annotates every non-markdown, non-empty segment while preserving the source line/segment shape and stable binder-document reference coordinates. It supports source documents directly and localized documents through `localization`, `l10nLang`, and optional `translationId`; pass the long-lived client's `fetchAnnotation` method as the callback.
- `getBinderDocsByMinL10nsOrder([{ doc_id, l10ns }], priorityDocIds?)`: recommends a learning order for already-loaded binder doc localization caches. It normally minimizes new words, with one narrow recurring-word exception for vocabularies above 1,000 unique l10ns. Omitted priorities default to doc `179` (for LingoTrivia); pass `[]` to disable defaults.
- `fetchBinderDocsByMinL10nsOrder({ supabaseClient, binder_id, lang, priorityDocIds? })`: loads `cache_binder_doc_l10ns` rows for a binder/language pair and returns the same recommended ordering.
- Low-level `loadWordExplicitationsRows({ supabaseClient })` and `getOneWayWordExplicitations(input, { supabaseClient })` remain exported for gradual migration, but app code should prefer the existing `LingoDataClient`.

### Recovering from annotation errors

`fetchAnnotation`, `reGenOwnerAnnotation` and `reAnnotateWithExistingData` return `null` on failure by default. Editors can pass `{ throwOnError: true }` as the second argument and handle `AnnotationRequestError` from `lingop/annotation`. For a direct annotation request, use `await annotationErrorFromResponse(response)` on a failed HTTP response. Both paths provide a stable `code` and an HTTP `status` when available.

| Code | How to recover |
| --- | --- |
| `ANNOTATION_CONFLICT` | Reload the reviewed IDs from storage. Show the latest version or mark a deleted row as unavailable. Keep unsaved edits for comparison. |
| `ANNOTATION_SAVE_UNCONFIRMED` | Check the saved version first. The request may have committed. Never blindly replay it. |
| `ANNOTATION_UNAVAILABLE` or `ANNOTATION_RATE_LIMITED` | Offer a later retry. A public lookup retries an explicitly temporary failure once. |
| `ANNOTATION_ACCESS` or `ANNOTATION_INVALID` | Check the session, permissions or request before retrying. |
| `ANNOTATION_PREVIEW` | A temporary preview cannot confirm replacement or be written to generated content. |

Reload an edited record by its ID. A cached lookup can be stale and a lookup-or-create request can recreate a missing item. For multi-batch operations retain confirmed batches, recheck the affected IDs, then resume only outstanding work. When requesting re-annotation send each item's reviewed `expected` fields alongside its ID and text to detect changes since the review began.

Display-only lookups can return `preview: true`. Treat this data as temporary even when it contains usable glosses. The preview flag requires a processor version that supplies it. Existing processors without that flag cannot reliably identify older partial results.

### Word Lists V3: gradual migration

The Word Lists V3 readers use only `word_lists_v3`, `word_list_words`, and `word_list_sublists`.
They do not query or fall back to `word_lists` or `cache_word_list_l10n_words`.
The Word Lists V2 and Word Lists V3 data APIs coexist as separate read paths.
Word Lists V2 data methods and Prebake retain their existing behavior for legacy
consumers, including Admin Word Lists. The unused Word Lists V2 selector/view
components have been removed. Consumers opt into Word Lists V3 data explicitly;
these readers neither update tables nor generate translations.

```ts
import { createLingoDataClient, buildWordListTreeV3 } from "lingop/core";

const lingoData = createLingoDataClient({ supabaseClient });
const catalog = await lingoData.loadWordListMetaDataV3(); // All languages; no words.
const japaneseLists = await lingoData.loadWordListsV3("ja");

async function readSelection(selectedListId: number, focusLang: string) {
  // The selected ID can belong to any language in the family.
  const localized = await lingoData.getWordListL10nV3(selectedListId, focusLang);
  if (!localized) return null; // No counterpart in this language.

  const lists = await lingoData.loadWordListsV3(focusLang);
  return {
    title: localized.title,
    ownWords: localized.words.map((word) => word.text),
    tree: buildWordListTreeV3(lists, localized.id),
    allWords: await lingoData.getDescendantL10nsOfWordListsV3(
      [selectedListId], focusLang,
    ),
  };
}

// After an authorized editor saves any of the three tables:
lingoData.clearWordListsV3Cache();
// Alternatively, invalidate and read immediately:
await lingoData.loadWordListsV3("ja", { forceRefresh: true });
```

- **Identity and families:** store numeric v3 IDs in consumer selections. Legacy
  title keys are not v3 IDs, and localized titles may differ. `anchor_list_id ?? id`
  identifies a direct family; the anchor can be in any language. Roots have a null
  anchor and members point directly to the root. `resolveWordListL10nV3(catalog,
  id, lang)` is also available for synchronous metadata lookup. Missing lists or
  languages return null. Multiple possible counterparts throw rather than choose
  arbitrarily; an explicitly selected list already in the requested language is
  returned as-is. IDs outside JavaScript's safe integer range are rejected.
- **Content and ordering:** `loadWordListsV3(lang)` returns metadata plus `words`
  (full word rows) and `sublists` (full edge rows). Words follow ascending position;
  null positions come last, ordered by word ID. Duplicate wording is retained.
  Child edges follow their own positions, including gaps. Each language owns its
  wording, word count, ordering, title, and child relationships. Stored wording
  already incorporates the migrated explicitations and is used unchanged.
- **Traversal:** `getDescendantL10nsOfWordListsV3` resolves selected IDs to the
  requested language and walks that language's hierarchy, taking parent words
  before child words and returning exact-text-unique strings. Shared descendants
  are visited once. Cross-language child edges resolve within the child's family;
  missing counterparts are skipped without falling back to English.
  `buildWordListTreeV3` instead follows exact stored IDs among the lists supplied
  to it, allowing shared nodes in separate branches and omitting unavailable
  children. Both skip cycles by default; pass `{ throwOnCycle: true }` to reject
  them. The tree helper expects the ordered lists returned by the loader.
- **Efficiency and freshness:** catalog and per-language reads share in-flight
  requests and cache successful results for five minutes, scoped to the injected
  Supabase client instance. Reuse that instance. Words and edges load concurrently
  in batches of up to 250 list IDs, with stable pagination and exact counts to
  respect server row limits. Pages within each read are sequential, advancing by
  the actual number of rows returned. Independent language loads do not share a
  read queue; each loads its words and edges concurrently, as before 0.7.967. This
  avoids speculative cold connections and cross-language startup bottlenecks.
  Translation and annotation scheduling is unaffected. There is no per-list request or additional
  database cache table. Warm reads make no network requests. Failed or malformed
  reads reject and remain retryable; returned arrays are copies so consumer edits
  cannot corrupt the cache. Pass `{ maxAgeMs: 0 }` to bypass completed cached
  reads, or another non-negative duration to customize freshness. A forced refresh
  invalidates all v3 entries for that Supabase instance; an older in-flight read
  cannot repopulate the new cache. Reads of the three tables are separate requests,
  not a transactional snapshot. Editor writes should complete before refreshing.

`loadWordListSnapshotV3(focusLang, { supabaseClient, refreshIfMissing, ... })`
is an opt-in standalone helper from `lingop/core`. It returns `{ metadata, lists }`
using the **same** language cache as `loadWordListsV3`, keeping the metadata used
for that language read alongside its words and edges. The caller's synchronous
`refreshIfMissing(snapshot)` predicate checks whether its selection is unavailable
within its chosen public root and gloss language. A miss can reload metadata and
that language once; other languages stay warm. Concurrent misses share the read,
and `refreshCooldownMs` (default 30 seconds) bounds fresh misses and failed
refresh retries per client/language, regardless of selected IDs or gloss languages.
Read failures reject; they are not evidence that a list is unpublished. Always
check the returned snapshot against the same publication policy: a refresh may
still leave the selection unavailable. No root IDs or publication policy are
hardcoded in Lingop. Explicit `clearWordListsV3Cache` / `forceRefresh` also reset
this refresh coordination. These reads are not a database transaction.

The same v3 read functions are exported directly from `lingop/core` and accept
`{ supabaseClient, forceRefresh?, maxAgeMs? }` as their last argument. The standalone
`clearWordListsV3Cache(supabaseClient?)` clears one client's v3 cache, or all v3
caches when omitted. A configured Supabase client is required; no authenticated
user is required for these public tables. V3 cache invalidation is independent of
the legacy `clearWordListsCache()`.

### Word scores and list ordering

Scoring reads use `word_score_keys` (`id,title,sort_direction,updated_at`) and
`word_scores` (`lang,word,score_key_id,value`). Words match **exactly by language
and text**, including any stored explicitation markers. These APIs do not generate
scores, normalize spelling, translate words, or change saved list positions.

```ts
import { createLingoDataClient, sortWordsByScore } from "lingop/core";

const lingoData = createLingoDataClient({ supabaseClient }); // Reuse your existing client.
const methods = await lingoData.loadWordScoreKeys(); // Populate the score-method picker.
const method = methods.find(row => row.id === selectedScoreKeyId);
if (!method) throw new Error("Choose an available scoring method.");

const words = await lingoData.getDescendantL10nsOfWordListsV3(
  selectedListIds, focusLang, { throwOnCycle: true },
);
const scores = await lingoData.getWordScores(words, focusLang, method.id);
const ordered = sortWordsByScore(words, scores, method.sort_direction);
// [{ word: "公仔麵", value: 1 }, ..., { word: "an unscored word", value: null }]
// Display each value as its source score; it is not a newly assigned rank in this list.

// After an editor finishes writing scores or changing a method's title/direction:
lingoData.clearWordScoresCache();
```

- `loadWordScoreKeys(options?)` returns copied metadata ordered by stable numeric
  ID. Store the ID in selections; titles are editable.
- `getWordScores(words, lang, scoreKeyId, options?)` returns a new
  `Map<string, number | null>` in first-input order. Duplicate input words are
  looked up once. A missing row is `null`; zero, negative, and fractional scores
  retain their numeric values. Choose a valid key from `loadWordScoreKeys`:
  an unknown key has no matching scores and therefore returns nulls.
- `sortWordsByScore(words, scores, direction)` is synchronous and does not mutate
  its inputs. It returns `{ word, value }[]`, keeps duplicates if supplied, puts
  missing scores last in either direction, and preserves input order for ties.
  Re-sorting the same loaded scores makes no network requests.
- All read APIs are also standalone exports from `lingop/core`, accepting
  `{ supabaseClient, maxAgeMs?, forceRefresh? }` as their final argument. The shared
  client methods accept the same options without `supabaseClient`.

**Large lists and frequent reads:** lookups fetch only the requested words for one
language/key, rather than downloading an entire corpus or requesting each word
separately. IN filters contain at most 100 words and roughly 3,000 encoded
characters, with four active score batches per Supabase client. Very long
individual entries that exceed this filter budget reject explicitly. Queries are
ordered and paginated, including when the server's row cap is smaller than the
requested page. Text literals are escaped for PostgREST filters.

Successful scores and confirmed missing rows are cached individually for five
minutes, so overlapping lists reuse them. Identical pending lookups share work.
The cache retains at most 20,000 word/language/key entries per Supabase client,
evicting least recently used entries; larger reads still return all requested
results. Scoring-method metadata has the same default TTL. Returned Maps and
metadata can be edited without corrupting the cache. Failures reject and remain
retryable; a failed batch never becomes a set of cached "missing" values.

Use `{ maxAgeMs: 0 }` to bypass settled values, or another finite non-negative TTL.
`{ forceRefresh: true }` or `clearWordScoresCache()` invalidates both scoring
caches for that Supabase instance; older pending reads cannot refill the new
cache. The standalone `clearWordScoresCache(supabaseClient?)` can clear one client
or all clients. List caches are separate. Reads across batches are not a
transactional snapshot, so finish imports before refreshing consumers. The
key's `updated_at` is metadata, not automatic score-change detection: score rows
have no timestamp and may change without the key changing.

Caches are **in memory**, shared only by calls using the same Supabase instance.
They do not survive a full browser reload or automatically share across visitors,
server processes, or devices. Public pages with substantial repeated traffic
should cache their public list/score response in the consumer's server/CDN with
an appropriate expiry or invalidation policy. This layer does not introduce a
database cache table, framework-specific caching, or persistent browser storage.
The current `(lang, word, score_key_id)` primary key supports these exact lookups.

Scores are JavaScript numbers: finite values are required and unsafe integers
reject. Normal floating-point precision applies to fractions; arbitrary-precision
Postgres numeric calculations are not provided by these APIs.

The client also exposes two owned cache references for advanced callers:

- `translationsCache.current`: in-memory `TranslationRow[]` cache owned by the client instance.
- `annotationsByLangNTextCache.current`: in-memory annotation cache owned by the client instance.

## Lingo Data Example

```ts
import { createLingoDataClient } from "lingop/core";

const lingoData = createLingoDataClient({
  supabaseClient,
  useStagingBackend: false,
});

const localization = await lingoData.fetchLocalization({
  l10n_lang: "th",
  sourceContent,
});

const annotation = await lingoData.fetchAnnotation({ localization });
```

## Spanish, English, Modern Greek, German and Galician headword progress

```ts
import { getHeadwordProgress } from "lingop/core";

const progress = getHeadwordProgress("es", { ROJO: 10, ROJA: 3, ROJAS: 2 });
progress.headwordCount; // 1
progress.wordFormCount; // 3
progress.getWordFormProgress("rojas");
// ROJO, ROJAS, wordFormStreak 2, headwordStreakTotal 15,
// sharedStreakTotal 15, effectiveHintStreak 3
```

Pass a store snapshot, replacing the object on each edit. The read-only view
is cached by snapshot and language. Keep spelling-level writes, penalties,
mastery, and review targets on the raw map. Counts include stored zeros.
Use `getHeadwordListProgress` for list fractions and `getNewHeadwordForms`
on the previous snapshot to get the first actual spelling of each new headword.

Use `wordFormKey(text)` for exact lookup and comparison. It trims outer
whitespace, uppercases and normalizes to Unicode NFC. Accents remain significant.
For example, a decomposed Ó and a precomposed Ó share a key, while HABLO and
HABLÓ keep independent scores. Historical duplicate keys use their highest
score, with outstanding explicit edits taking priority. The next ordinary save
writes the canonical keys. Opening a collection does not require a migration.

The tables in `src/data/headword-relationships` index reviewed spellings
by their uppercase keys. Each headword is implicit and can have both kinds of variants.
Predictable agreement and regular noun inflections can contribute
at most one point in total towards another form’s automatic hint threshold of
three. Other verified links, including verbs, share the count only. Unmapped
forms and languages keep exact progress. There is no live suffix matching,
sense splitting or dictionary request. A whole-spelling choice like grouping
ROJAS with ROJO applies to every occurrence. FUI and VINO remain independent.

Modern Greek (`el`) uses explicit course spellings and selected common inflections.
ΓΆΤΑ, ΓΆΤΑΣ and ΓΆΤΕΣ can share a hint. ΓΑΤΏΝ counts with the same headword
but needs its own evidence, as do verbs such as ΈΦΑΓΕ under ΤΡΏΩ. The table
keeps distinct accents (ΠΟΡΤΟΚΆΛΙ and ΠΟΡΤΟΚΑΛΊ), noun pairs (ΦΊΛΗ and ΦΊΛΟΣ)
and ambiguous spellings such as ΚΑΦΈ separate. Keep the ordinary Unicode
uppercase key. Locale-specific Greek uppercasing can remove tonos.

German (`de`) keeps the reviewed spellings for display. Use
`getReviewedWordFormSpelling(lang, wordForm)` with the existing display
fallback for unknown forms. For example, STRASSEN displays as Straßen.
Scores and exports keep their existing keys. The keys cannot distinguish
case or recover the difference between ß and ss. The table leaves ambiguous
forms such as WEISS, SCHWAMM, SPIELE and WAREN independent. It does not
infer senses or combine separated verb particles. Katze and Katzen can lend
one hint point. Haus and Häuser, gut and besser, and gehen and ging share
only the vocabulary count. The explicit list is a subset of German inflections.

Galician (`gl`) groups selected inflections and attached pronouns as written.
LIBROS can lend LIBRO one hint point. GÚSTASME and GÚSTOCHE both count
towards GUSTAR but need separate practice. Accents distinguish E from É.
Ambiguous forms like SON and FOI, and contractions like Á and DO, keep
their own entries. The table makes no assumptions about unknown endings.

For ES, EN, EL, DE and GL, submit the first checked answer once via
`recordWordFormAttempts(lang, attempts)`. Grade each tested spelling as
`correct` (+1 to 100), `incorrect` (−5 to a floor of 1 for positive scores)
or `assisted` (no increment). Include incidental prompt forms as `exposure`
and leave distractors out. A first encounter starts at 1. Repeated spellings
are graded once and a miss wins. Retries only resolve the exercise.
Use `onWordHelp` on AnnotatedTextView to handle lookups without a streak
reset. Use `wordFormHintMode="form"` for exact recall, or leave the
comprehension default for the one-point hint allowance.

Pass `progress.getEncounteredHeadwords(search)` to WordChipsArrayView's
`words` prop. Searching any encountered form or its headword keeps the
family visible. The sum includes count-only forms like WENT and can exceed
100. It never controls hints, mastery or edits.

## User Word Streaks in React and React Native

`UserWordStreaksDataProvider`, `useUserWordStreaksData`, and
`useOptionalUserWordStreaksData` are available from `lingop/react`. They share
one context with the existing Next and native entry points. Place the provider
beneath `LingopClientDataProvider`, or pass `supabaseClient` explicitly (`null`
selects anonymous storage). Mutations reject while account loading is pending; wait for auth to be ready.

For Next.js, existing imports and props continue working. The Next wrapper
supplies localStorage and browser visibility/online events:

```tsx
import { UserWordStreaksDataProvider } from "lingop/ui/next";

<UserWordStreaksDataProvider focusLang={focusLang}>
  <App />
</UserWordStreaksDataProvider>;
```

For native apps, supply an asynchronous storage implementation and AppState.
These modules are owned by the host; Lingop adds no Expo or AsyncStorage dependency.
The narrow native subpath avoids loading the native UI and stroke datasets:

```tsx
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import {
  UserWordStreaksDataProvider,
  createNativeWordStreaksLifecycle,
} from "lingop/ui/react-native/user-word-streaks";

// Keep adapters stable across renders.
const streakLifecycle = createNativeWordStreaksLifecycle(AppState);

<UserWordStreaksDataProvider
  focusLang={focusLang}
  storage={AsyncStorage}
  lifecycle={streakLifecycle}
>
  <App />
</UserWordStreaksDataProvider>;
```

`WordStreaksStorage` needs asynchronous `getItem`, `setItem`, and `removeItem`
methods; replacing a key must be atomic. `WordStreaksLifecycle` supplies
`subscribe(listener)` returning an unsubscribe function. Foreground events
refresh all loaded languages. Background events flush only languages with pending
changes. Repeated exposures via `setUserWordStreaksToMin1` skip storage, UI
notifications and sync scheduling when every word is already present. Native apps can also
call `syncUserWordStreaks(lang)` when network connectivity returns.

```tsx
import { useUserWordStreaksData } from "lingop/react";

const streaks = useUserWordStreaksData();
await streaks.ensureUserWordStreaksForLang("es");
await streaks.setUserWordStreaksToValue("es", ["hola"], 1);
await streaks.setUserWordStreaksByDelta("es", [{ word: "hola", streakDelta: 1 }]);
await streaks.setUserWordStreaksToMin1("es", ["adios"]);
await streaks.deleteUserWordStreaks("es", ["hola"]);
// Pass streaks directly as wordStreaksData to native word chips/details.
```

Mutations (including `deleteAllUserWordStreaksForLang`) return promises that
resolve only after the local save succeeds. Storage errors reject the operation
and are exposed as `streaks.error`; the provider also accepts `onError`.
Signed-in accounts keep a durable local snapshot and pending word changes.
A failed network request keeps those changes queued; retries occur after
`syncDelayMs` (default 30 seconds), on lifecycle events, and after restart.
The current language may be null: existing pending changes still resume, and
explicit ensure/mutation calls can load other languages. Await ensure before
performing changes that depend on the latest counts; a failed refresh retains
the local snapshot and reports an error.

Caches are isolated by account and `storageNamespace` (the Supabase URL by
default). Supply a namespace when a custom client does not expose its URL, or
when multiple apps sharing storage require separate data. Keep one provider per
account/storage scope. Existing anonymous `USER_VOCAB_STREAKS_<lang>` keys are
read as a fallback. On the first successful server read for an account/language,
guest words are adopted only if the server is empty; the pending account copy
is saved locally before the guest copy is removed.

Sync applies changed words to a freshly read server map and conditionally writes
only if `updated_at` still matches. Conflicts retry without discarding unrelated
words from another device. Failed reads never become empty server snapshots.
A signed-in device queues unsynced grades and deltas locally and reapplies
them in order to the latest score for that spelling. Two recalls from 95
therefore reach 97. Mark learned, removal and reset-all are explicit edits.
A reset clears the entire language. The successful conditional write order
determines outcomes at score limits. Exposure only initializes missing keys.

The local queue retains the submitted batch until acknowledged. A restart
can recognize an interrupted Supabase write by its exact `updated_at`.
Custom remotes without version support use the projected scores. If a reply
is lost and another writer replaces the version before recovery, the existing
row has no receipt history to guarantee exactly-once replay. Only the raw
scores and existing row metadata go to Supabase. These conflict protections apply to
consumers using this provider; older clients that upload whole maps can still
overwrite data. The existing table/RLS is used without a schema migration.
A background sync remains best effort; restart recovery relies on the completed
local save, not on iOS granting time to finish a network request.

## User Word Exposures

Word exposures complement word streaks with per-word encounter counts and recent
timestamps. Exposure methods are
also platform-neutral and available on the long-lived `LingoDataClient`. Supply the
Supabase client once when creating `lingoData`, then reuse that client instance.

```ts
import { createLingoDataClient } from "lingop/core";

const lingoData = createLingoDataClient({ supabaseClient });

const created = await lingoData.createWordExposureRow({
  word_lang: "en",
  word: "Obama",
  user_gloss_lang: "yue",
  user_gloss: "奧巴馬",
  position: "Biography, opening paragraph",
});

const updated = await lingoData.addWORDExposureNow({
  word_lang: "en",
  word: "OBAMA",
  user_gloss_lang: "yue",
});

const exposure = await lingoData.getWORDExposureRow({
  word_lang: "en",
  word: "obama",
});

const deleted = await lingoData.deleteWORDExposureRow({
  word_lang: "en",
  word: "oBaMa",
  user_gloss_lang: "yue",
});
```

The methods use the Supabase client and authenticated user already managed by
`lingoData`.

- `createWordExposureRow(...)` preserves the original casing supplied in
  `word`. It returns the created row, or `null` when creation fails, including
  when another row under the same user, word language, and gloss language
  already has a case-insensitive word match. Its optional `position` is a
  user-supplied note describing where the word appeared and is stored as
  `null` when omitted.
- `addWORDExposureNow(...)` finds the row case-insensitively, increments
  `exposures`, prepends the current timestamp to `recent_exposures`, and returns
  the updated row. It returns `null` if the row does not exist or cannot be
  updated. `recent_exposures` is always newest-first and limited to 10 entries.
- `getWORDExposureRow(...)` finds a word case-insensitively and returns its row,
  or `null` when none exists. Because this read intentionally does not take
  `user_gloss_lang`, if several gloss-language variants exist it returns the
  most recently created matching row.
- `deleteWORDExposureRow(...)` deletes the case-insensitive match for the full
  user, gloss-language, word-language, and word key. It returns `true` when a
  row was deleted and `false` otherwise.

The database identity includes `user_gloss_lang`, so consumers must pass it
when creating, incrementing, or deleting an exposure. Casing is presentation
data: for example, `Obama` remains stored as `Obama`, while later calls using
`OBAMA` or `obama` match the same row.

## Localization Docs & Segments

`Localization` represents a full localized document/translation/string. To annotate only part of it, use the same `Localization` shape and store segment coordinates on the DB ref:

```ts
{ db: { table: "translations", column: "target_text", id: 7, line_idx: 4, seg_idx: 1 } }
```

`line_idx` and `seg_idx` are optional and identify a `LocalizationSegment` within the larger document. Annotation helpers preserve them when creating the stored annotation ref. Omit `line_idx` and `seg_idx` when annotating the whole localization.

## Annotated text in HTML and print

`lingop/ui/html` produces escaped HTML with native `ruby` and `rt` elements.
It works in Node and in browsers without React, a DOM or a hydration step.
Pass the same `AnnotatedText` and spelling system used by `AnnotatedTextView`.

```ts
import { getAnnotatedSpelling, SpellingSystem } from "lingop/core/language";
import { renderAnnotatedTextHTML, renderAnnotatedTextHTMLSync } from "lingop/ui/html";

const spellingSystem = SpellingSystem.JA_ROMAJI;
const html = await renderAnnotatedTextHTML({
  annotatedText, spellingSystem, showSpelling: "ALWAYS", showGlossText: "NEVER",
  astyle: { mainTextSize: 16, spellingSize: 9 },
});

// Reuse the same conversion with React or during repeated print measurements.
const preparedSpelling = await getAnnotatedSpelling(annotatedText, spellingSystem);
const measuredHTML = renderAnnotatedTextHTMLSync({ annotatedText, preparedSpelling });
```

The synchronous renderer also accepts Japanese systems directly and can display
source phonetics when no system is selected. Other conversions require matching
prepared spelling. With `showSpelling: "NEVER"` conversion is skipped.
Use `getJapaneseAnnotatedSpelling(tokens, system)` to prepare Japanese readings
synchronously. Keep whole annotations intact through conversion, including kana.

The default shows surface text and readings. Set `showMainText: false` for
pronunciation alone. Use `showGlossText`, `showGlossEmoji`, `getTokenEmoji`
and `isTokenHinted` for optional glosses and hints. For print layouts set
`fragment: true` to inherit host typography, and supply `wordClassName` and
`glossClassName` for local CSS. Sizes are pixels. Colors accept CSS names
and hex values. `kanjiOnly` restricts Japanese ruby to kanji in traditional
furigana exercises. Use that legacy filter only where the worksheet deliberately
suppresses readings over kana and numerals. Choosing Hiragana explicitly can
annotate katakana and an authored numeral. For Romaji leave the filter off so
`向かい`, `パン屋` and `スーパー` read `mukai`, `pan'ya` and `suupaa`.
The renderer never modifies the source annotation.

## Rendering Annotation in React Native (iOS and Android)

`lingop/ui/react-native` exports a native `AnnotatedTextView` using React Native
`View`, `Text`, `Pressable`, and `ActivityIndicator`. It accepts the same
`AnnotatedText` data as the web renderer and does not import the Next.js UI,
CSS, DOM, browser speech, or web data providers. Use it inside a bounded-width
native view so token groups can wrap.

The app supplies React and React Native (supported peer range: React Native
0.81+; development type checks use 0.83). React Native and React DOM are optional
peers, so consumers only need the renderer used by their app. No Expo-specific
dependencies or CSS imports are required for annotated text. The word-detail
stroke diagrams additionally use the optional `react-native-svg` peer.

```tsx
import { useState } from "react";
import { View } from "react-native";
import type { AnnotatedText } from "lingop/annotation";
import { AnnotatedTextView } from "lingop/ui/react-native";

const sentence: AnnotatedText = {
  lang: "ja",
  lang_text: "猫。",
  tokens: [
    { text: "猫", isWord: 1, gloss: "cat", phoneticToken: [["猫", "ねこ"]] },
    { text: "。", isWord: 0 },
  ],
  containsGloss: true,
  containsPhonetics: true,
  ref: null,
  owner_id: null,
};

export function ReadingExample({ lingopClient }: { lingopClient: import("lingop/core").LingoDataClient }) {
  const [hintedIndex, setHintedIndex] = useState<number | null>(null);
  return (
    <View style={{ padding: 16 }}>
      <AnnotatedTextView
        annotatedText={sentence}
        showSpelling="ALWAYS"
        showGlossText="ON_HINT"
        showGlossEmoji="ON_HINT"
        isTokenHinted={({ index }) => index === hintedIndex}
        lingopClient={lingopClient}
        onTokenPress={({ index }) => setHintedIndex(index)}
        tokenAccessibilityHint="Show a word hint"
        astyle={{ mainTextSize: 24, spellingSize: 14, glossPlacement: "bottom" }}
      />
    </View>
  );
}
```

Pass a stable `createLingoDataClient({ supabaseClient })` instance from `lingop/core`
through `lingopClient` to use the same cached `generateEmojis` batch pipeline as the
web renderer. Only visible emoji glosses are requested, duplicates are removed,
and stale responses cannot overwrite another annotation or client's results.
`onEmojiLoadStateChange` reports pending work. While resolving, an inline spinner
occupies the emoji slot; missing/failed results fall back to the English gloss,
as on web. Without a client, the English fallback is shown immediately.
`getTokenEmoji` remains an optional synchronous override that bypasses the client.
All tokens reserve matching emoji/text slots, including punctuation, unhinted
words and missing annotations, for every gloss placement and row order.

This initial native surface supports:

- Per-part spelling/furigana, main text, text glosses, and shared Lingop emoji resolution.
  Defaults match standalone web display preferences: spelling and text glosses
  `ALWAYS`, main text enabled, and emoji `ON_HINT`.
- `NEVER`, `ON_HINT`, and `ALWAYS` display controls. `ON_HINT` depends solely on
  `isTokenHinted`; without that callback, hints remain hidden. Word taps and long
  presses call `onTokenPress`/`onTokenLongPress`. Callbacks receive the original
  annotation, display token, linearized token index, and source morphemes.
- Punctuation grouping, explicit line breaks (including blank lines), Japanese
  duplicate-reading suppression, disambiguator removal, and root/pattern
  linearization. Wrapping happens between token groups; words and their attached
  punctuation remain together, so exceptionally wide groups can overflow.
- Language-derived LTR/RTL layout, with a `textDirection` override. Gloss text
  defaults to LTR; override `glossTextStyle.writingDirection` for an RTL gloss.
- `astyle` sizes, colors, word/line spacing, spelling above/below, and gloss on
  any side. Dimensions are native layout units. `mainTextStyle`, `spellingStyle`,
  `glossTextStyle`, and `glossEmojiStyle` accept native `StyleProp<TextStyle>`
  overrides, including app-registered fonts. The outer `style` and other native
  `ViewProps` (such as `testID`, accessibility props, and `onLayout`) are forwarded.
- Accessible word controls, font scaling enabled by default (configurable with
  `allowFontScaling`/`maxFontSizeMultiplier`), and an accessible loading indicator
  for `annotatedText={null}` with a customizable `loadingLabel`.

This is a rendering foundation, not full web API parity. The app currently owns
annotation fetching, client configuration, local reading-guide/spelling conversion,
translated glosses and learning preferences/streaks. Optional native word details
and shared speech controls are described below. Browser actions, CSS-specific styling, monochrome emoji font
handling, and image/HTML/ref exports are not part of this native API. Custom fonts
must be registered by the host app; the web stylesheet's fonts are not loaded
automatically. Native tests cover component structure and callbacks with mocked
primitives; device font metrics, wrapping, and VoiceOver/TalkBack require app QA.

## Native word chips and word details

`lingop/ui/react-native` also exports `WordChipsArrayView`,
`L10nWordDetailContent`, `L10nWordDetailModal`, and `useL10nWordDetailModal`.
They use native views and one scrollable modal per chip array, with close,
backdrop, accessibility escape, and Android Back dismissal. Pass the same stable
`createLingoDataClient({ supabaseClient })` instance used by annotations.

```tsx
import {
  AnnotatedTextView,
  WordChipsArrayView,
  useL10nWordDetailModal,
} from "lingop/ui/react-native";

function Vocabulary({ annotatedText, words, lang, lingopClient }) {
  const details = useL10nWordDetailModal({ lingopClient, guiLang: "en" });
  return <>
    <AnnotatedTextView
      annotatedText={annotatedText}
      lingopClient={lingopClient}
      onTokenPress={details.onTokenPress}
    />
    <WordChipsArrayView
      words={words}
      lang={lang}
      guiLang="en"
      lingopClient={lingopClient}
    />
    {details.ModalComponent}
  </>;
}
```

Chips restore canonical casing from the existing SBWords cache for scripts with
case, retain duplicates and input order, and wrap in the language's direction.
`onL10nWordTap(word, nativeEvent)` overrides built-in details when a parent owns
the presentation. `style`, `chipStyle`, `wordStyle`, and `emptyLabel` customize
the array. Large lists should be paginated by the host app.

Details accept the shared `L10nWordDetailData` shape. Supplied annotations and
linearized token indices preserve the original reading, gloss, and morphemes.
Raw words use the existing public `WORDS` localization/annotation pipeline,
which may generate missing data under the client's existing policy. Dictionary
glosses, curated explanations, Han-character components/readings, nested
components, and simplified Chinese all reuse existing Lingop helpers and data.
Non-English GUI glosses use `fetchAndGenGloss`; `translate` accepts an app-owned
OAT function for interface labels (English by default). Component dictionary
readings/glosses retain their source language. Failed requests expose retry;
changing selection hides old results immediately and ignores late responses.

The Strokes tab uses `react-native-svg` with the existing local stroke provider
and progressive diagrams. Native apps should install `react-native-svg` (15.13+;
Expo: `npx expo install react-native-svg`). It is an optional peer for non-native
consumers. The standalone diagram is also exported from
`lingop/ui/react-native/stroke-order-view`. `strokeDataProvider` can override data
resolution. Metro includes local stroke datasets in native bundles (the demo's
Android bundle is approximately 54 MB); lazy JavaScript imports do not provide
web-style production code splitting on native. The linked temporary Expo demo
uses `EXPO_NO_METRO_LAZY=1` to avoid dev-server paths outside its project root.

Optional `wordStreaksData` accepts `NativeWordStreaksData`, structurally matching
the existing provider's counts, ensure, set-to-value, and delete methods. The
host can pass the shared `useUserWordStreaksData()` result directly, or supply
its own persistence adapter. `showWordStreaks` enables chip
indicators; `showWordDetailStreakControls` / `showWordStreakControls` control
sheet/body actions. Learnt updates all selected morphemes to the shared mastery
threshold and closes only after success. Reset clears the selected entries;
failed saves remain visible. Controls are omitted without this adapter.

`speechController` connects details to shared Lingop speech (see below). The legacy
`onPlayAudio(annotation)` callback remains available when no controller is supplied.
Without either, no audio button is shown. Browser speech, browser localStorage tab
preferences, and anchored HTML popovers are not used. Native character-tab
selection lasts for the mounted word detail. `L10nWordDetailContent` can be
embedded in an app-owned screen instead of the supplied modal.

### Shared browser voice ranking

`lingop/speech/browser-voices` exposes `rankBrowserVoices`, the same curated defaults, quality ordering, stable deduplication and macOS novelty filtering used by Lingop’s browser speech UI. This entry point is pure: it does not inspect browser globals, enumerate voices, persist preferences, fetch audio or start playback.

```ts
import { rankBrowserVoices } from "lingop/speech/browser-voices";

const voices = rankBrowserVoices(
  speechSynthesis.getVoices().filter(voice => voice.localService),
  { isMacOS: true, preferredVoices: [{ voiceURI: savedVoiceId, lang: savedVoiceLocale }] },
);
```

Offline consumers must filter `localService` before ranking, so an online voice cannot displace the last offline option for a locale. `isMacOS` enables the existing conservative novelty filter. `preferredVoices` keeps explicit choices selectable even when that filter would normally hide them; the speech controller still owns explicit selection. The helper returns original voice objects in a new array. `BROWSER_VOICES_DEFAULTS` and `filterLowQualityMacVoices` remain re-exported from the original browser UI module for existing consumers.

### Shared native speech

Create one `createSpeechController` from `lingop/speech` per app. Native device
voices occupy the same role as browser voices: actual device voice identifiers
are discovered at runtime, matched using Lingop's language/locale rules, and
listed alongside permitted API voices. Automatic selection prefers device speech;
a selected voice that disappears reports an error instead of silently changing
provider or accent. Device playback does not wait for a cloud request.

Expo apps can supply their installed modules without making Expo a dependency
of Lingop:

```tsx
import * as Speech from "expo-speech";
import * as Audio from "expo-audio";
import { createSpeechController } from "lingop/speech";
import { createExpoSpeechAdapter, createExpoAudioAdapter } from "lingop/speech/expo";

// Run once during app startup, before enabling playback.
await Audio.setAudioModeAsync({
  playsInSilentMode: true,
  interruptionMode: "duckOthers",
  shouldPlayInBackground: false,
});
const speechController = createSpeechController({
  device: createExpoSpeechAdapter(Speech, { useApplicationAudioSession: true }),
  audio: createExpoAudioAdapter(Audio),
  apiVoiceAccessProfile: "ONE_PER_LANG", // NONE (default), ONE_PER_LANG, or ALL
  // supabaseClient: appSupabaseClient, // required for MEMBER_CONTENT
  // preferences: restoredPreferences,
  // onPreferencesChange: preferences => savePreferences(preferences),
});

<AnnotatedTextView
  annotatedText={annotation}
  speechController={speechController}
  speechContext={{ contentContext: "PUBLIC_CONTENT", ref: { file: "lingodex" } }}
/>;
```

Use the real content context/reference for the sentence; the example ref applies
to Lingodex content. Annotation prebake metadata is not a public speech reference.
Pass the same controller to `WordChipsArrayView`, `L10nWordDetailContent`, or
`useL10nWordDetailModal`. Individual words use the existing public `WORDS` speech
reference rather than the containing sentence's reference.

Each view includes Play/Stop, voice choice, speed, and error/retry controls.
`showActionPlayAudio={false}` hides sentence controls. `SpeechControls` and
`SpeechVoicePicker` are also exported for custom layouts. Playback cancels on
view dismissal/content change, when the app leaves the foreground, and when a
new utterance starts. An older view cannot stop playback owned by a newer view.
Preferences are shared in memory; persist the callback snapshot in the app's
settings store and supply it on startup. `controller.dispose()` releases playback
when the app no longer needs the controller.

Other native stacks can implement `DeviceSpeechAdapter` and `SpeechAudioAdapter`
without Expo. The shared resolver owns cloud voice access, text preparation,
metadata caching, content references and authentication; adapters only enumerate
voices or play audio. The existing web speech API retains browser playback and
uses the same extracted language/API logic.

The host owns the iOS audio session. The Expo device adapter defaults to the
system-managed session; the example explicitly uses the application's configured
session. Verify silent mode, calls, headphones and pronunciation on a real iPhone;
simulator completion callbacks cannot prove audible output or dialect quality.
For playback-only Expo builds, disable microphone/recording permissions and
background playback in the `expo-audio` config plugin. No recording is needed.

## Rendering Annotation in Next.js

```tsx
import { AnnotatedTextView } from "lingop/ui/next";
import "lingop/ui/next/annotated-text.css";

<AnnotatedTextView annotatedText={annotatedText} />;
```

## Bilingual UI in Phaser

`lingop/ui/phaser` provides renderer-native Phaser components; it does not use
HTML or a DOM overlay. Phaser is an optional peer dependency, so importing
Lingop's core, Next.js, or React Native entry points does not load Phaser.

```ts
import {
  PhaserBilingualButton,
  PhaserFocusSpeechController,
  formatLingopLanguagePair,
} from "lingop/ui/phaser";

const speech = new PhaserFocusSpeechController(scene, {
  speak: (text) => speechSynthTTS.speak({
    text,
    lang: focusLang,
    apiVoiceAccessProfile: "NONE",
  }),
});

new PhaserBilingualButton(scene, 400, 300, {
  width: 360,
  height: 68,
  content: {
    gui: { lang: guiLang, text: "Languages" },
    focus: {
      lang: focusLang,
      text: focusLanguageText,
      annotatedText: focusLanguageAnnotation,
    },
    suffix: `: ${formatLingopLanguagePair(guiLang, focusLang)}`,
  },
  speechHost: speech,
  icon: { texture: "tabler-language", size: 24 },
  onPress: openLanguages,
});
```

The Phaser surface includes:

- `PhaserAnnotatedText` for furigana, Jyutping, token-aware wrapping, and crisp
  high-DPI text;
- `PhaserBilingualLabel` for consistently aligned horizontal and vertical
  GUI/focus-language labels;
- `PhaserBilingualButton` for icons, selected and disabled states, and toggle
  controls;
- `bindPhaserFocusSpeech` and `PhaserFocusSpeechController` for hover, tap, and
  keyboard-driven speech behavior;
- `PhaserSpeechHint` for the animated screen-level shortcut and active speech
  display;
- `sharpenPhaserSceneText` and `formatLingopLanguagePair` utilities.

Applications provide their own translations, `AnnotatedText` values, icon
textures, colors, and TTS function. This keeps game content and visual identity
outside the shared renderer.

The ATV stylesheet includes its LS Jyutping and Linja Laso font assets, so
consumers do not need to copy OmniAccess's `/public/fonts` files. The web gloss
renderer uses the bundled Noto Sans Symbols 2 subset for standalone directional
arrows in emoji presentation. These render as the matching heavy-barb glyphs in
both color and monochrome.

Noto Sans JP comes from Google Fonts instead. Its single-file TTF is about 9 MB,
and any Japanese text downloaded all of it. Google serves it in 124 small slices,
each declared with a `unicode-range`, so a page fetches only the slices holding
the characters it shows; every character remains available. Whenever ATV shows
Japanese it adds `NOTO_SANS_JP_STYLESHEET_URL` as a React-hoisted `<link>`
(deduplicated, placed in `<head>`, included in server rendering). The visitor's
browser therefore contacts Google's font servers on pages that show Japanese.

Consumers that use `"Noto Sans JP"` outside ATV (print layouts, for example) can
render the same `<link>`, or import the bundled TTF, which remains in the
package:

```ts
import "lingop/ui/next/noto-sans-jp-local.css"; // ~9 MB; print, PDF or offline use
```

OmniAccess's approximately 24 MB `NotoColorEmoji-Regular.ttf` is deliberately
not bundled: its CBDT/CBLC format carries a substantial download cost and can
be slow or unstable in Safari/WebKit. The exported stylesheet contains a
commented `@font-face` and CSS-variable example for consumers that intentionally
choose to host and enable it themselves.

`AnnotatedTextView` works with or without the `UserWordStreaksDataProvider`
described above. When the provider is present, ATV consumes word streaks for
unfamiliar-word hints. Without it, streak-dependent hinting, word-detail
interaction, and unfamiliar-word styling are disabled. Its `showSpelling`,
`showGlossText`, and `showGlossEmoji` inputs accept `ON_HINT` in addition to
`NEVER` and `ALWAYS`.

ATV resolves all visible emoji glosses as one deduplicated batch. While that
batch is pending it shows the inline emoji spinner immediately instead of
briefly showing the English-gloss fallback. The known fallback text remains as
an invisible sizing layer, keeping main text and spelling visible without
recentering the token row when emojis arrive. Consumers that need to coordinate
screen navigation can use `onEmojiLoadStateChange`; the wrapper also exposes
the same state as `data-emoji-loading="true"` or `"false"`.

The OmniAccess-compatible play action is enabled with
`showActionPlayAudio`. `actionsPlacement` accepts `LEFT_RIGHT`, `RIGHT_LEFT`,
`TOP`, or `BOTTOM`; the wrapper also respects the main language's writing
direction. Its requested action slot is reserved before asynchronous voice
detection completes, preventing the annotation from moving when the play
button appears. A per-ATV `apiVoiceAccessProfile` overrides the value from
`LingopClientDataProvider`. The default profile is `NONE`, which permits
browser voices only.

Browser voices need no content metadata. If the selected voice is a cloud
voice, `contentContext_forAPISpeech` tells the speech layer which lookup and
creation path applies. `PUBLIC_CONTENT` additionally needs
`contentRef_forAPISpeech`, while `MEMBER_CONTENT` needs the configured
Supabase client. `LIMITED_TEMP_ANON` needs neither of those extra values.

`shouldPreloadSpeech` remains explicitly opt-in. It is a no-op for a browser
voice; for a cloud voice it resolves (and, when absent, may create/cache) the
same audio that playback would use, then asks the browser to buffer its file.

Use the OmniAccess-compatible `astyle` input for per-instance typography,
colours, spacing, and annotation placement. Inputs are merged with the exported
defaults:

```tsx
import {
  AnnotatedTextView,
  DEFAULT_ANNOTATED_TEXT_STYLE,
  type AnnotatedTextStyle,
} from "lingop/ui/next";

const astyle: AnnotatedTextStyle = {
  ...DEFAULT_ANNOTATED_TEXT_STYLE,
  mainTextSize: 20,
  spellingColor: "#475569",
  glossPlacement: "bottom",
};

<AnnotatedTextView annotatedText={annotatedText} astyle={astyle} />;
```

Readings keep at least 2px apart, so ones wider than their characters don't run together
("muk6 luk6", not "muk6luk6"). The HTML, React Native and Phaser renderers do the same.
Characters spread only where a reading is wider than they are, so kana stay joined. For an
exact gap between the parts of a word instead, pass `astyle.tokenPhonicsColumnGap` (`"0"`
for none), or `partGap` in Phaser.

Use `inline` for an annotation in a sentence, heading or compact label. The main text
shares the surrounding baseline. Long words can wrap between phonetic parts. For a
button or link label, keep audio and word-detail actions outside the control.

```tsx
<p>Look for <AnnotatedTextView inline annotatedText={sign} /> near the station.</p>
```

With `showMainText={false}` the pronunciation uses `astyle.spellingColor`, then
`astyle.mainTextColor`, then the default colour. Two-row styling is unchanged.

After the view mounts, await `whenReady()` on its ref before measuring a page.
It waits for the current spelling, visible glosses, fonts and decoded images.
Await all mounted refs for a sheet before applying your own page fitting. A null
annotation has a loading indicator and no mounted handle. Replacing content or
unmounting cancels pending work with `AbortError`. Retry on the current ref
after the new render commits. Catch image failures and the 15-second timeout
before saving or printing. Later container resizes remain the host's responsibility.

Both image methods already await readiness and load `html2canvas` on demand.
Reading `getSpelling()` is synchronous. A handle retained across `await view.whenReady()`
returns the committed spelling for that guide. The result can be null during
conversion, when no spelling is available, or after the view has been replaced.

```tsx
import { useRef } from "react";
import {
  AnnotatedTextView,
  type AnnotatedTextViewHandle,
} from "lingop/ui/next";

const annotatedTextRef = useRef<AnnotatedTextViewHandle>(null);

<AnnotatedTextView ref={annotatedTextRef} annotatedText={annotatedText} />;

await annotatedTextRef.current?.whenReady();
// Measure the surrounding page here if needed.
await annotatedTextRef.current?.requestDownloadImage(0);
const image = await annotatedTextRef.current?.requestImageData(2);
const spelling = annotatedTextRef.current?.getSpelling();
await annotatedTextRef.current?.triggerSpeechSynthesis();
```

As of 2026-09-24, color emojis use the browser's default font selection. The
old automatic Noto preference and its coupled flip rule remain as disabled code
in the stylesheet: consistent artwork is no longer a priority for Camp Lingo
products. Noto-only color flips now use a cached, lightweight platform estimate
applied after hydration: Android/ChromeOS/Linux are likely Noto; Apple/Windows
are not. This does not inspect actual glyph fonts; Android OEM fonts, Linux
configuration and user overrides can differ. Set `colorEmojiFontIsNoto={true}`
or `{false}` on `AnnotatedTextView` when the consumer knows its color font.
This prop changes only Noto-specific flips, not font selection. Explicit
monochrome mode still uses Noto Emoji and retains its flips independently.
No font downloads, canvas measurements or permission prompts are added.

The optional stylesheet supplies color and monochrome emoji font handling.
Critical layout remains built into the component, so importing the
stylesheet is not required when an application provides its own ATV styles.
Consumers can override its font stacks with CSS custom properties:

```css
.annotated-text-view {
  --lingop-atv-color-emoji-font-family: "My Color Emoji", sans-serif;
  --lingop-atv-bw-emoji-font-family: "My Monochrome Emoji", sans-serif;
}
```

## Speakable labels

For a short label, `SpeakableText` puts an optional passive `AnnotatedTextView`
inside one keyboard-accessible button. Share `useSpeechPlayback(focusLang)`
across related readings so choosing one stops the previous one. The session
reads the current voice and speed on demand. It uses the surrounding client
profile (browser-only by default). For cloud speech, explicitly supply
`contentContext` and the appropriate `contentRef` or client in the second
argument. The hook never preloads audio.

```tsx
import { useOAT } from "lingop/oat/react";
import { BilingualLabel, SpeakableText, useSpeechPlayback } from "lingop/ui/next";
import "lingop/ui/next/annotated-text.css";

const playback = useSpeechPlayback(focusLang);
const { OAT, OAT2, getStaticFocusLangAText } = useOAT();

<BilingualLabel playback={playback} label={OAT("Practice")}
  translation={OAT2("Practice")} prepared={getStaticFocusLangAText("Practice")} />;

<SpeakableText playback={playback} readingId="distance" text={shortDistance}
  spokenText={spokenDistance} guide={distanceGuide} singleLine />;
```

Keep the literal translation calls in the app for OAT preflight.
`BilingualLabel` displays identical translations once, keeps the focus label
speakable with guides hidden, and accepts an optional asynchronous
`fallback(lang, text)` for missing or incomplete readings. A `ReadingGuide`
contains `annotatedText` and optional `preparedSpelling`. Only a matching
language and visible text are used. The renderer handles spelling conversion.
Use `lang` on the button for an HTML language tag that differs from the Lingop
code. Use `label` for an accessible action prefix. Visual children and `before`
must be non-interactive.

The session exposes `active` (the reading ID), `stop()`, and `unavailable`
for a temporary failure notice. Each button sets `data-playing`. Labels follow
the surrounding spelling or local reading-guide preference. With `ON_HINT`,
hover, keyboard focus and playback reveal the reading. Explicit `showSpelling`
overrides visibility. Bilingual titles always retain their main text.

For passive labels, use `<AnnotatedTextView inlineLayout="label" ... />` or
`inlineLayout="single-line"` to keep the base on one line. Both layouts inherit
the surrounding font size and allow guides to wrap independently. Set
`--lingop-guide-size` (default `12px`), `--lingop-guide-color` for speech buttons,
or use `astyle.mainTextCSS` and `astyle.spellingCSS` to style the two rows.
The existing `inline` boolean keeps its sentence layout. `spokenText` on
`AnnotatedTextView` overrides the text for the play button, imperative handle
and opt-in preload without changing the visible annotation or exports.

## Bilingual annotated text in Next.js

`BiTextView` renders a localization and its source text together, annotates
whichever side is the focus language, and owns its annotation, speech, copy,
image-download, word-detail, and feedback controls. It requires
`LingopClientDataProvider`, `OATDataProvider`, and
`UserLingoPrefsDataProvider` above it:

```tsx
import { BiTextView } from "lingop/ui/next";
import "lingop/ui/next/annotated-text.css";
import "lingop/ui/next/bi-text-view.css";
import "lingop/ui/next/l10n-word-detail-content.css";
import "lingop/ui/next/l10n-word-detail-popover.css";

<BiTextView
  localization={localization}
  guiLang={guiLang}
  focusLang={focusLang}
  showGuiLangText
  contentContext="LIMITED_TEMP_ANON"
/>
```

Lingop session-caches transient annotations through its shared client. A
consumer that needs cross-session persistence can load its stored value into
`preparedFocusA8n` and save newly generated values from `onAnnotated`; storage
keys, migrations, and eviction policy deliberately remain consumer-owned.

## Spelling-system picker in Next.js

`SpellingSystemPicker` is the reusable picker content without a dialog or
dialog trigger. Consumers remain responsible for placing it in their own page,
sheet, or dialog and closing that surface from `onDone`:

```tsx
import { SpellingSystemPicker } from "lingop/ui/next";
import "lingop/ui/next/annotated-text.css";
import "lingop/ui/next/spelling-system-picker.css";

<SpellingSystemPicker
  lang={focusLang}
  guiLang={guiLang}
  onDone={() => setPickerOpen(false)}
  showPreviewAudio
/>;
```

Render it beneath `OATDataProvider` and `UserLingoPrefsDataProvider`. OAT
provides localized interface text and the static example annotation; the
preferences provider supplies and persists the selected system. The preview
uses Lingop's `AnnotatedTextView`, so its browser/cloud voice configuration is
the same as any other Lingop ATV. `SpellingSystemPickerAsSegment` provides the
existing compact three-option variant.

## Speech/TTS in Next.js

```ts
import { speechSynthTTS } from "lingop/ui/next";

await speechSynthTTS.initSpeechSynthTTS(); // Optional browser-tab preload.
await speechSynthTTS.speak({
  text: "hello",
  lang: "en",
  apiVoiceAccessProfile: "ONE_PER_LANG",
  contentContext: "LIMITED_TEMP_ANON",
});
```

To load speech on demand, import `lingop/ui/next/speech-synth-tts` (`import("lingop/ui/next/speech-synth-tts")`), not `import("lingop/ui/next")`. A dynamic import of the barrel brings in all of Lingop's UI, including the English lemmatizer's 1.3 MB word list.

For English word explanations that contain Cantonese or Japanese words, pass
`embeddedLang` explicitly so Han characters use the learning language rather
than the English voice's language guess:

```ts
const abortController = new AbortController();
await speechSynthTTS.speak({
  text: "Contraction of 嘅呀, meaning it is so.",
  lang: "en",
  embeddedLang: "yue",
  apiVoiceAccessProfile: "ONE_PER_LANG",
  contentContext: "LIMITED_TEMP_ANON",
  signal: abortController.signal,
});
```

English and embedded CJK fragments play in order using each language's preferred
voice and the same access profile. `embeddedVoiceOverride` selects an available
voice for the embedded words without saving a preference; `voiceOverride` still
selects the English voice. `signal` stops the whole sequence, including pending
cloud playback. Existing calls without `embeddedLang` keep their single-language
behavior. This currently supports English explanations with Japanese, Cantonese,
or Chinese scripts; Latin-script language pairs need explicit word boundaries
and are left unchanged. Use this for dynamic TTS, not a reference to an existing
recording. The pure `segmentSpeechText` helper is also exported from
`lingop/speech` for other platform adapters.

`onLoadingChange(isLoading)` reports voice discovery, cloud metadata and audio
buffering. It becomes false on browser utterance start or cloud audio `playing`,
true on audio `waiting`, and false on completion, error or cancellation. Apps can
use this optional callback to display a loading indicator without accessing
Lingop's internal audio element.

For `MEMBER_CONTENT`, pass the app's Supabase client: `speak({ ..., contentContext: "MEMBER_CONTENT", supabaseClient })`.

## Legacy Code Migration Notes

- Keep this README.md updated
- Public exports from migrated files should keep their existing names so old callers can move gradually.
- Internal helper names, private structure, and module layout can be renamed or reworked for clarity, efficiency, and modularity.
- Retain comments from legacy code when they explain intent, tradeoffs, known limits, future work, or surprising implementation details. Trim only stale comments or comments that merely restate the code.
- Prefer small, explicit modules with narrowly scoped responsibilities.
- Keep UI code and non-UI code separate even when a legacy file mixed both concerns.
- Add runtime validation where the old data shape is known to be inconsistent or externally supplied.

## Design Decisions

### Choosing a LingoProcessor backend

`backendTarget` is optional and accepts `"production"`, `"staging"`, or `"gcloud-run"`.

| Selection | Destination |
| --- | --- |
| `"production"` (default) | Cloud Run at `https://lingoprocessor-v20-mnykwbetrq-uc.a.run.app` |
| `"staging"` | Existing Replit development URL (`BE_API_STAGING_URL`) |
| `"gcloud-run"` | Same Cloud Run service as `"production"` |

With no explicit target, `useStagingBackend: true` selects staging and `false` selects Cloud Run. An explicit
`backendTarget` takes precedence over that legacy flag, including explicit
`"production"` with `useStagingBackend: true`. Invalid target strings throw instead
of silently selecting another backend.

```tsx
<LingopClientDataProvider supabaseClient={supabaseClient}>
  <App />
</LingopClientDataProvider>
```

The same option is accepted by `createLingoDataClient`, annotation/translation
helpers (including sign-language translation), speech options, dictionary word
generation, and OAT/prebake build services. For custom API calls, pass the full
selection to `getBEApiBaseUrl` from `lingop/core`:

```ts
const { backendTarget, useStagingBackend } = useLingopClientData();
const baseUrl = getBEApiBaseUrl({ backendTarget, useStagingBackend });
```

Build CLIs accept `LINGOP_BACKEND_TARGET=gcloud-run`; it takes precedence over
`LINGOP_USE_STAGING_BACKEND`. Leaving both unset uses Cloud Run.
`BE_API_GCLOUD_RUN_URL`, `BackendTarget`, and `parseBackendTarget` are exported
from `lingop/core` for configuration integrations.

Backend API request deduplication, public annotation batches, cached localization
results, voice lists, and generated audio metadata distinguish the resolved
backend URL. Changing the React provider's selection creates a new data client.
For non-React code, create a new client for each target and keep caller-owned
annotation/translation cache refs separate. Direct Supabase caches still follow
the injected database client; backend selection does not select a new database.

Cloud Run currently uses the existing live accounts and data. Adding support in
this library does not move consumer traffic; consumer configuration changes and
deployment are separate migration steps. Keep the legacy staging URL intact so
existing development reachability checks and saved staging toggles keep working.

### Client architecture

- Supabase is dependency-injected because runtime setup differs across browser, SSR, and React Native. This package does not instantiate Supabase.
- Public APIs accept Supabase clients loosely and cast internally to a small runtime shape. This avoids pushing Supabase's deep generated query types into app code while keeping row validation at module boundaries.
- `createLingoDataClient()` owns annotation and translation caches per client instance, matching the old context behavior without React state. Apps should reuse the same instance across normal user navigation to preserve cache continuity.
- Supabase user id and access token are derived from the injected Supabase client via `auth.getUser()` and `auth.getSession()` when owner-specific operations need them.
- External backend selection uses `backendTarget`, with backward-compatible `useStagingBackend` fallback; production is the default.
- Context-private lookup helpers remain modular inside this package, but package consumers should prefer `createLingoDataClient()` for annotation/localization workflows.

## Current Modules

- `src/core/backend-api.ts` contains shared backend API URLs and target selection for external backend calls, including opt-in `gcloud-run` support.
- `src/core/annotation/api-client.ts` calls the backend `/api/annotate` endpoint with short-window batching and in-flight request deduping.
- `src/core/annotation/converters.ts` converts between raw annotation entries and frontend-friendly annotated text structures.
- `src/core/annotation/fetch-annotation.ts` orchestrates annotation lookup across caller-provided in-memory cache, public annotation API, optional caller-provided Supabase client, and backend annotation generation. 
- `src/core/annotation/types.ts` contains the annotation types extracted from old `globals.d.ts` files.
- `src/core/emojify.ts` ports the legacy emoji-gloss generator and black/white emoji compatibility helpers. Emoji rows use a shared module cache.
- `src/core/language/` contains language metadata, script metadata, localized language names, OpenAI voice metadata, and language lookup helpers. Large metadata tables live under `src/core/language/data/`.
- `src/core/lingo-data-client.ts` is the platform-neutral successor to old `LingoDataContext`. It owns annotation and translation caches and exposes localization, translation-cache, annotation, re-generation, and re-annotation methods.
- `src/core/misc.ts` contains platform-neutral utility functions ported from old `utils/misc.ts`. Browser image behavior remains outside the core surface.
- `src/core/sb-words.ts` ports the legacy Supabase `words2` cache, core-word checks, and one-word gloss generation through a shared module cache.
- `src/core/translation/` contains platform-neutral translation types and internal table/localization helpers used by `createLingoDataClient()`.
- `src/core/user-word-exposures.ts` contains the platform-neutral Supabase helpers for creating, reading, incrementing, and deleting per-user word exposure rows. It is exported from `lingop/core`.
- `src/core/user-word-streaks.ts` contains internal helpers used by the shared word-streaks provider. It is intentionally not exported from `lingop/core`; app code should use the provider/hooks from `lingop/react` or the platform wrappers.
- `src/core/word-explicitations.ts` loads and filters Supabase `word_explicitations` rows through a shared module cache.
- `src/core/word-lists.ts` loads public Supabase word-list source and localization rows through shared module caches.
- `src/ui/next/cookies.ts` contains browser cookie helpers separated from platform-neutral core utilities.
- `src/ui/next/annotated-text-image.ts` lazily loads `html2canvas` for the annotated-text ref's image-data and download methods.
- `src/ui/next/bi-text-view.tsx` contains the interactive bilingual localization-and-annotation component originally designed for CL Translate.
- `src/ui/next/spelling-system-picker.tsx` contains the dialog-agnostic full and compact spelling-system pickers. Consumers own dialog presentation and lifecycle.
- `src/ui/next/speech-synth-tts.ts` contains browser/Next speech synthesis helpers exported from `lingop/ui/next`.
- `src/ui/next/user-word-streaks.tsx` contains the Next user-word-streaks provider and hook exported from `lingop/ui/next`.
- `src/ui/react-native/` is reserved for React Native-specific UI helpers.

### Preparing V3 word-list pages

`prepareWordListsV3()` from `lingop/prebake/build` is the explicit V3 build-time
entry point. Existing `prebake-preflight` configurations continue to use V2 until
their consumers migrate; there is no global default switch or duplicate V3 CLI.

Pass a configured `createLingoDataClient()`, the curated `rootListId`, `focusLangs`,
`guiLangs`, and a persisted `WordListsV3Enrichment` cache. The returned catalog has
language-owned lists, ordered word rows, child IDs, localized titles, annotations,
complete interface glosses, and emoji. Consumer URL slugs, images, HTML, SEO and
publication remain outside Lingop. Missing content counterparts are omitted;
underscore-prefixed organizational nodes without words may bridge a shared root.
Dangling edges and cycles fail preparation. No source/localized position matching,
word deduplication, re-explicitation, or V2 table fallback is performed.

Annotations are keyed by exact language/text and glosses by complete English gloss
and GUI language, retaining alternatives such as `eye / mom's dad`. Existing
human-verified SBWords and word explicitations take precedence. Optional `services`
(the existing `PrebakeBuildServices` values, including the build-only private key)
lets missing interface glosses use bounded build translation batches instead of
the anonymous per-word generation endpoint. `fetchAndGenGloss` now accepts
`generateIfMissing: false` to return null on an SBWord cache miss; its default
behavior is unchanged. Explicitation display can still resolve its emoji.

List data is refreshed each run. Enrichment is retained until the consumer removes
selected entries for editorial refresh; no automatic wording rewrite occurs.
Use `checkpoint(cache)` to persist completed batches atomically and `report()` for
progress. A failed batch waits for its other requests and checkpoints completed
work before reporting the error, so retries can reuse it. Missing English word
glosses fail before downstream translations or emoji requests. Missing required
annotations or glosses fail the build before publication.
The consumer must publish a fresh build to expose list edits to a static site.

#### GlossTipLang eligibility

`getWordListGlossTipLangsV3(metadata, listId)` and the reusable
`createWordListGlossTipLangResolverV3(metadata)` are exported from `lingop/core`.
Every list supports English. A family with more than one language also supports
all its family languages, including the anchor's language. A standalone Cantonese
list therefore supports only English; adding a Japanese variant allows English,
Japanese and Cantonese. Parent/sublist relationships grant no extra support.
This policy expresses eligibility, not translation completeness or review status.

V3 preparation intersects that policy with the consumer's `guiLangs` before any
enrichment. It follows eligible public branches and emits `glossTipLangs` on each
prepared list. Consumers must filter their navigation, descendant traversal,
direct routes and language links using those prepared languages. A shared child
may remain reachable through another eligible branch. Read-only list APIs and
the V2 pipeline keep their existing behavior.

Only eligible words contribute to each GlossTipLang's translation requests.
Annotations remain shared by exact focus language/text, and translations by
English gloss/target language. Existing enrichment is retained, even when a list
is no longer public, but it never grants publication or GlossTipLang eligibility.
For English labels without an English list variant, preparation reads stored
`words2` title glosses through `client.getSBWordsForWords`, restricted to the
required titles and directions. Missing labels fail before word enrichment; no
title/list variant is generated. The full `LingoDataClient` supplies that method automatically.
Family lookups reuse `createWordListL10nResolverV3(metadata)` rather than rebuilding
an index for every title; existing one-off `resolveWordListL10nV3` calls still work.

### Camp Lingo memberships

`lingop/billing` exports `getCampLingoTier` and `hasCampLingoAccess`. Core grants
paid access to ready-made learning apps; Plus also grants Translate & Learn fast
translations. Existing Camp Lingo and complimentary subscription products map
to Plus. Unknown products fail closed. Always enforce costly access server-side.

`CampLingoPricing` from `lingop/ui/next` supplies Free/Core/Plus comparison,
fixed-currency prices from the billing service, sign-in, Checkout, upgrades,
renewal-time downgrades, and billing management. Buyers outside the nine fixed
currency markets see USD reference prices, while Checkout starts from the AUD
price so Managed Payments can offer eligible local currencies. The currency
selector labels this automatic mode separately; choosing any of the nine fixed
currencies (including USD) uses that currency's fixed price. Existing memberships
retain their subscription currency. Browser time zone identifies the market,
with browser-language region used only when no regional time zone is available.
`guessCampLingoCurrency()` still returns USD for the visual fallback;
`guessCampLingoFixedCurrency()` returns `null` for this reference-price mode. Import
`lingop/ui/next/camp-lingo-pricing.css` once. Place it under the existing
`LingopClientDataProvider` and OAT provider (or supply `onSignIn` for your own
auth dialog). Pass `translate={OAT}` for localized feature copy.

```tsx
<CampLingoPricing guiLang={guiLang} translate={OAT}
  recommendedTier="plus"
  plans={{ core: { disabled: true, reason: OAT("Core supports the other Camp Lingo learning apps.") } }} />
```

Each plan supports `hidden`, `disabled`, `reason`, and additional `features`.
Disabled plans remain visible with an Unavailable badge and no action button.
Current paid plans are labeled in the card; subscribers manage cancellation
through the single Manage billing action. The Free card is informational and
never shows a CTA; consumers keep their normal close control for pricing dialogs.
Use `recommendedTier="core"` for static learning apps. Checkout returns to the
originating app, and the provider reconciles membership before refreshing
entitlements. For local/sandbox testing, set `apiBaseUrl` on the component and
`billingApiBaseUrl` on the provider to the same test billing service. Never ship
a Stripe secret to a consumer; only the centralized billing server uses it.
Normal localhost consumers can use the default production billing service:
the central service allows exact loopback origins and return destinations,
including development ports. The same verified-user authentication applies.

Set `linkToTranslateApp={false}` when embedding `CampLingoPricing` inside Translate & Learn. Other consumers link mentions of the app to `https://translate.camplingo.com` in a new tab by default. Translations retain the `{_TRANSLATE_APP_}` placeholder so the component can render the brand and link safely.

#### Funnel analytics

Pass `onFunnelEvent(stage, details)` to measure the pricing → sign-in → checkout
funnel with your own analytics. Lingop sends no analytics itself.

| Stage | When |
| --- | --- |
| `pricing_ready` | The price catalog first loads (once per mount) |
| `plan_selected` | A Core/Plus checkout button is pressed (signed in or not) |
| `auth_shown` | A signed-out visitor is sent to sign in (built-in form or `onSignIn`) |
| `auth_completed` | Sign-in finishes while that request is pending |
| `auth_back` | The visitor leaves the built-in form with Back to plans |
| `checkout_requested` | A signed-in checkout request starts |
| `checkout_redirect` | Just before leaving for Stripe |
| `checkout_failed` | A checkout request fails |
| `billing_error` | Any billing error becomes visible |

`details` is an allowlist: `selected_tier`, `currency` (the displayed catalog
currency, not the charged currency) and `destination` (`checkout` or
`billing_portal`, on `checkout_redirect`). It never contains user IDs, emails,
tokens, error text or billing URLs, so a consumer can forward it as is. Billing
management, downgrades and undoing a scheduled change are not reported.

The callback cannot block billing: thrown errors and rejected promises are
ignored. Before `checkout_redirect` navigates away, the component waits for the
returned promise for at most `CAMP_LINGO_PRICING_FUNNEL_REDIRECT_WAIT_MS`
(1000 ms), so an analytics flush can finish without delaying checkout for long.
Repeated clicks and re-opened sign-ins produce repeated events; build funnels on
unique visitors rather than raw counts.

```tsx
<CampLingoPricing guiLang={guiLang} translate={OAT}
  onFunnelEvent={async (stage, details) => { track(stage, details); if (stage === "checkout_redirect") await flushAnalytics(); }} />
```

### Shared Word Lists V3 title and label UI

`createWordListTitleResolverV3(metadata, glosses)` in `lingop/core` resolves the
list's own title when languages match, then its anchor family's target-language
title, then a saved full-title gloss, then a saved base-title gloss with its
counter retained. Missing translations return `null`. Verified glosses win over
unverified entries, then the newest stored row wins. Titles are never generated
by this display path.

`loadWordListTitleGlossesV3(client, metadata, [{ list, langs }])` reads only fallback
directions requested by the caller. Lists with language-family titles require no
gloss reads. Current clients use small, paginated `getSBWordsForWords` queries,
preserving case/whitespace matching and saved-gloss priority. These reads share a
bounded five-minute cache per Supabase client, including concurrent requests;
failures remain retryable and `clearSBWordsCache()` clears it. Older adapters
that supply only `getSBWordsForLangDir` remain supported, and that dictionary API
is unchanged. Pass already-filtered public lists and supported GlossTipLangs; the
loader does not expand availability. `prepareWordListsV3` uses this same rule.

`BilingualWordListTitle` from `lingop/ui/next` renders prepared or live labels,
with GUI/source ordering, inline/stacked layout, language attributes, counters,
and distinct loading/missing states. Same-language labels render once. It does
not fetch data or require a provider.

`WordListsSelectorV3` and `WordListViewV3` accept a caller-authorized Word Lists V3 tree,
metadata, title glosses and current languages. They preserve numeric list IDs,
actual-word progress, selection, details and streak actions. They use the shared
label and existing emoji/word-chip services, never the Word Lists V2 tables or Prebake
provider. Consumers still own public/staging selection, routes and access checks.

The unused Word Lists V2 `WordListsSelector`, `WordListVisualLeafNode`, and
`WordListView` exports and their component prop types have been removed. Their
stylesheet paths remain available because the Word Lists V3 components use them.
Word Lists V2 data APIs and the preparation CLI remain available. Adopting
Word Lists V3 requires numeric IDs and language-owned word/child data; old string
list keys and aligned Word Lists V2 caches are not interchangeable. No database
migration or automatic consumer data switch occurs when installing this release.

## Contextual Japanese pronunciation

Use `getAnnotatedSpelling(annotation, spellingSystem)` from `lingop/core/language` for a complete annotation. It returns `text` plus per-token parts containing `chars`, `spelling`, `sourcePartIndices` and `unresolved`. Source annotations, glosses and word boundaries are never rewritten. WanaKana performs kana/romaji conversion; the shared adapter carries neighbouring kana context and retains alignment for doubled consonants, contracted kana, n separators and long vowels. Foreign-sound katakana use Hepburn spellings (フィンランド → `finrando`, ティモール → `timooru`, ヴァヌアツ → `vanuatsu`, イェメン → `yemen`, クァ → `kwa`) and long vowels stay doubled (ニュージーランド → `nyuujiirando`), not macrons. An indivisible multi-character source reading remains indivisible. Missing kanji readings remain unresolved, while kana can read themselves.

English web readers default to Camp Lingo Phonemes, One Accent, US, with spelling shown on hint. A saved visibility preference takes precedence. The shared picker stores independent choices for One Accent, the Accent Diff pair, and Camp Lingo Diacritics in browser local storage. To prepare the same display outside the picker, pass an English reading to the formatter:

```ts
const spelling = await getAnnotatedSpelling(annotation, SpellingSystem.EN_CL_PHONEMES, {
  mode: "diff", source: "us", target: "british",
});
```

Use `{ mode: "one", accent: "us" }` for a single accent. US uses the annotation’s first dictionary reading and falls back to the US rules for missing readings. The original token retains its gloss and the prepared result keeps the full target reading in `text`.

In the Next.js view, One Accent and Accent Diff keep the letters together and draw a curved guide between each visible hint and its letters. The curve uses the hint color at 60% opacity. Hints share a baseline across each line and use 75% of the main text size. Longer hints use condensed Noto Sans and can extend into unused space above neighboring letters. Spelling-only views retain the full-size target reading.

Pass the result as `preparedSpelling` to the Next or React Native `AnnotatedTextView` for build-time/SSR formatting. Both also accept an explicit `spellingSystem`; the Next view otherwise uses existing preferences. The Phaser view accepts the same prepared model as its final constructor or `setAnnotatedText` argument. Live Next rendering, `getSpelling()`, HTML-table exports and prepared renderers share the same conversion. Duplicate ruby is hidden only in the display layer; the full pronunciation remains available for copy/export and spelling-only views.

`getSpellingContent` remains compatible for standalone parts, but cannot infer neighbours that were not passed to it. Sequence consumers should migrate to `getAnnotatedSpelling`; do not concatenate or overwrite their original `phoneticToken` to work around Japanese context.

Word-reading selection (e.g. the reading of 太 in 太巻き) remains the annotation producer's responsibility. Lingop converts the supplied reading; it does not embed vocabulary-specific corrections.

### Local annotation dictionaries

`lingop/annotation-assets` is an opt-in, worker-safe loader for the separate
Japanese and Cantonese browser engines. Use HTTPS or localhost for Web Crypto.
Keep a single initialized engine per worker. Stop the worker when switching
languages. No React provider or Lingop server credentials are required.

```ts
import { loadAnnotationAssets } from 'lingop/annotation-assets';
import { createBrowserAnnotator } from 'ja-snap-annotator/browser';

const japanese = await createBrowserAnnotator(await loadAnnotationAssets({
  language: 'ja',
  onProgress: progress => postMessage(progress),
}));
const tokens = await japanese.annotate('明日は何時に会いましょうか？');
```

For Cantonese use `yue-snap-annotator/browser` with `language: 'yue'`.
The loader reports dictionary preparation before engine initialization. Wait
for the factory to resolve before displaying a ready state. Pass an AbortSignal
as `signal` to cancel loading. Progress includes both cached and fetched bytes.

Each compatible v1 manifest is checked at most daily on initialization unless
`refresh: true` is supplied. A failed update falls back to the last complete
verified IndexedDB pack. Unavailable storage permits a direct download. Each
pack exposes its version, initial words2 snapshot, notices URL and source.
The snap engines independently refresh vocabulary using their existing API.
Expose the notices URL to users and retain the data attribution.

Japanese compact dictionaries require an explicit `manifestUrl` ending in
`/v2.json` or `/v2-X.Y.Z.json`. The loader reconstructs each written form
from its reading segments, preserving the v1 engine API. Compact packs
default to two concurrent transfers, starting with readings and the
tokenizer. Set `concurrency: 1` for sequential loading. The v1 default and
Cantonese behavior stay unchanged. With `preferBrotli: true`, browsers with
native Brotli stream decoding can use optional .br files. A failed transfer,
digest or decode retries just that file as gzip. Each file is checked against
its own size and digest. A saved pack may contain both codecs. Progress can
include bytes from a failed attempt. Separate URLs keep v1 and v2 independent.

The publisher accepts `--compact` for a dedicated Japanese v2 publication.
It checks decoded Brotli data against gzip, verifies the uploads and updates
only the v2 manifest. Publish compressed bytes as binary objects without
an HTTP Content-Encoding header. Existing workflows continue using v1 until
a reviewed publisher and a compatible client are selected for a release.

The release workflows pin `scripts/publish-annotation-assets.mjs` to a reviewed
Lingop commit. It uploads only allowlisted files, verifies bytes, retains an
immutable manifest per release, then conditionally replaces the live v1 manifest.
