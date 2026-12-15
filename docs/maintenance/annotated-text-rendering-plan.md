# Lingop annotated text rendering upgrade

**Proposed implementation and verification plan · 13 December 2026**

Source review against Lingop `v0.8.3` at `36afb4b`. The checks below are planned work. Capture fresh baselines before implementation.

## Decision

Keep `AnnotatedText` as the input and the existing views as the entry points. Give every renderer the same decisions about content and alignment. Leave layout, interaction and platform accessibility with the renderer. A consumer should normally choose its phonetic guide and use the defaults.

Aim for **two additive public changes** on the React web view, a single `inline` boolean and `ref.current.whenReady()`. Prove both in real consumers. Keep the shared presentation model internal. Use existing `astyle`, `astyle.css`, scoped selectors and `ALWAYS`, `ON_HINT`, `NEVER`. Defer additional typography options, token styling callbacks, constructors, wrapping switches and compact or ruby modes.

| Order | Independently reviewable change | Evidence needed to proceed |
| --- | --- | --- |
| 0 | Freeze inputs and record current behaviour | Reproducible app, package and print baselines |
| 1 | Correct pronunciation-only colour | Computed colours and readable exports in light and dark themes |
| 2 | Consolidate shared logic in small steps | Matching content, geometry and interactions on unchanged consumers |
| 3 | Add opt-in inline flow | Valid markup, useful line breaks and accessible labels in real hosts |
| 4 | Expose readiness and remove spelling polling | No stale copies, hanging waits, incomplete images or leaked timers |
| 5 | Adopt in Activity Packs and CL Translate | Verified app changes, including both paper sizes |
| 6 | Review `kanjiOnly` and standalone output | A recorded compatibility decision backed by real before/after examples |
| 7 | Qualify the packaged build and roll out in waves | Reviewed comparisons, documented exceptions and a tested way back |

The two pilots exercise different risks. Activity Packs needs correct print layout and Japanese word coverage. CL Translate needs the latest pronunciation as soon as it is available. Verify both against the candidate before shipping.

Treat these as separate commits. A regression in inline layout should be reversible without losing the colour fix. Keep renderer refactoring separate from deliberate changes to what learners see.

## 0 · Establish the baseline

- [ ] Refresh the consumer inventory under `projects`, `tmp-pocs` and relevant foundations. Check manifests, lockfiles, resolved packages, local archives, links, compiled-file imports, wrappers, CSS selectors and build scripts. Record the app commit, any local changes, fixtures, package hash, Node and package manager versions for every run. Keep unrelated work intact.
- [ ] Exercise **A** with each consumer's existing dependency, **B** with stock Lingop 0.8.3 and **C** with the candidate in an isolated copy. Hold application source, data and browser settings fixed. Activity Packs already starts at B. For older pins, A→B identifies previous release drift, B→C isolates this work, and A→C is what the user will see. If B cannot build, record why and compare the smallest compatible fixture as well as the actual app. Repeat C with consumer migrations as a separate comparison.
- [ ] Package C from an isolated Lingop build. Verify the resolved module and lockfile in each test installation. Test the shipped archive even where development uses links. Keep the unmodified 0.8.3 build available for the linked iOS app and the offline generators before touching `dist`.
- [ ] Freeze local, non-personal fixtures for translations, annotations, saved preferences, progress, voices, images, glosses, fonts and game seeds. Stub remote data and speech deterministically. Keep one cold-load pass with delayed and failed resources. Disable analytics and use disposable storage. Run the same cases twice on the baseline to identify unstable screenshots.
- [ ] Create a small Lingop browser fixture page with paired examples, including both default and application CSS. Reuse each app's real screens for integration checks. Record before/after screenshots, semantic output, computed styles, DOM bounds, accessibility snapshots, console errors and export files using the verification procedure below.

## 1 · Fix the hardcoded colour first

In `src/ui/next/annotated-text.tsx`, `TokenSpellingTextSpan` forces black when `showMainText` is false. Keep its existing size calculation. Prefer an explicitly supplied `spellingColor`, then an explicitly supplied `mainTextColor`, then Lingop's existing default. Resolve this before merging defaults so an implicit black value cannot mask a consumer choice. Preserve normal two-row styling.

