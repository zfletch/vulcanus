# Reader lookup

The search field and the URL parameter `q` retain the submitted word. An optional `head` selects a different headword inside that search. A normal lookup returns the union of each enabled edition’s exact entries for the selected key. Submitting a new query clears the previous selection. An `entry` link opens the specified article or reports that it is unavailable. Browser history and reload use the same resolver. A bare home URL restores the previous lookup from local browser storage, including its direction, query, and any explicit headword or article. Reference pages leave it untouched. A first visit, invalid saved record, or unavailable storage opens μῆνις.

## Headwords

The reader and text-index builder both import `app/orthography.js`. Keys lowercase the text, remove combining marks after canonical decomposition (including Greek iota subscript), join an internal printed hyphen between letters, expand æ and œ, and trim and collapse whitespace. Latin also equates i/j and u/v. Greek folds letter case, including typographic beta and final sigma. The Greek input box also accepts Perseus Beta Code. A leading or trailing hyphen remains part of a headword, as do apostrophes, brackets and parentheses. Morphological class, gender, number and vowel quantity do not restrict the exact set.

A source alternate with a distinct key can be selected from suggestions or the alphabet. For example, PULL UP opens both Smith & Hall records that explicitly carry that heading. Latin suggestions and both headword lists use i for j and omit printed compound hyphens and quantity marks. Greek suggestions merge accent variants. Both Greek sidebar lists join internal printed hyphens and omit vowel macrons and breves. They retain breathings, accents, iota subscripts and affix-edge hyphens, and group canonically equivalent spellings. Distinct printed accents and capitalizations have separate rows. Each opens the complete exact set. Articles retain the source spelling.

| Edition | Fields admitted to exact lookup |
| --- | --- |
| Lewis & Short | The printed `head@orth_orig`, the text of `head`, the edition’s lexical `div1@key` without encoded quantity markers or a trailing structural number, and complete, direct `orth[type=alt]` spellings. A leading or trailing hyphen marks an incomplete alternate. |
| Elementary, Middle Liddell, LSJ, Autenrieth | The native entry key and attested head or form spelling. Structural homonym numbers are metadata. Autenrieth’s direct orthography fields can contain comma-separated, complete spellings. |
| Gaffiot, Bailly | Gaffiot’s lexical field and corresponding printed heading. Bailly’s StarDict index heading with its superscript homonym number separated. |
| Cunliffe, UBS | Cunliffe’s headword, key, alternate-key list and published key-to-record index. UBS’s lemma and AlternateLemmas, including complete forms separated by the source’s vertical bar. |
| Riddle & Arnold, Woodhouse | The transcribed record heading, including standalone proper-name records. |
| Smith & Hall | The [pinned transcription](../sources/smith-hall/SOURCES.txt) supplies `headword` and `aliases` for articles, subentries and proper names. An explicit `target_id` links to one record. Ambiguous references open an exact search for `lookup_target`. References without a destination remain in print. |
| Silva | Published index titles and article headwords. Records sharing a page URL retain their individual identities. |
| Ancient Greek Wikimedia glossary | The transcribed head field, literal alternatives enumerated in a heading, printed parenthesized acronyms, element symbols, and explicitly labeled table cells. A spaced parenthetical qualifier retains the complete label as an alternate. An inline optional ending such as *Atom(e)* stays literal. The five mixed-script headings retain their printed Greek initial. |

A cross-reference in article prose stays in that article. A cross-reference with its own dictionary head is independently searchable. The text search also finds printed variants that have no encoded headword relationship.

### Greek headword punctuation

Headword lookup, suggestions, Entries and Matches labels omit a single terminal ano teleia (U+0387 or its canonical equivalent U+00B7), allowing whitespace after it. A marked query also finds an edition that prints only the bare headword. The printed article and the submitted query keep their original characters. Interior dots, runs of dots, elision signs and affix markers retain their meaning. LSJ’s `greatscott17.xml`, entry `n24067`, gives `δενέμωρ·` in `head@orth_orig` and `δενέμωρ` in the head text. Both inputs open that article. Among 4,715 LSJ primary headings ending this way, 16 have trailing spaces and 4,700 have an equivalent bare alias. For the other 15, only the final separator is removed. Their separately encoded alternatives remain searchable. For example, the brackets and missing letters in `ἀνεκλητ[. .]·` survive.

For other closing punctuation, the shared table in `app/orthography.js` records the reviewed spellings. We compared each marked head and alias with the other headword fields of the **same record**, joining internal dashes and ignoring vowel quantity while retaining accents, breathings and case for that comparison. Every occurrence of a marked lookup key in the six pinned editions must have that evidence. The corpus test checks the table against all six editions regardless of a reader’s settings.

