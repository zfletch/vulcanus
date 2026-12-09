# LatMor

The six compiled transducers and `README` are distributed by Uwe Springmann, Helmut Schmid, and Dietmar Najock under [Creative Commons Attribution–NonCommercial–ShareAlike 4.0 International](https://creativecommons.org/licenses/by-nc-sa/4.0/). The transducer files in this directory are the unmodified files from the [published archive](https://www.cis.uni-muenchen.de/~schmid/tools/LatMor/LatMor.zip).

Uwe Springmann, Helmut Schmid, and Dietmar Najock. 2016. “LatMor: A Latin Finite-State Morphology Encoding Vowel Quantity.” *Open Linguistics* 2, 386–392. [Publisher’s documentation](https://www.cis.uni-muenchen.de/~schmid/tools/LatMor/)

The JavaScript reader in this application implements the standard [SFST](https://www.cis.uni-muenchen.de/~schmid/tools/SFST/) binary format.

## Vulcanus verb citation table

The local [citation table](citations.tsv) is a modified data product derived from the published LatMor transducers by Springmann, Schmid, and Najock. The Vulcanus contributors distribute the table under the same [CC BY-NC-SA 4.0 license](https://creativecommons.org/licenses/by-nc-sa/4.0/). The software has a separate MIT license.

Each row keeps the full native lemma, including its quantities, the first available native paradigm, all generated candidate forms, the selected citation if any, the decision, and the evidence. The reader uses the selected citation as written. With an empty citation it keeps the native lemma.

The audit enumerates 8,944 quantity-bearing verb lemmas and independently recovers the same 8,842 unmarked spellings from the analysis and generation transducers. Of these, 8,266 use a single native form supported by a primary dictionary spelling and 144 have an individually recorded decision. A matching spelling measures coverage. It does not verify the identity of an ancient verb. The remaining 534 have no adopted citation, including five with multiple unresolved native alternatives.

To reproduce the inventory and all candidate round trips, run `node scripts/audit_citations.cjs` from the checkout. To review editorial decisions, filter the table by its `decision` column. The source IDs and printed forms in the evidence column refer to the pinned editions. The reader never generates a candidate or chooses a citation based on installed dictionaries.