- [ ] Test default black, a custom spelling colour, main colour alone, both colours, `inherit`, `currentColor` and a CSS variable. Check hidden main text, gloss-only clues, both rows hidden and regular two-row output.
- [ ] In Lingodex, temporarily remove only the compensating dark-mode override in the test copy. Verify the lesson, settings picker, unfamiliar words and light word-detail cards. Check flashcard backs and CL Print. Test the image export separately because the clone currently gets a white background outside its theme ancestor. Preserve contrast and resolved colours there too.
- [ ] Remove redundant consumer CSS only with the dependency update that makes it safe.

## 2 · Share the presentation logic

Start with `src/ui/annotated-text-model.ts`, `src/ui/annotated-text-utils.ts` and `src/core/language/spelling-display.ts`. These already centralise important pieces. Extend them in place and delete duplicate decisions as each renderer switches.

1. **Normalise once.** Extend `prepareDisplayText` and retain the original annotation for callers. Preserve source text, token and phonetic-part indices, original morphemes, explicit line breaks and word boundaries through linearisation, disambiguator removal and grouping. Never mutate caller data. Keep punctuation with neighbours and retain blank lines.
2. **Resolve spelling once per input.** Preserve explicit choice, source readings via `null`, prepared spelling, provider preferences and the existing standalone fallback. Validate language, selected system, accent, token alignment and available source identity. Test a revised reading with unchanged surface characters. Derive kana-only spellings even without backend phonetics. Preserve source fallback for unknown kanji.
3. **Derive display and export from the same result.** Keep complete pronunciation available for copying, speech and table export. Derive visible parts, hidden duplicate readings, spacing, gloss text, emoji fallback and hint visibility separately. Keep interactive hint state, permissions, data fetching and speech outside the pure code. Reserve blank rows only where needed for alignment.
4. **Migrate incrementally.** Compare React web and standalone HTML first, then React Native and Phaser. Preserve equivalent readings across supported features while keeping native text, browser markup and Phaser objects appropriate to each platform. Keep HTML synchronous for source, Japanese and matching precomputed readings. Keep React, browser globals, native bridges and Phaser out of the standalone dependency graph.
5. **Preserve observable contracts.** Keep current exports, refs, gesture handlers, class names, data attributes, CSS variable support, fonts, image and spreadsheet output. Test the existing `.token-group > .token`, `.token > .main-text`, `.token-phonics`, `.phonic` and `.phonic-spelling` relationships. CL Print measures these elements. Several games style them directly.

### Language fixtures

Use known expected readings as well as comparisons between renderers. Two renderers sharing a bug can still agree.

| Fixture | Assertions |
| --- | --- |
| Japanese mixed scripts | 向かい → `mukai`, パン屋 → `pan'ya`, スーパー → `suupaa`, 乗り物 → `norimono`, 忘れ物 → `wasuremono`, バス乗り場 → `basunoriba`. Assert the base for each part, including the apostrophe and long vowels. |
| Japanese boundaries | Check 学校, contracted sounds, a small っ at a part boundary, an annotated numeral, missing readings, kana-only input, identical readings, punctuation and multi-line fragments. Test all three systems, source, off and spelling alone. |
| Cantonese and Mandarin | Check Jyutping, Yale, IPA, Pinyin and Bopomofo on supported data. Preserve tone marks, fonts, characters, spaces and authored overrides. |
| English | Test complete and accent-difference views, same-letter cues, curved guides, compact hint widths, unresolved words, hyphens, space widths and spelling-only export. |
| Other scripts | Exercise Korean join markers, Arabic right-to-left text with English glosses, templatic morphemes, combining marks, non-Latin punctuation, emoji direction and colour/monochrome fallback. |

## 3 · Make inline text part of the surrounding sentence

`astyle.css` styles the inner view. It cannot change the full-width wrapper or make nested `div` elements valid inside a paragraph. This is the case for a small structural API.

