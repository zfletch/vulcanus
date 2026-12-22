# Sanskrit dictionaries

[Cologne Digital Sanskrit Dictionaries](https://www.sanskrit-lexicon.uni-koeln.de/), University of Cologne. Jim Funderburk and Thomas Malten edited the XML editions, with Peter M. Scharf on MW, AP90, BOP, AE and MWE. Digital editions © 2014 The Sanskrit Library and Thomas Malten. Each archive contains its original XML header. These files and the dictionary data adapted from them are licensed under [Creative Commons Attribution-NonCommercial-ShareAlike 3.0 Unported](https://creativecommons.org/licenses/by-nc-sa/3.0/). The software license is separate.

| Archive | Edition | Reader articles |
| --- | --- | ---: |
| [MW](https://www.sanskrit-lexicon.uni-koeln.de/scans/MWScan/2020/downloads/mwxml.zip) | Monier Monier-Williams, A Sanskrit-English Dictionary (1899) | 204,321 |
| [AP90](https://www.sanskrit-lexicon.uni-koeln.de/scans/AP90Scan/2020/downloads/ap90xml.zip) | Vaman Shivram Apte, The Practical Sanskrit-English Dictionary (1890) | 34,882 |
| [MD](https://www.sanskrit-lexicon.uni-koeln.de/scans/MDScan/2020/downloads/mdxml.zip) | Arthur Anthony Macdonell, A Sanskrit-English Dictionary (1893) | 20,749 |
| [BOP](https://www.sanskrit-lexicon.uni-koeln.de/scans/BOPScan/2020/downloads/bopxml.zip) | Franz Bopp, *Glossarium Sanscritum* (1847), Sanskrit–Latin | 8,961 |
| [GRA](https://www.sanskrit-lexicon.uni-koeln.de/scans/GRAScan/2020/downloads/graxml.zip) | Hermann Grassmann, *Wörterbuch zum Rig-Veda* (1873), Sanskrit–German | 12,785 |
| [AE](https://www.sanskrit-lexicon.uni-koeln.de/scans/AEScan/2020/downloads/aexml.zip) | Vaman Shivram Apte, The Student’s English-Sanskrit Dictionary | 11,359 |
| [MWE](https://www.sanskrit-lexicon.uni-koeln.de/scans/MWEScan/2020/downloads/mwexml.zip) | Monier Monier-Williams, A Dictionary, English and Sanskrit (1851) | 32,378 |

The source URLs and checksums are in `sources/dictionary-inputs.json`. The reader uses `h/key1` and the source record number `tail/L`. It keeps the source homonym labels and renders the corrected XML body, excluding superseded text and typesetting metadata. It does not infer aliases from the body or use a parser to choose among entries. In MW, consecutive lettered continuations of the same heading level and key join the preceding article unless a new homonym is given. Twelve MW records have no article body after those exclusions. All their headwords occur in other records. All 194,083 distinct MW keys are searchable.

BOP and GRA retain the text of prefix sections, subdivisions and footnotes. Vulcanus omits the inline scan markers and cites the opening page or column. Bopp’s printed lines reflow to the screen width. Bopp’s 41 comma-separated headings in `h/key2` match the opening Sanskrit span. They provide 48 additional lookup spellings, excluding parenthetical explanations. The Avestan quotation under *antar* (BOP 334) retains a private-use character (U+F88A) that may not display on all devices.

Grassmann’s German text and accented transcriptions are already Unicode. Vulcanus displays Rig-Veda reference numbers without Cologne’s link delimiters and applies the XML corrections, including deletions. The 704 additions, 289 corrections and 104 deletion notices marked by `info/@vn` remain separately searchable under their own record IDs. The July 2023 XML header credits K. Nagabhushana Rao for major editing, Thomas Malten for digitizing the corrections, Jim Funderburk for programming and integration, and Natalie Korobzow and Daniel Kölligan for the Greek text.

The importer transcribes SLP1 in Sanskrit keys and marked Sanskrit passages to IAST. In either lookup direction, the Sanskrit script setting applies only to plain passages marked with `<s>` in the XML. The reader shows them in Devanagari by default, with options for IAST or both. It follows [Cologne’s Vedic accent notation](https://www.sanskrit-lexicon.uni-koeln.de/scans/MWScan/2020/web/webtc1/help/accents.html). Unmarked prose, Grassmann’s accented transcription, and passages with unsupported characters retain their supplied text.

For lookup, the reader converts Devanagari to the same key, including vowel signs, conjuncts, final virāma and avagraha. It treats ṁ and ṃ as equivalent, ignores case, Vedic pitch on vowels and internal compound hyphens, and retains vowel length, retroflexion and sibilants. As in the [Cologne transcription](https://github.com/sanskrit-lexicon/csl-pywork/blob/master/transcoder/slp1_roman.xml), aï and aü distinguish adjacent vowels from ai and au. A middle dot distinguishes a consonant followed by h from an aspirate. Unmarked discovery is limited to suggestions.

The locally served Noto Serif Devanagari variable font comes from [Fontsource](https://cdn.jsdelivr.net/fontsource/fonts/noto-serif-devanagari:vf@latest/devanagari-wght-normal.woff2) under the SIL Open Font License 1.1. Its license accompanies the font.
