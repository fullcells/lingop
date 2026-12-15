# US learner pronunciations

A dictionary entry can supply several readings. The processor writes the chosen one first in its TSV. Lingop uses the same [selector](../../src/core/language/english/us-pronunciation.ts) when rendering older slash-separated annotations in Simple Phonemes, Full Diacritics, IPA, wiki respelling and ARPAbet. A single supplied reading always wins. This keeps explicit choices usable for homographs and preserves the original annotation.

## Evidence for the December 2026 review

[CMUdict](https://github.com/cmusphinx/cmudict/blob/0f8072f814306c5ee4fbf992ed853601b12c01f9/cmudict.dict) supplies the options. Its line order alone gives no usage counts. The offline processor audit compares exact ARPAbet sequences, including stress, against the Montreal Forced Aligner English US ARPA dictionaries [v2](https://github.com/MontrealCorpusTools/mfa-models/releases/tag/dictionary-english_us_arpa-v2.0.0) and [v3](https://github.com/MontrealCorpusTools/mfa-models/releases/tag/dictionary-english_us_arpa-v3.0.0).

The [weights](https://montreal-forced-aligner.readthedocs.io/en/v3.1.3/user_guide/implementations/lexicon_probabilities.html) come from smoothed alignment counts normalized against the most frequent pronunciation. Both releases use [LibriSpeech](https://mfa-models.readthedocs.io/en/latest/corpus/English/LibriSpeech%20English.html), a read-speech corpus. Agreement across releases tests stability on related data. It cannot establish percentages of US speakers or conversational usage. Unscored options remain unknown.

For *clothes*, the model weights for /kloʊz/ versus /kloʊðz/ are 0.99 versus 0.37 in v2 and 0.99 versus 0.39 in v3. [Cambridge’s American entry](https://dictionary.cambridge.org/dictionary/english/clothes) gives both readings. [Pronuncian](https://pronuncian.com/podcasts/episode198) identifies the shorter form as more common in American English and reports the same preference in Longman. [Rachel’s English](https://rachelsenglish.com/cloth-vs-clothe-vs-clothes/) teaches the voiced *th* as standard while recognizing the shorter form in everyday speech. Use *clohz* for learners and retain *clohdhz*. Keep /ð/ in *clothe* and *bathes*.

## Decisions

| Case | Default and rationale |
| --- | --- |
| [Family](https://rachelsenglish.com/pronounce-family-word-week/), [every](https://dictionary.cambridge.org/pronunciation/english/every), different, difference | Prefer the two-syllable forms. For *different*, the two-syllable option leads 0.99 to 0.01 in both models. Longer forms remain available. |
| [Because](https://rachelsenglish.com/pronounce-word-3/) | Use the full two-syllable reading with stressed /ʌ/. It leads in both models. All four readings remain available. |
| [Often](https://pronuncian.com/learning-bits/2016/8/6/do-you-say-the-t-in-often) | Prefer the form without /t/, also first in the newer CMUdict snapshot. |
| [Wednesday](https://dictionary.cambridge.org/us/pronunciation/english/wednesday) and other weekdays | Prefer a /deɪ/ ending when the rest of the reading is identical. Singular *Saturday* lacks that exact pair. |
| [Needed](https://learningenglish.voanews.com/a/learn-to-pronounce-past-tense--ed-with-taylor-swift/6608811.html) and [boxes](https://rachelsenglish.com/pronounce-plural-nouns/) | Use /ɪd/ after /t, d/ in written *-ed* and /ɪz/ after sibilants in written *-es*. Require two otherwise identical alternatives. This teaching convention takes precedence even where the models favour schwa, for example *folded* and *pushes*. |
| [Advice](https://dictionary.cambridge.org/pronunciation/english/advice), accept, admission, admitting, adventure, advise | Choose initial unstressed schwa over /æ/ in these families when it is the only difference. |
| [Ancient](https://dictionary.cambridge.org/us/pronunciation/english/ancient), [brooch](https://dictionary.cambridge.org/us/pronunciation/english/brooch), [paths](https://www.collinsdictionary.com/dictionary/english/path), [schedule](https://dictionary.cambridge.org/pronunciation/english/schedule), [tissue](https://dictionary.cambridge.org/pronunciation/english/tissue), [toward](https://dictionary.cambridge.org/pronunciation/english/toward), [vehicle](https://dictionary.cambridge.org/pronunciation/english/vehicle) | Prefer /ʃ/ in *ancient* and *tissue*, /oʊ/ in *brooch*, /θs/ in *paths*, /u/ in *schedule*, one syllable in *toward* and no /h/ in *vehicle*. Both models support these choices. Related forms are listed individually. |

Keep the processor’s existing noun default for *wind*. Retain the supplied order for unreviewed words, meaning-dependent cases such as *read* and *record*, and reductions of function words such as *to*. A large model lead can still be misleading. Both releases favour initial stress for *museum*, but [Cambridge US](https://dictionary.cambridge.org/pronunciation/english/museum) places stress on the second syllable. Keep that reading.

To change a decision, add a selection test and rerun the processor’s English dictionary refresh and the sample sync. No rule invents a reading, removes a phoneme from an arbitrary word or changes eSpeak voices.