- [ ] Add `inline?: boolean` on the web view, defaulting to today's layout. Use phrasing elements throughout the inline branch, including loading, lines, groups, tokens, glosses and action slots. Reuse the same token implementation. Keep the component's CSS hooks and honour the caller's colours and sizing.
- [ ] Allow the browser to flow surrounding text on both sides. Keep the base and reading stacked in a small inline flex box. Break at natural boundaries, preserve explicit breaks, spaces and punctuation, and handle a single overlong word in a narrow host. Keep the surrounding sentence free to wrap. Verify that game-specific shrinking and part wrapping still work. Start without a wrapping prop.
- [ ] Try the view in a paragraph, heading, short answer, link and button. Ensure embedded labels are passive by leaving `showActionPlayAudio` off and omitting the word-detail handler inside interactive parents. Keep independently actionable content outside such hosts. Assert one accessible label, no duplicate pronunciation, correct focus order, valid server markup, no hydration repairs and working keyboard and touch actions.
- [ ] Check the main-text baseline against adjacent Latin and Japanese text, mixed direction, tall glosses, loading and multiple wrapped lines. Verify that toggling the guide preserves selection and neighbouring text. Test `annotated-text-image.ts` against a multi-line inline fragment. Capture only the annotation with its actual wrap width. Recheck table export.

## 4 · Expose one readiness mechanism

Proposed web contract on `AnnotatedTextViewHandle` — `whenReady(): Promise<void>`. Call on a mounted view with content after the input change has committed. Preserve the existing synchronous `getSpelling()` and all existing export signatures. Check structural typing of consumer mocks and wrappers before finalising the handle change.

| Event | Required outcome |
| --- | --- |
| Current content | Wait for the current spelling, visible gloss and emoji work, relevant fonts and images, then a committed layout that can be measured. A prepared or previously settled view resolves promptly. Hidden hints, unrelated page requests and speech playback do not hold the page open. |
| Optional resource fails | Commit the normal visible fallback and settle. A missing required result or a stalled render must fail with an actionable bounded error. Never mark a partially loaded image as complete. |
| Text, guide, visibility or styling changes during a wait | Invalidate the affected revision. Reject obsolete waits with `AbortError`, discard late completions and let the caller retry the latest committed view. Do the same cleanup on unmount. |
| Repeated calls, Strict Mode and many cards | Share pending work for a revision. Clean up listeners, frames and any failure timeout on all paths. Test a loading placeholder without an attached ref. The host waits for its own content and expected number of mounted views before collecting promises. |

Use completion of actual work and React commits. A fixed delay is unsuitable as evidence of readiness. Keep the view responsible for its content. The caller still owns later resizes, pagination, virtualisation and external assets.

1. Replace the 100 ms `getSpelling()` interval in Lingop's `src/ui/next/bi-text-view.tsx` with an internal subscription to the same resolved spelling state. Clear stale text on change. Enable Copy Spelling as soon as current text exists, independent of font and image work. Keep copy feedback timing separate.
2. Have `requestImageData` and `requestDownloadImage` await readiness internally. Verify the revision again before delivering the result. Check cloned styles, font loading and image decoding in the capture path. Keep text and table exports independent of visual layout.
3. Test delayed conversions resolving in reverse order, already prepared content, failed gloss and emoji requests, guide changes during capture, rapid remounts and repeated exports. Assert no idle polling or outstanding work after teardown. Exercise a real batch of cards and measure time to usable output.

## 5 · Pilot adoption

### Activity Packs · `admin-activity-packs-hpw` · 0.8.3

- [ ] Start with the original `ja-travel` functional reading examples as regression fixtures for both the interactive editor and standalone handouts. Trace the input annotation through the selector, displayed parts and printed result. Include saved choices, the default labelled Hiragana, Katakana, Romaji and worksheets with readings turned off. Languages without a guide should retain their current toolbar.
- [ ] Start the migration with `TravelReading` in `components/logic-grids/travel-worksheet.tsx` and the equivalent binder worksheet path. Pass the entire annotated word through Lingop. After conversion, `travelRuby` still requires an authored reading over a kanji or digit. That loses the kana in `向かい` and `パン屋` and all of `スーパー`. Check all four Japanese travel grids, including titles, prompts, clues and answers. Count partial and skipped readings against the current saved data before and after.
- [ ] Expand in separate batches to Secret Code, riddles, headings, answer fragments, Japanese vocabulary and emoji cards, matching, glossaries and static captions. Inventory all saved annotations at execution time. Retain intentional blanks, withheld readings, repeated-word rules, cipher positions and answer-key distinctions. Keep working React and standalone paths as controls. Use existing style hooks for compact labels.
- [ ] In `components/puzzles/flashcards.tsx` and `lib/puzzles/download-html-element.ts`, await mounted views before measuring. Remove only the sampling or selector checks that this replaces. Preserve page fitting, late host resizes and non-Lingop image handling. Confirm the final page contains every expected card once.
- [ ] Run `pnpm test`, `pnpm test:editor` and `pnpm run build:guide` in a disposable copy. Render all current worksheets at A4 and Letter, including answer keys, colour and monochrome. Check page counts, headers, folios, clipping, word banks, cards, glyphs and guide changes in the actual PDFs. Compare against fresh baselines and explain every pagination difference.