| Source evidence | Marked spellings unified |
| --- | --- |
| LSJ `head@orth_orig` alongside head text or entry key | 9 single full stops, including `ἑταιρ-οσύνη.` → `ἑταιροσύνη` |
| Autenrieth `orth` alongside entry key | 5 colons, including `ἐεργάθω:` → `ἐεργάθω` |
| Middle Liddell `form/orth` alongside entry key | 10 asterisks and 1 dagger, including `ἔργω*` → `ἔργω` |

Of 40 distinct marked keys examined for these other endings (full stop, comma, colon, question mark or semicolon, exclamation mark, asterisk, dagger), 25 met the rule and 15 retain the mark. Middle Liddell uses `pote/rwqi;` in both fields of `n27184`. Greek question mark U+037E and semicolon U+003B therefore open `ποτέρωθι;`, while the bare spelling opens the editions that encode it. Autenrieth’s `Ρ.` (`n8202`) and LSJ’s incomplete `κᾰρυ-χρ..` (`n53544`) likewise retain their dots. Middle Liddell pairs `πός*` with `πός`, but Bailly independently indexes `πός*` without that alias. The two queries keep their distinct sets of articles. Source articles, morphology input, and literal article-text queries and indexes use their original data.

### Chicago subentries

There are 4,145 independently searchable senses. A direct sense must begin with a full Latin `orth`, optionally preceded by the printed word “Hence”. Its next element must be `itype`, `pos`, `gen`, or a printed `abbr` of “adj.”, “adv.”, “adj. comp.”, “adv. comp.” or “adv. temp.”. Intervening prose disqualifies it. Four abbreviated or truncated spellings and one spelling prefixed by a sense label failed this check. Their passages remain in their parent articles. An exact subentry displays the marked sense and links its parent. For example, Ăbantēus remains available under Ăbas with Elementary and Gaffiot disabled.

## Morphology

LatMor reads the supplied surface form with its native transducer. Quantities in the output lemma are retained. Each constituent lemma of an enclitic or compound reading is available. A verb uses its full quantity-sensitive lemma to look up a citation in the fixed [citation table](../sources/latmor/citations.tsv). The table has 8,944 rows, including 534 with no adopted citation. Other parts of speech and unmapped verbs retain their native lemma. The [LatMor notice](../sources/latmor/NOTICE.md) describes the evidence and full audit.

Morpheus receives the supplied Greek spelling or its Beta Code equivalent. Its native accent-insensitive flag handles input without accents. A missing breathing can still produce no analysis. A native trailing homonym number remains visible as metadata. All analysis rows whose citation key equals the active headword are selected. Rows are independent of enabled dictionaries. Selecting an analysis with no matching headword displays **No matches**.

## Article text

Opening **Matches** in the sidebar searches the literal input script from four letters or digits onward. Roman letters can therefore find English glosses in Greek articles. Use Greek script to search the Greek text itself. The build uses the same key function on visible article text and the reader uses it on the query. Inline formatting preserves word boundaries as printed. Attributes, hidden text, closed notes, and code or template elements outside the visible article are excluded. Chicago subentries index the same passage as their own card. Four-character filters identify candidate chunks. Every result is confirmed by a literal substring check in the normalized text, then deduplicated by headword. Results use the alphabetical browser’s rows and keyboard controls. Opening the list keeps the current articles in place. Selecting a headword opens its complete exact set.

Results follow enabled edition order, then record order. Loading starts on opening Matches. The reader takes up to 32 headwords or four filter/body reads at a time and yields between batches. It continues while the viewport needs more rows and resumes near its end. Sparse searches run until the viewport fills or the index is exhausted. Switching views pauses the search and retains its position. A different search or direction cancels outstanding network reads. The visible options report an unknown total to assistive technology until the search finishes. Article text from an unavailable edition is never declared searched. A dictionary download includes all its search files. For the 14 editions in this revision they total about 104.2 MB (99.3 MiB). The largest filter is under 89 KB and the largest body chunk is under 48 KB.

## Article links and updates

Smith & Hall's previous numbered links are resolved through the [ordered native ID list](../sources/smith-hall/legacy-ids.txt.gz) from its verified staging package. Five former records now occur within other articles. Their retired IDs report unavailability. No old position is interpreted against the new book order.

New links use the edition’s native ID or a content fingerprint where it has no ID. Structured subentries also identify the source sense. Ambiguous duplicate IDs are disambiguated with article content. Older numbered links are accepted only for verified ordered article blocks, including both verified Wikimedia heading versions. A disabled source, missing saved edition, unknown ID, or a changed article without a stable source ID reports unavailability. Lookup never selects a replacement article in another edition. Offline releases verify the index, complete article and text-search inventories, parser data and reader shell before activation. The published worker can obtain the same release through its original inventory URL, including its three previously saved native models. New installations read a separate inventory and omit those 5,674,393 compatibility bytes.
