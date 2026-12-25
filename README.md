# Vulcanus

Vulcanus is a collection of lexica and morphological parsers for Latin, ancient Greek and Sanskrit, with dictionaries for both directions. It is inspired by [Logeion](https://logeion.uchicago.edu/), [LSJ.gr](https://lsj.gr) and similar projects. The code is free and open source and the data sources are all available under terms that allow reuse. When/if more editions become available, they will be added. If there is an edition you think should be included, please create a GitHub Issue.

## Offline use

There is no plan for a Vulcanus app, but, by using iOS' and Android's "add to homepage" feature, it can be used like one. The editions can also be downloaded for offline use. The reader, fonts, lexica and morphological parsers are served by the same site; no third-party service is needed for lookups. This is described in the `Settings` page within Vulcanus.

## Editions

| Source | Type | From | License |
| --- | --- | --- | --- |
| Chicago Lewis & Short | Latin to English dictionary | [Chicago edition of the Perseus text](https://github.com/helmadik/LewisShortLogeion) | CC BY-SA 4.0 |
| LatMor | Latin morphological parser | [University of Munich](https://www.cis.uni-muenchen.de/~schmid/tools/LatMor/) | CC BY-NC-SA 4.0 |
| Riddle & Arnold | English to Latin dictionary | [Fergus Walsh’s edition](https://github.com/FergusJPWalsh/riddle-arnold) | CC BY-SA 4.0 |
| Smith & Hall 1871 | English to Latin dictionary and Index of Proper Names | [Smith–Hall Transcription project](https://github.com/zfletch/smith-hall-transcription), based on Distributed Proofreaders and [Nikita Murzintcev](https://latin-dict.github.io/dictionaries/SmithHall1871.html) | [CC BY 4.0 for original contributions](sources/smith-hall/RIGHTS.md), public-domain text |
| Morgan–Owens Silva 3.1 | English to Neo-Latin dictionary | [Neo-Latin Lexicon](https://neolatinlexicon.org/latin/) | CC BY-NC-ND 4.0 |
| Liddell–Scott–Jones | Ancient Greek to English dictionary | [Chicago edition of the Perseus text](https://github.com/helmadik/LSJLogeion) | CC BY-SA 4.0 |
| Autenrieth | Homeric Greek to English dictionary | [Perseus Project via Homerica](https://github.com/gregorycrane/Homerica/blob/d71ed43cc912d3e053cbb0dd6341f798ea058378/autenrieth.xml); [Internet Archive facsimile](https://archive.org/details/homericdictiona00aute) | Public domain (print); not stated (XML) |
| Woodhouse | English to Ancient Greek dictionary | [Greek Learner Texts](https://github.com/jtauber/woodhouse) | CC BY-SA 4.0 |
| Lewis’s Elementary Latin Dictionary | Latin to English dictionary | [Perseus Project](https://github.com/PerseusDL/lexica) | CC BY-SA 4.0 |
| Middle Liddell | Ancient Greek to English dictionary | [Perseus Project, via Brendan Linskey](https://github.com/blinskey/middle-liddell) | CC BY-SA 3.0 US |
| Cunliffe | Homeric Greek to English dictionary | [Open Greek](https://github.com/open-greek/lexicon-cunliffe) | CC BY-SA 4.0 |
| UBS Dictionary | New Testament Greek to English dictionary | [United Bible Societies](https://github.com/ubsicap/ubs-open-license#ubs-dictionary-of-the-greek-new-testament) | CC BY-SA 4.0 |
| Ancient Greek Wikimedia glossary | English to Ancient Greek glossary | [Wikimedia Incubator](https://incubator.wikimedia.org/w/index.php?oldid=6719350) | CC BY-SA 4.0 |
| Wiktionary | Latin, Ancient Greek and Sanskrit to English dictionaries | [English Wiktionary via Kaikki.org](sources/wiktionary/NOTICE.md) | CC BY-SA 4.0 |
| Gaffiot 2016 | Latin to French dictionary | [Digital Gaffiot JSON](https://github.com/Gaffiot/digital-gaffiot-json) | CC BY-NC-ND 4.0 |
| Bailly 2020 | Ancient Greek to French dictionary | [Gérard Gréco’s StarDict edition](http://gerardgreco.free.fr/spip.php?article52) | CC BY-NC-ND 4.0 |
| Morpheus | Ancient Greek morphological parser | [libmorpheus](https://github.com/defense-humanites/libmorpheus/tree/v0.6.0) and [Perseids Greek stem library](https://github.com/perseids-tools/morpheus/tree/ab6898ffed335fc6169fa02c9940657a9b5a78e0/stemlib/Greek) | AGPL-3.0-or-later, MPL-2.0, MIT (WASM); MPL-2.0 (stems) |
| Monier-Williams 1899 | Sanskrit to English dictionary | [Cologne MW](https://www.sanskrit-lexicon.uni-koeln.de/scans/MWScan/2020/downloads/mwxml.zip) | CC BY-NC-SA 3.0 |
| Apte 1890 | Sanskrit to English dictionary | [Cologne AP90](https://www.sanskrit-lexicon.uni-koeln.de/scans/AP90Scan/2020/downloads/ap90xml.zip) | CC BY-NC-SA 3.0 |
| Macdonell 1893 | Sanskrit to English dictionary | [Cologne MD](https://www.sanskrit-lexicon.uni-koeln.de/scans/MDScan/2020/downloads/mdxml.zip) | CC BY-NC-SA 3.0 |
| Bopp 1847 | Sanskrit to Latin, *Glossarium Sanscritum* | [Cologne BOP](https://www.sanskrit-lexicon.uni-koeln.de/scans/BOPScan/2020/downloads/bopxml.zip) | CC BY-NC-SA 3.0 |
| Grassmann 1873 | Sanskrit to German, *Wörterbuch zum Rig-Veda* | [Cologne GRA](https://www.sanskrit-lexicon.uni-koeln.de/scans/GRAScan/2020/downloads/graxml.zip) | CC BY-NC-SA 3.0 |
| Apte, The Student’s English-Sanskrit Dictionary | English to Sanskrit dictionary | [Cologne AE](https://www.sanskrit-lexicon.uni-koeln.de/scans/AEScan/2020/downloads/aexml.zip) | CC BY-NC-SA 3.0 |
| Monier-Williams 1851 | English to Sanskrit dictionary | [Cologne MWE](https://www.sanskrit-lexicon.uni-koeln.de/scans/MWEScan/2020/downloads/mwexml.zip) | CC BY-NC-SA 3.0 |
| Sanskrit Heritage | Classical Sanskrit morphology | [Gérard Huet](sources/heritage/NOTICE.md) | LGPLLR |

## Wiktionary

Enable **Wiktionary** independently under **From Latin**, **From Greek** or **From Sanskrit** in Settings. All three editions start disabled. Definitions stay visible. Open the sections available for each entry to see pronunciation, etymology, declension or conjugation, and other details. Matches searches the heading and definitions. Purely inflectional entries are filtered out. LatMor, Morpheus and Sanskrit Heritage still analyze inflected words. Each edition is available under **Offline dictionaries**. See the [edition notes](sources/wiktionary/NOTICE.md) for the source snapshot, selection criteria and rebuild instructions.

## Sanskrit

Search in Devanagari or IAST. For example, `कृष्ण` and `kṛṣṇa` open the same entries. Suggestions also help find spellings from unmarked input. Exact search distinguishes `bala` from `bāla`. Macdonell 1893, Bopp 1847 and Grassmann 1873 start disabled. Enable them individually under From Sanskrit in Settings.

In Settings, **Sanskrit script** controls marked passages in dictionary entries in both directions. Choose Devanagari (the default), IAST or Both. The browser remembers this choice. Unmarked text, including Grassmann’s accented Sanskrit, stays as printed.

[Cologne edition notes](sources/cologne/NOTICE.md) explain the headword and transcription rules. [Sanskrit Heritage](sources/heritage/NOTICE.md) analyzes individual forms independently of the dictionaries. Downloading any From Sanskrit dictionary includes the same form bank, stored once.

## Printed page references

The reader puts the start page at the end of the entry details, with `p.` and any column or supplement marker the source supplies. It removes leading zero padding from the page number. The Cologne dictionaries, Autenrieth and Cunliffe supply entry locations. Smith & Hall supplies both a printed page and a scan page. Only the facsimile link uses the scan page.

The Chicago LSJ XML marks page breaks. A citation requires a unique numbered break followed by the next consecutive number, or the final printed break. The files skip 40 numbers and repeat 888 and 1122. This leaves 113,810 entries with page references and 3,375 without.

The current Lewis & Short, Lewis’s Elementary, Gaffiot and Riddle & Arnold files have no reliable entry pagination. Morgan–Owens Silva is a web edition. The reader never treats entry identifiers, sense numbers or references to other works as page numbers.

## Building

For a fresh checkout, run `python3 scripts/build.py` to generate the local reader and its data. The build adds the current short Git revision into the reader footer.