### CL Translate · `cl-translate` · 0.8.1

`components/cl-translate/BiTextView.tsx` already delegates to Lingop's `BiTextView`. Preserve `preparedFocusA8n` and the `onAnnotated` cache boundary. Run the candidate through the wrapper and check cold fetch, cache hit, delayed response, offline fallback, rapid language and preference changes, Copy Text, Copy Spelling, feedback, speech, detail panels and image download. Verify copied text against the current result and inspect the downloaded image. Add a repeatable browser scenario alongside type checking and the production build.

Once the mechanism lands, update CL Translate's dependency and lockfile to the verified release and rerun these checks. If distribution is pending, add a README note in CL Translate identifying the implementing commit, the pinned version's behaviour and the upgrade steps. Explain that the wrapper inherits spelling updates and direct view refs can await `whenReady()` for local layout work. Do not claim the feature exists in 0.8.1.

## 6 · Reconsider `kanjiOnly` after the pilot

The existing standalone handout call in `public/materials/src/worksheets/handouts.js` combines source spelling, `kanjiOnly: !spelling` and topical hints. The filter in `src/ui/html/index.ts` has observable effects. In `lib/editorial/phonetic-guide.ts`, the default Hiragana choice leaves the standalone Travel pronunciation parameter unset. Distinguish that authored-source path from an explicit `JA_HIRAGANA` conversion.

These are observed readings from a local 0.8.3 standalone render with `showSpelling` set to `ALWAYS`, using the same word parts across columns. Repeat with the real handout hint rules.

| Base | Source plus current kanji filter | Explicit Hiragana, combined reading | Explicit Romaji, combined reading |
| --- | --- | --- | --- |
| 向かい | む over 向 | む over 向 | `mukai` |
| パン屋 | や over 屋 | ぱんや | `pan'ya` |
| スーパー | No guide | すーぱー | `suupaa` |
| 5 with authored ご | No guide | ご | `go` |

- [ ] Decide which differences follow from a learner choosing a guide and which are intentional author choices. Keep explicit guide defaults consistent across renderers, preserve source and hint semantics, and fix incorrect defaults in the shared display logic with language-specific tests. Never use a kanji prefilter for Romaji.
- [ ] If existing guide and hint settings reproduce every intended output, migrate callers and mark the HTML option deprecated with an example. If meaningful differences remain, retain backwards compatibility and document them. Defer removal or a visible default change to a separately reviewed migration. Avoid a new matrix of script filters.
- [ ] Keep compact rendering in the normal stacked web layout with existing sizes and spacing. Separately compare the standalone renderer's current `ruby` and `rt` output with a stacked-span prototype. Check fragment mode, escaping, `wordClassName`, existing styles and `rt` removal, text extraction, copying, accessibility, bundle cost, offline rendering and printed line heights. Ship a markup change only with demonstrated gains and a migration for those selectors. Otherwise keep the existing standalone markup. No public layout variant is needed.

## 7 · Consumer verification and rollout

### Required compatibility runs

Test these surfaces in addition to the two pilots. Check each against the actual package its app uses. A successful TypeScript build alone cannot reveal a covered glyph or a misplaced answer.

