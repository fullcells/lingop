# Third-party stroke-order data

Lingop's build creates lazily loaded stroke-data buckets from the
following pinned development packages. The generated data is included in the
published package; these source packages are not runtime dependencies.

## KanjiVG

- Source used at build time: `kanjivg-js@1.1.5`, containing the KanjiVG SVG
  dataset.
- Upstream: [KanjiVG](https://github.com/KanjiVG/kanjivg), copyright Ulrich
  Apel and contributors.
- Use: primary Japanese Kanji stroke paths.
- License: Creative Commons Attribution-ShareAlike 3.0 Unported. The generated
  KanjiVG buckets are an adaptation and remain under CC BY-SA 3.0. See
  `licenses/KANJIVG-CC-BY-SA-3.0.txt`.

## AnimCJK

- Sources used at build time: `@k1low/hanzi-writer-data-jp@0.8.0` and the
  `animCJK/ZhHant` portion of `hanzi-writer-data-acjk@1.0.0`.
- Upstream: [AnimCJK](https://github.com/parsimonhi/animCJK), copyright
  2016-2026 FM&SH. The Japanese package also contains selected work from
  [subAnimJ](https://github.com/k1LoW/subAnimJ).
- Use: Japanese Kana; fallback Japanese Kanji; fallback Traditional Chinese.
- Licenses: Kanji/Hanzi graphics are under the Arphic Public License. Kana
  graphics are under GNU LGPL v3 or later. See
  `licenses/ARPHIC-PUBLIC-LICENSE.txt`, `licenses/LGPL-3.0.txt`, and
  `licenses/ANIMCJK-NOTICE.txt`.

## Make Me a Hanzi / Hanzi Writer Data

- Source used at build time: the `makemeahanzi` portion of
  `hanzi-writer-data-acjk@1.0.0`, derived from
  [Make Me a Hanzi](https://github.com/skishore/makemeahanzi) and distributed
  in the Hanzi Writer data format.
- Copyright: Arphic Technology Co., Ltd. and Make Me a Hanzi contributors.
- Use: primary generic Traditional Chinese stroke paths.
- License: Arphic Public License. See
  `licenses/ARPHIC-PUBLIC-LICENSE.txt`.

Generated buckets contain stroke paths and, in separate lazily loaded
buckets, simplified stroke centrelines derived from the same sources (Hanzi
Writer medians, KanjiVG stroke paths, and GlyphWiki/KAGE stroke geometry). They
are covered by the same licenses as the paths they accompany. Dictionaries,
source SVG metadata, and unsupported scripts are not redistributed by lingop.

## Cantonese fallback: CNS11643, Rime Stroke, and GlyphWiki/KAGE

- Scope: a curated supplement of common colloquial Cantonese characters that
  are absent from the primary Traditional Chinese datasets.
- Stroke order: derived per component by matching KAGE strokes against the
  reference order of AnimCJK zh-Hant, Make Me a Hanzi, and (for a few
  components) AnimCJK zh-Hans/ja from `hanzi-writer-data-acjk@1.0.0`. These
  references are read at maintenance time only; their medians are not copied
  into the Cantonese data. The result is checked against pinned `rime/rime-stroke` data
  (LGPL v3), with exact sequences validated against the CNS11643 Full Character
  Library where available.
- Geometry: Hong Kong or Traditional KAGE glyph records from GlyphWiki. The
  committed source snapshot records every GlyphWiki component version used.
- Conversion: `@kurgm/kage-engine@0.7.0` (GPL v3) is a maintenance-time tool
  that renders and separates KAGE geometry. It is not used by lingop consumers.
- Licenses: Rime Stroke is covered by `licenses/LGPL-3.0.txt`. GlyphWiki grants
  unlimited commercial and non-commercial use, copying, distribution, and
  modification of its data; see `licenses/GLYPHWIKI-DATA-LICENSE.txt`.
- CNS11643: [Full Character Library open data](https://data.gov.tw/en/datasets/5961),
  used as a validation source under the Taiwan Government Open Data License
  v1.0. No CNS font files are redistributed.

The update script joins KAGE font fragments into logical pen strokes, orders
them as described above, and commits only the final path data, the matching
Rime/CNS sequence, and the names of the references used. A small fixture of
pinned GlyphWiki records (`scripts/fixtures/cantonese-stroke-order-kage.json`)
lets the derivation be tested offline. Normal builds and consumer devices perform no KAGE conversion and
make no network requests.

## Noto Sans

- Source: the Latin variable font from `@fontsource-variable/noto-sans@5.3.1`,
  copyright 2022 The Noto Project Authors.
- Use: English pronunciation hints in the web annotated text view.
- License: SIL Open Font License 1.1. See `licenses/OFL-NotoSans.txt`.

## Noto Sans Symbols 2

- Source: [Google Fonts, Noto Sans Symbols 2](https://github.com/google/fonts/tree/7b6724ac7ececc713e9ba93af309f7520c9a80a3/ofl/notosanssymbols2),
  copyright 2022 The Noto Project Authors.
- Use: the eight heavy-barb arrows in web emoji glosses. The bundled TTF was
  subset with `hb-subset --unicodes=U+1F878-1F87F` from the upstream regular font.
- License: SIL Open Font License 1.1. See `licenses/OFL-NotoSansSymbols2.txt`.

## Korean pronunciation boundary data

The marked contexts in `src/core/language/korean-boundary-hints.ts` are adapted
from the National Institute of Korean Language's [Korean Basic Dictionary](https://krdict.korean.go.kr/eng),
19 June 2026 export, [source revision](https://github.com/spellcheck-ko/korean-dict-nikl/tree/009b480a924c5c4b7ed83635769da6c519fc7ab3/krdict).
The original dictionary data and the adapted boundary data are available under
[Creative Commons Attribution-ShareAlike 2.0 Korea](https://creativecommons.org/licenses/by-sa/2.0/kr/).
Lingop compares headword spellings and pronunciations to derive decisions about
individual consonant boundaries. To regenerate the hints, run
`python3 scripts/generate-korean-boundaries.py /path/to/krdict` with the pinned XML files.
