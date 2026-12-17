# Vulcanus

Vulcanus is a collection of lexica and morphological parsers for Latin and ancient Greek bundled together with dictionaries from modern languages *to* Latin and ancient Greek. It is inspired by [Logeion](https://logeion.uchicago.edu/), [LSJ.gr](https://lsj.gr) and similar projects. The code is free and open source and the data sources are all available under terms that allow reuse. When/if more editions become available, they will be added. If there is an edition you think should be included, please create a GitHub Issue.

## Offline use

There is no plan for a Vulcanus app, but, by using iOS' and Android's "add to homepage" feature, it can be used like one. The editions can also be downloaded for offline use. This is described in the `Settings` page within Vulcanus.

## Editions

| Source | Local coverage |
| --- | --- |
| Chicago Lewis & Short | 51,674 XML articles, with direct lookup for separately marked headwords within articles |
| LatMor | Published SFST transducers, including unmacronized and quantity-marked analyses |
| Riddle & Arnold | 23,977 main-dictionary records and 8,455 proper-name records from Fergus Walsh’s TSVs |
| Smith & Hall (1871) | 28,867 searchable English–Latin articles and subentries from the local working edition, with facsimile links and editorial notes |
| Morgan–Owens Silva 3.1 | 11,339 index records and all 11,323 distinct published article pages |
| Liddell–Scott–Jones | 117,185 articles from the Perseus/Chicago edition |
| Autenrieth | All 9,824 entries in the Perseus transcription of the Homeric dictionary |
| Woodhouse | 20,448 Attic Greek dictionary records and 1,843 proper-name records from the Greek Learner Texts edition |
| Lewis’s Elementary Latin Dictionary | 17,582 Latin–English articles from the Perseus edition |
| Middle Liddell | 36,490 entries from the intermediate Greek–English lexicon |
| Cunliffe | 9,810 Homeric word entries and 42 prefixes and suffixes in the CC BY-SA 4.0 Open Greek edition, with links to the 1924 printing |
| UBS Dictionary | 5,507 Greek New Testament headwords with English glosses, semantic domains and Scripture references |
| Ancient Greek Wikimedia glossary | 1,430 English–Greek records for modern concepts, including the periodic table and SI prefixes, from Wikimedia Incubator revision 6719350 |
| Gaffiot 2016 | 72,163 Latin–French articles from the May 2016 edition, available in Settings |
| Bailly 2020 | 110,646 Greek–French articles from StarDict 4.8, available in Settings |
| Morpheus | libmorpheus WebAssembly 0.3.0 with the Alpheios Greek analysis data |

## Building

For a fresh checkout, run `python3 scripts/build.py` to generate the local reader and its data. The build adds the current short Git revision into the reader footer.