| Consumer and current source | High-risk behaviour and checks |
| --- | --- |
| `lingodex` · 0.7.992 | Exercise `components/AnnotatedTextView.tsx`, `LingoDexAnswerText`, onboarding, dark lessons, light detail panels, pronunciation-only and two-row answers, hints, audio, focus and touch. Vary answer sizes, images and action placement. Run `pnpm test` and `pnpm smoke:browser`, extending the existing first-visit scenario. |
| `guess-where-camplingo` · vendored 0.7.997 | Already uses the view. Test `UIText` and `PlaceName` with long names across four choices, expedition, journal and sharing. Check natural width, shrinking down to 0.60 before wrapping, and resizing back up. Preserve resize observation. Run `node --experimental-strip-types --test tests/*.test.mjs` and add a browser scenario. |
| `game-hidden-object-halloween` · vendored 0.7.997 | Already uses the view. `WordName` allows wrapping between phonetic parts. Inspect the fullest word strip, counts, hints, completed items, wordbook and dialogs in both orientations. Run `pnpm test`, production build and `pnpm test:layout`, including the smallest supported game window. |
| Both games | On first paint and after restoring preferences, switch Japanese between off, Romaji and Hiragana, and Cantonese between off, Jyutping and Yale. Verify prepared spellings, no stale labels, hydration, speech, hidden accessible names, `aria-hidden` and `data-nosnippet`. Preserve per-game CSS and sizing behaviour. |
| `cl-print` · 0.7.989 | Check `PrintableAnnotation` and `use-annotation-fit` against the selector hierarchy, min font size, line count, isolated short rows and overflow. Inspect Japanese sushi flashcards, dim sum posters and cheat sheets. Run `pnpm test:smoke:japanese` and `pnpm test:smoke:ui` locally. |
| `ws-puzzles-hpw` · 0.7.988 | Run `pnpm test:book`, `pnpm test:packs` and `pnpm test:lists`. Check flashcard fronts and backs, page breaks, delayed readings, downloads and generated books. |
| `lingo-trivia-ios` · linked checkout | Test with a separate copy of the linked package. Run `pnpm test` and `pnpm test:native`. Also use the iOS simulator or a device for `PlayerScreen` and `WordSheet`, dynamic type, hidden answers, taps, glosses, speech and navigation. Swift audio doubles do not exercise the React Native layout. |
| Lingop itself | Exercise settings, spelling picker, bilingual view, word details and loading fallbacks with and without providers. Mount `PhaserAnnotatedText` in a real scene with bilingual labels and buttons. Check font metrics, high pixel density, resizing, hit targets and scene destruction. No direct Phaser app was identified in this review. |

### Additional coverage and potential adopters

| Scope | What to verify or prototype |
| --- | --- |
| `cl-learn-cefr` and `cl-words` · 0.7.989 | Check missing-word questions, inert button labels, blanks, spotlight, selection and feedback. Check lists, word details and word streaks. |
| `camplingo-home` · 0.7.999 and `trivia-camplingo` · 0.7.988 | Check preview thumbnails, narrow cards, transcripts, playback and line breaks. |
| `admin-db-editor-omniaccess`, `admin-loggrid-omniaccess`, `admin-binders`, `admin-trivia-flashcards` · 0.7.988 | Open one saved editor preview, grid, document or table, and flashcard as applicable. Compare editing, hint visibility, print and export where available. |
| `tmp-pocs/en-cl-diacritivs-v2` and `realworlddocs-universal-v10` | Verify accent differences and synchronous mounting of document placeholders. Check creator and type compatibility in `foundations/lingoprocessor-v20`. |
| `cl-write`, `captions-annotator` and `omniaccess` | Audit shared conversion use while protecting editable ranges, source-part indices, blanks, timed subtitles, ASS export and custom interaction. Trial a read-only preview first. Keep specialised editing and export logic. |
| `admin-lingodex-omniaccess`, `admin-word-lists-omniaccess` and `ssw-omniaccess` | Check dependency resolution, imports and builds. Migrate a UI only if an actual annotation surface is confirmed. |

Two offline Three.js projects are useful tests of the standalone boundary. Keep adoption optional and compare the current build to a small prototype before touching game logic.

