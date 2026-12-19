# Option E · Sum on read

This is an offline experiment outside the shipped package. It uses the existing
Lingop streak functions and one uppercase score map per language. All example
approvals are synthetic. No production dictionary or new persistence is included.

## The decision

1. Generate candidate headwords from a pinned source. Preserve competing readings.
   Reject ambiguous cases by default. A product-wide review can select an attested
   head for a whole spelling. For example, grouping *rojas* with *rojo* also affects
   noun uses. A unique analysis still needs to agree with the course.
2. Pass approved relationships to `compileRules`. The code decides sharing from
   the grammatical analysis and an exact forward spelling check. Only Spanish
   adjective agreement on an *-o* base and unchanged-stem noun plurals in Spanish
   or English using *-s* or *-es* qualify. All other approved links affect the
   count alone. A missing link keeps both the spelling and its independent practice.
   A head must be a terminal key. Generate the same version for client and server.
3. Call `progress(lang, raw, rules)` once per immutable snapshot. Use `listProgress`
   for unique heads on both sides of a list fraction. Use `read(word)` for meaning
   and `read(word, "form")` when testing a specific inflection. A missing form
   can borrow. An explicit zero forces help. Mastery always uses the exact score.
   The sum is a hint input and may exceed 100. It cannot recover lifetime attempts.

## Proposed scoring experiment

Keep one `startQuestion(target)` closure per question instance. Supply the exact
target, or `null` if the prompt does not isolate a spelling. Evaluate the first
response once against the current map. For integration, dispatch the equivalent
target-only change through the queued store. Avoid overwriting a more recent map.

| First attempt | Change |
| --- | --- |
| Correct, unaided | Add 1 to the target up to 100. |
| Confirmed miss | Set only the target to 0, including a previously unseen target. |
| Assisted or unattributed | Leave scores unchanged. |
| Further attempts on that question | Leave scores unchanged. |

A 0 is an encountered spelling needing help. This convention cannot identify why
an old zero exists. A single miss can erase a mastered streak. Offer a fresh
unaided review before enabling this rule. A new correct response can restore
borrowing at 1. Explicit deletion removes the key, which also enables borrowing.

Only use `expose` for separate ungraded practice. It skips zeros and adds one
per distinct spelling. Do not follow a graded answer with this call. Displayed
distractors and sentence-level heart loss do not identify tested words.

Run the reader in shadow mode first. Before changing writes, update all scoring
paths, including manual help, and verify the same zero handling across clients.
An older writer that floors penalties at 1 can undo the safeguard. Disabling the
reader cannot restore scores cleared on a miss.

## Reproduce

From the Lingop root with dependencies installed, run the focused tests.

```sh
./node_modules/.bin/vitest run evals/word-progress src/core/user-word-streaks
```

For the optional Spanish candidate screen, set `CATALOG` to LingoDex's
`public/i18n/var/annotations/a.es.json` at `b41e316`, and `SPA` to the local
[UniMorph Spanish file](https://github.com/unimorph/spa/tree/b9655efb0e5ce0f99809badaa7f4e93017ab8430).
Check source licensing before distributing derived data. Use Node 22.23 or later
for the following temporary ESM build.

```sh
out=$(mktemp -d)
./node_modules/.bin/tsc --strict --module NodeNext --target ES2022 \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes --skipLibCheck \
  --outDir "$out" evals/word-progress/*.ts
node "$out/evals/word-progress/audit.js" "$CATALOG" "$SPA"
```

Of 485 distinct alphabetic spellings, 68 were missing, 100 had competing heads,
281 matched themselves, 25 had a different single head outside the sharing
rules and 11 qualified for review. None of the 11 proposed bases occurred in
that catalog. The screen measures candidate coverage only. It cannot establish
learning outcomes, product approval or the safety of automatically merging a pair.
