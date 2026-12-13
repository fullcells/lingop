# Annotated text rendering · first verification pass

13 December 2026 · [Upgrade plan and rollout checklist](./annotated-text-rendering-plan.md)

The local candidate passed the web pilot. Keep existing consumer pins until a versioned build is verified and published. Linked consumers still use the previous compiled output. The results below cover the listed scenarios only.

## What changed

| Lingop commit | Behaviour |
| --- | --- |
| `4d272eb` | Pronunciation-only text takes the explicit spelling colour, then the explicit main colour, then the default. Image capture carries the theme into the clone. |
| `e6d236b` | Web, HTML, native and Phaser share aligned reading parts and visibility decisions. Newly prepared spellings record a source fingerprint so an edited reading on unchanged characters can invalidate the stored conversion. Older saved data keeps the language, guide and alignment checks. |
| `3fb4c52` | The web view accepts `inline` for sentence and label use. Normal layout remains the default. |
| `e63f0e5` | `whenReady()` on a mounted web handle waits for the current annotation and layout. Images await it internally. `BiTextView` updates Copy Spelling from the current handle. |
| `a6a017a` | Set Phaser text resolution at creation. A real scene at resolution 2 exposed overlapping labels missed by the mocked scene. |

## Print decisions

The original JA Travel functional reading exercise (`jt2c`) uses the standalone HTML view. The logic grids had a separate React implementation that filtered by the source script **after** conversion. Activity Packs `4cac19e` uses inline `AnnotatedTextView` for the travel and binder grid annotations, supplies the entire annotation, and waits for mounted flashcard faces before output. Repeated grid labels still follow the exercise’s teaching rules. A separate fix in `0d7620c` waits for a measurable page on reload so fitting cannot silently discard every question.

The source handout path deliberately limits readings over kana and numerals. An explicit Hiragana conversion can supply both. Keep `kanjiOnly` available to older standalone handouts for this difference. Leave it off for Romaji. Keep the HTML fragment structure for callers that style or extract `rt`. No extra script, wrapping or typography settings were added.

| Word | Default authored handout | Explicit Romaji |
| --- | --- | --- |
| 向かい | む over 向 | `mukai` |
| パン屋 | や over 屋 | `pan'ya` |
| スーパー | No duplicate reading | `suupaa` |

## Evidence

Node 22.23.5, pnpm 10.34.8. The isolated archive used the existing 0.8.3 version for tests only, built from the local source through `a6a017a`. Its SHA-256 was `34e67f673f8e924201f0c1036da39e83a369ced48626dc96483e5313e7b49383`. Never publish over the existing release. The earlier pilot archive through `e63f0e5` differs in compiled output only in Phaser and its declaration map.

| Surface | Verified locally |
| --- | --- |
| Lingop | Typecheck, 853 tests in 106 files, 8 release tests, archive installation, entry points and updater smoke checks. |
| Browser comparison | 64 component screenshots per build across Lingodex, Guess Where and Halloween. Compared the installed pins, stock 0.8.3 and the candidate in Chrome and WebKit at 300 and 106 CSS px. All measured rectangles matched. The only four changed images showed the intended spelling-only colour in Lingodex without the compensating app override. |
| Web handle | Inline text in a paragraph at 360 and 140 CSS px, guide changes, repeated waits, superseded handles, unmount, table output and PNG export. |
| Activity Packs | 317 tests, TypeScript and targeted ESLint in the working checkout. The full Chrome editor check ran in an isolated copy based on `85ec58b` with the pilot changes. A4 produced 112 sheets and US Letter 115, each with 80 worksheets. Both JA Travel grid pages passed all three guides on both papers without overflowing the tested cells and clues. Checked the original three words with and without answers. |
| Print and export | Folded and duplex cards in Chrome and WebKit with a delayed emoji fixture. Korean monochrome output contained Type 3 vector glyphs on both the original and candidate. The check now verifies outline commands for Type 3 and rejects bitmap content, while continuing to accept the previous Type 0 output. |
| CL Translate | Production build and the real wrapper in a browser with controlled data and clipboard. A late result could not overwrite the newer spelling. A cached return and a guide change copied the correct text. README `e002eba` records migration from the current 0.8.1 pin. |
| Lingodex | 82 tests and three guest journeys on desktop and phone. Two desktop navigations initially timed out during startup. The isolated rerun waited for initial network idle and allowed 45 seconds for expectations. All three desktop journeys passed. |
| Games | Guess Where passed 19 tests. Halloween passed 26 tests, production build and 12 Chromium and WebKit layout checks. Kitchen passed 77 tests and Stacklands passed 18. Both offline builds succeeded and regenerated reading files matched byte for byte. Stacklands also passed the offline browser playthrough. |
| Print apps | CL Print Japanese and UI smoke checks at desktop and mobile widths with local test authentication. The UI run waited for hydration before interaction. WS Puzzles passed 28 book, 72 pack and 10 list tests. |
| Lingo Trivia iOS | Six app tests and the Swift audio harness passed. The Japanese and Cantonese player and word sheet matched stock 0.8.3 pixel for pixel in the measured region on an iPhone 16 Pro Max simulator running iOS 18.1. Also inspected Japanese at the larger XXL setting after relaunch. |

Fourteen isolated consumers passed TypeScript checks using the candidate. These were `cl-translate`, `lingodex`, `guess-where-camplingo`, `cl-print`, `ws-puzzles-hpw`, `lingo-trivia-ios`, `cl-learn-cefr`, `cl-words`, `camplingo-home`, `trivia-camplingo`, `admin-db-editor-omniaccess`, `admin-loggrid-omniaccess`, `admin-binders` and `admin-trivia-flashcards`. Next.js route types were regenerated where required.

### Scope of visual comparisons

The simulator used the real `PlayerScreen` and `WordSheet` from Lingo Trivia `658b3fe`, installed from an isolated unsigned build with a paused sample session. The four comparisons covered the full width from y = 180 to 2760 on 1320 × 2868 captures, excluding the system clock and home indicator. No real speech or account data was used. The iOS checkout and linked Lingop build were left alone.

Chrome and WebKit both rendered all three target words in the standalone handout. Across the 12 grid captures, all checked pages reached their ready state and the tested rows and cells fit. Playwright Firefox failed to start on this Mac, including a retry from a second temporary folder. Firefox layout and export remain unverified.

## Before rollout

1. Complete the remaining visual, assistive technology, speech, interaction and performance cases in the plan. In particular, check authenticated binder manuscripts, the secondary consumer screens and real-device behaviour. Type checks cover only part of that risk.
2. Build a new version, rerun release qualification and test the actual archive in isolated installs. Rehearse restoring the previous archive and lockfiles. Keep changes to other activities and special-purpose editors separate.
3. After publication, remove the Activity Packs patch and `patchedDependencies` entry together with the dependency update. Reinstall and rerun the editor and print checks. Update the CL Translate pin and lockfile and repeat the cached, delayed and switched-guide journeys. Then proceed through the remaining consumer groups in the plan.
