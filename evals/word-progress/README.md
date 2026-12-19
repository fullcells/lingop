# Headword relationship candidate checks

These offline checks generate suggestions only. The reviewed data is in
`src/data/headword-relationships`. The runtime code and tests are in
`src/core/headword-progress.ts` and `src/core/headword-progress.test.ts`.

The pilot uses at most one borrowed point for automatic hints. The earlier
zero-reset experiment was retired. The applications keep their existing
per-form scoring and retry behaviour.

## Reproduce

From the Lingop root with dependencies installed, run the focused tests.

```sh
./node_modules/.bin/vitest run evals/word-progress src/core/headword-progress src/core/user-word-streaks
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
