# English Wiktionary for Latin, Ancient Greek and Sanskrit

[Wiktionary contributors](https://en.wiktionary.org/) wrote the entries and their inflection templates. These adapted editions and their tables are distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each article links to its source page, where **View history** lists contributors. Those pages may change after the snapshot. See [Wiktionary’s copyright terms](https://en.wiktionary.org/wiki/Wiktionary:Copyrights). The software license in the repository root applies separately to the reader code.

[Kaikki.org](https://kaikki.org/dictionary/) extracted the October 1, 2026 English Wiktionary dump on October 30, 2026 with [Wiktextract](https://github.com/tatuylonen/wiktextract/tree/19f9a3006a405fb7bfb40193dca41c7117a009a5). See Tatu Ylonen, [Wiktextract, Wiktionary as Machine-Readable Structured Data](https://aclanthology.org/2022.lrec-1.140/), LREC 2022.

## Latin

The import keeps 87,573 senses in 59,821 part-of-speech records from 57,286 source pages. An article can have several senses. Source etymology numbers, when present, distinguish groups on a page. The 668 records from Reconstruction:Latin pages have a leading asterisk in the index and a reconstruction label in the reader. The reader follows its usual Latin spelling rules and adds no forms from tables to the index.

- The importer checks source form headings, sense relations, grammatical tags and explicit links. It drops records with no remaining defined sense. It excludes case and person forms and unglossed participle and degree references. Translated participles and comparatives, diminutives and separate lexical meanings at the same spelling survive. For example, *radium* keeps the element and loses the accusative of *radius*. The 171 reviewed exceptions in `decisions.tsv` use Wiktextract sense IDs. The importer checks every ID against the input. Editorial tagging varies, so the filter can still miss or misclassify a sense.
- 48,312 articles include etymological material. Wiktextract flattens the 15,087 etymology trees. The reader preserves their line order inside Etymology, after any prose. It separates source annotation abbreviations using the snapshot’s Module:etymon/data and term labels. It never infers a missing branch. The source link opens the full Wiktionary page, including examples, references and the original tree layout.
- The refresh runs Wiktionary’s original Latin templates and Lua modules with WikitextProcessor and Scribunto. It expands 61,053 distinct page and template calls before final sense selection. 54,554 retained articles use these expansions. A further 128, including *ego* and *tū*, use the explicit tagged cells supplied by Wiktextract because the extract includes no template call. The 54,682 articles with tables contain 54,770 tables. The reader preserves the supplied forms, spans, alternatives and notes in static HTML. Some entries have no table. LatMor remains independent.
- The reader shows the original headword and retained definitions immediately. Each nonempty section below them opens independently. Matches indexes the heading and definitions only. Opening a section does not change the index. All sections are available in the offline edition.
- Alternative forms come from explicit `alternative` tags outside the tables. Pronunciation uses labeled IPA transcriptions. Etymology includes the supplied tree where present. Word lists use the article or the retained numbered sense that supplied them. Descendants preserve the source hierarchy and omit empty branches. Examples, recordings and references remain on Wiktionary.
- Table headings follow the generating template. For example, the source labels the noun table for *curis* as a conjugation, but its `la-ndecl` template generates a declension. For the 128 records with only tagged cells, the label comes from the cells’ source field. The edition has 48,234 articles with Declension, 6,447 with Conjugation and one marked only as Inflection. Alternative forms, relations, descendants and table cells add no lookup keys.
- The reader escapes text, removes wiki presentation code and links, and reuses the article’s Source link for attribution.

The pinned import repairs malformed link markup in [coeliger](https://en.wiktionary.org/wiki/coeliger#Latin) (compare [caeliger](https://en.wiktionary.org/wiki/caeliger#Latin)), [dulcamara](https://en.wiktionary.org/wiki/dulcamara#Latin), [extra omnes](https://en.wiktionary.org/wiki/extra_omnes#Latin), [Memphis](https://en.wiktionary.org/wiki/Memphis#Latin) and [*fāgīna](https://en.wiktionary.org/wiki/Reconstruction:Latin/fagina). For [properantia](https://en.wiktionary.org/wiki/properantia#Latin), it removes the participle form from Etymology 1 that the export prepended to the noun under Etymology 2. The exact changes are in `repair` in `scripts/wiktionary_import.py`.

## Ancient Greek and Sanskrit

Each language has an independent, opt-in edition. As in Latin, the headword and definitions stay visible. The reader includes only populated sections, closed by default. Matches excludes their contents. Morpheus and Sanskrit Heritage work independently of these dictionaries.

| Language | Articles | Senses | Articles with etymology | Articles with tables | Tables |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Ancient Greek](https://kaikki.org/dictionary/Ancient%20Greek/) | 22,701 | 41,096 | 18,895 | 19,833 | 36,306 |
| [Sanskrit](https://kaikki.org/dictionary/Sanskrit/) | 13,025 | 28,953 | 11,130 | 9,677 | 16,360 |

- Headword lookup uses the page spelling and the reader’s usual language rules. Only records with lexical senses survive. The importer checks explicit form headings, grammatical tags and sense relations. The 278 reviewed sense IDs in `greek-sanskrit-decisions.tsv` retain 169 lexical meanings and omit 109 form references. Source tags can be incomplete. Table cells and related terms never create lookup entries.
- The refresh expands 35,820 distinct Ancient Greek and 16,379 Sanskrit page and template calls with the snapshot’s modules. The importer uses the leaf tables of nested templates, follows the `grc-decl` redirect to `grc-ndecl` and removes identical rendered grids within an article. Four Greek and 22 Sanskrit articles use Wiktextract’s tagged forms alone. Entries can have several tables. The source modules reported unrecognized arguments for 103 Greek calls. The edition keeps the resulting tables without guessing the effect of those arguments.
- The Sanskrit script setting uses the source’s paired Devanagari and romanized readings in marked headings and table cells. Unpaired text, quotations and forms in other scripts keep their source spelling. Some IPA transcriptions lack a dialect label. The reader adds none.
- The snapshot repairs broken link or template markup in [πρόειμι](https://en.wiktionary.org/wiki/πρόειμι#Ancient_Greek), [ἐπίγνωσις](https://en.wiktionary.org/wiki/ἐπίγνωσις#Ancient_Greek), [τε](https://en.wiktionary.org/wiki/τε#Ancient_Greek) and [युष्म](https://en.wiktionary.org/wiki/युष्म#Sanskrit). It omits an unfilled notes placeholder in [ῥήν](https://en.wiktionary.org/wiki/ῥήν#Ancient_Greek). See `prepare_entry` and `rendered` in `scripts/wiktionary_greek_sanskrit.py`.

## Rebuilding Latin

Normal builds verify `latin-20261001.jsonl.gz` against `sources/dictionary-inputs.json` and use `scripts/wiktionary.py`. Run `python3 scripts/build.py wikt` to rebuild this dictionary. Python and Node suffice. Readers never fetch a dump or execute Lua.

For a new edition, use an empty scratch directory outside the repository. Download these Kaikki inputs there and name them as follows.

- [Latin JSON Lines](https://kaikki.org/dictionary/Latin/kaikki.org-dictionary-Latin.jsonl.gz) as `latin.jsonl.gz`
- [Lua modules](https://kaikki.org/dictionary/wiktionary-modules.tar.gz) as `modules.tar.gz`
- [Templates](https://kaikki.org/dictionary/wiktionary-templates.tar.gz) as `templates.tar.gz`

Kaikki replaces its downloads. The importer rejects different hashes. Keep the three original files for a repeat extraction. Review the hashes, templates, exceptions, repairs and tests again on any refresh. The checked-in snapshot suffices if those upstream downloads have changed.

Set `VULCANUS` to the checkout path. The refresh uses a separate virtual environment and network access to initialize Wiktionary’s interwiki map. The tested versions were Python 3.14, Lua via Lupa 2.9 and WikitextProcessor with its Scribunto submodule at `d35ca1f8d5fd23f1a9915e497cc00cac238f28c4`.

```sh
python3 -m venv venv
venv/bin/python -m pip install 'wikitextprocessor @ git+https://github.com/tatuylonen/wikitextprocessor.git@6f96ddf5f3466707f1869fe6618390fd77dfd109' 'lupa==2.9'
venv/bin/python "$VULCANUS/scripts/wiktionary_import.py" --workers 5
```

Review the resulting gzip and its counts before replacing the edition and pin. Scratch intermediates and upstream archives stay out of Git.

## Rebuilding Ancient Greek and Sanskrit

Normal builds verify `ancient-greek-20261001.jsonl.gz` and `sanskrit-20261001.jsonl.gz` against `sources/dictionary-inputs.json`. Run `python3 scripts/build.py wiktgrc wiktsa` to build both dictionaries.

For a refresh, use another empty scratch directory, the same virtual environment setup and the same two module and template archives as above. Save the [Ancient Greek extract](https://kaikki.org/dictionary/Ancient%20Greek/kaikki.org-dictionary-AncientGreek.jsonl.gz) as `AncientGreek.jsonl.gz` and the [Sanskrit extract](https://kaikki.org/dictionary/Sanskrit/kaikki.org-dictionary-Sanskrit.jsonl.gz) as `Sanskrit.jsonl.gz`. Set `VULCANUS` as above and run

```sh
venv/bin/python "$VULCANUS/scripts/wiktionary_greek_sanskrit.py" --workers 5
```

The refresh checks all four input hashes, runs the templates, checks the reviewed senses and writes both extracts in the scratch directory. Review the counts, warnings and output before updating the pins.