- **`tmp-pocs/h-game-kitchen`** already generates spelling via `scripts/readings.mjs` and renders custom ruby in `src/learning.js`. Try generating escaped HTML for one recipe, tray label and ticket at build time. Exercise Japanese, Cantonese and English phonics, guide changes, narrow HUDs, no network and no added React runtime. Run `npm test` and `npm run build`. Compare output sizes and startup.
- **`tmp-pocs/h-game-stacklands`** already generates React static markup for Dead Air in `scripts/japanese.mjs`. Compare `views.json`, removed resource links and `.phonic-spelling` checks. Review Bellwake's Cantonese overrides and custom ruby separately. Compare DOM labels and the separately painted canvas textures at multiple zoom levels. Run `npm test`, `npm run build` and `npm run test:browser` against portable offline output. Share reading decisions even if the painting stays custom.

### Evidence and acceptance criteria

1. **Package.** In an isolated checkout run `npm run typecheck`, `npm test`, `npm run test:release`, `npm run release:pack` and `npm run release:smoke`. Use a distinct candidate archive and checksum. Confirm type declarations, public subpaths, optional dependencies, tree shaking and the standalone import in a process without React or a DOM. Exercise Next 15 and 16 production builds, server rendering, hydration and a static offline bundle.
2. **Visual.** Automate identical local journeys in Chromium and WebKit for the pilots, Lingodex, both games and print previews. Add Firefox for core inline and standalone fixtures. Run desktop 1440×900 and phone 390×844, light and dark where supported. Add 200% zoom, narrow long labels and landscape. Reuse Halloween's layout sweep including 320×568, 568×320, tablet and 500×300 stress cases. Pin font files, browser versions, locale, pixel ratio, data, time and animation settings.
3. **Review.** Compare screenshots on the same platform and inspect cropped overlays around changed words, adjacent lines and controls. Flag geometry changes over one CSS pixel in stable fixtures for inspection. Check glyphs visually even when boxes match. Allow documented antialiasing noise and intentional changes only. Do not approve a whole screenshot refresh to hide a small drift. Rasterise print outputs at the same resolution and compare every page, including last lines and page edges.
4. **Function.** Assert exact readings and base alignment, hint behaviour, preference persistence, selection, copy and export contents. Test keyboard and touch, listen to a screen reader on representative inline and game labels and verify speech starts once. Check slow and failed resources. Require no clipped or overlapping glyphs, hidden answers revealed, duplicate accessible names, stale results, hydration warnings or new console errors.
5. **Cost.** Compare repeated cold and warm render times, guide-switch latency, capture duration, bundle size and memory after mount and unmount cycles against baseline variation. Investigate regressions before adoption. Verify zero idle spelling polling and no duplicate conversion per unchanged input in one view.
6. **Record.** Keep an evidence manifest per run. Use one row per app, fixture, setting and platform. Store screenshots, crops, PDFs and traces with sanitised fixtures outside source control. Mark unavailable environments as blocked. A skipped simulator, browser or export run cannot count as passed.

| Consumer / revision | Package hash | Scenario / guide | Browser or device / viewport | Command | A, B, C evidence and diff | Expected change | Result / follow-up |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Activity Packs | Pending | `ja-travel` / Romaji | Chromium / A4 | Editor and print case | Pending | Full eligible readings | Planned |

### Release gates and rollback

- [ ] **Before making the final release candidate** — core fixtures pass, existing defaults are preserved outside documented fixes, and a small usage example covers inline labels and awaiting print. Document compatibility for source readings, styles, ref typing and the `kanjiOnly` decision.
- [ ] **Before publishing** — run the candidate across the matrix first. Review all A→C and B→C differences, specifically older pins and local links. Resolve regressions or hold the affected change. Attach a list of blocked runs and residual risks. Keep optional game prototypes independent of release. Obtain separate approval for publication or deployment.
- [ ] **After a verified release** — migrate Activity Packs and CL Translate first, then Lingodex and print apps, then vendored games, native and remaining callers in small batches. Recheck the actual distributed archive and each changed consumer. Update generated assets together with their source. Leave unrelated dependency pins alone.
- [ ] **Rollback rehearsal** — restore the previous dependency and lockfile, vendor archive, linked build or generated assets in the test copy. Recheck a failing case and an unaffected control. Keep old CSS workarounds and call sites recoverable with their package version. Revert only the affected change if needed.
- [ ] **Done** — the evidence manifest accounts for every affected renderer and consumer, intended differences have examples, required checks pass, the CL Translate upgrade or README is in place and no unexplained visual regressions remain.
