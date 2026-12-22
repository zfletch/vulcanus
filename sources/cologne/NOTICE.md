# Sanskrit dictionaries

[Cologne Digital Sanskrit Dictionaries](https://www.sanskrit-lexicon.uni-koeln.de/), University of Cologne. Jim Funderburk and Thomas Malten edited the XML editions, with Peter M. Scharf on MW, AP90, AE and MWE. Digital editions © 2014 The Sanskrit Library and Thomas Malten. Each archive contains its original XML header. These files and the dictionary data adapted from them are licensed under [Creative Commons Attribution-NonCommercial-ShareAlike 3.0 Unported](https://creativecommons.org/licenses/by-nc-sa/3.0/). The software license is separate.

| Archive | Edition | Reader articles |
| --- | --- | ---: |
| [MW](https://www.sanskrit-lexicon.uni-koeln.de/scans/MWScan/2020/downloads/mwxml.zip) | Monier Monier-Williams, A Sanskrit-English Dictionary (1899) | 204,321 |
| [AP90](https://www.sanskrit-lexicon.uni-koeln.de/scans/AP90Scan/2020/downloads/ap90xml.zip) | Vaman Shivram Apte, The Practical Sanskrit-English Dictionary (1890) | 34,882 |
| [MD](https://www.sanskrit-lexicon.uni-koeln.de/scans/MDScan/2020/downloads/mdxml.zip) | Arthur Anthony Macdonell, A Sanskrit-English Dictionary (1893) | 20,749 |
| [AE](https://www.sanskrit-lexicon.uni-koeln.de/scans/AEScan/2020/downloads/aexml.zip) | Vaman Shivram Apte, The Student’s English-Sanskrit Dictionary | 11,359 |
| [MWE](https://www.sanskrit-lexicon.uni-koeln.de/scans/MWEScan/2020/downloads/mwexml.zip) | Monier Monier-Williams, A Dictionary, English and Sanskrit (1851) | 32,378 |

The source URLs and checksums are in `sources/dictionary-inputs.json`. The reader uses `h/key1` and the source record number `tail/L`. It keeps the source homonym labels and renders the corrected XML body, excluding superseded text and typesetting metadata. It does not infer aliases from the body or use a parser to choose among entries. In MW, consecutive lettered continuations of the same heading level and key join the preceding article unless a new homonym is given. Twelve MW records have no article body after those exclusions. All their headwords occur in other records. All 194,083 distinct MW keys are searchable.

The importer transcribes SLP1 in Sanskrit keys and marked Sanskrit passages to IAST. English-to-Sanskrit articles also display a Devanagari rendering of these passages. Other prose stays as supplied. The reader converts Devanagari to the same key, including vowel signs, conjuncts, final virāma and avagraha. It treats ṁ and ṃ as equivalent, ignores case, Vedic pitch on vowels and internal compound hyphens, and retains vowel length, retroflexion and sibilants. As in the [Cologne transcription](https://github.com/sanskrit-lexicon/csl-pywork/blob/master/transcoder/slp1_roman.xml), aï and aü distinguish adjacent vowels from ai and au. A middle dot distinguishes a consonant followed by h from an aspirate. Unmarked discovery is limited to suggestions.

The locally served Noto Serif Devanagari variable font comes from [Fontsource](https://cdn.jsdelivr.net/fontsource/fonts/noto-serif-devanagari:vf@latest/devanagari-wght-normal.woff2) under the SIL Open Font License 1.1. Its license accompanies the font.
