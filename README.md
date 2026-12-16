# Vulcanus

The public reader is available on [GitHub Pages](https://zfletch.github.io/vulcanus/). Each push to `main` rebuilds and tests the dictionaries, then publishes the static reader. The public site loads Greek morphology data from the pinned Alpheios source on first use and caches the verified files in the browser. All word analysis runs on the device.

For a fresh checkout, run `python3 scripts/build.py` to generate the local reader and its data. The build stamps the current short Git revision into the reader footer. The generated `index.html` and release marker stay outside version control. The built reader opens directly in Safari on the Mac mini.

```sh
open -a Safari ~/a/vulcanus/index.html
```

The following command serves the app over HTTP on the Mac mini. [Local address](http://127.0.0.1:8765/)

```sh
cd ~/a/vulcanus
./start
```

To access Vulcanus from another computer on the same network, pass the Mini’s current LAN address. For example, with the Mini at `192.168.8.149`, run this in its Terminal and open [Vulcanus](http://192.168.8.149:8765/) on the other computer.

```sh
~/a/vulcanus/start --bind 192.168.8.149
```

Press Control-C to stop the server. Repeat the same command to restart it. Both modes use the bundled data and work offline.

## Reader settings and phone access

The homepage reopens the last lookup saved in this browser. A first visit opens the Greek headword μῆνις. Choose an analysis, browse neighboring headwords, or open **Matches** in the sidebar. Scroll the list to load further matches. On a phone, expand the section above the entries to use these controls. The theme button saves a light or dark preference in this browser.

The triangle beside a dictionary name collapses that article. The headword and homograph number stay visible. Open Settings in the top bar to select dictionaries for results, suggestions, and the alphabetical index. Choices are stored in the current browser. Bailly 2020 (Greek–French) and Gaffiot 2016 (Latin–French) start switched off. All other dictionaries start enabled. LatMor and Morpheus can still analyze a form with every dictionary switched off.

Open Vulcanus on the phone while connected to the Mini’s network. In Safari, use **Share → Add to Home Screen**, enable **Open as Web App** if offered, and tap **Add**. In Android Chrome, use the browser menu to install Vulcanus or create a Home Screen shortcut. Compatible browsers also offer an install button in Settings.

The phone loads dictionary data as needed from the host. The Mini’s HTTP address supports Home Screen shortcuts and automatic reader updates. HTTPS hosts also support Chrome’s install prompt. The update check runs when the reader opens, returns to the foreground, or navigates. It checks periodically while visible and applies the new build at the next lookup or return. A partially typed search can be submitted before the update takes effect.

The **Offline dictionaries** section in Settings saves complete editions on this device. The first download also saves the reader, source notices and both morphology engines. The size beside an edition includes its index, every article block, and the files for searching article text. Autenrieth also includes its illustrated PDF. **Download all** includes the two French dictionaries, and the dictionary switches still control which editions appear in searches.

The HTTPS site verifies each file before marking an edition ready. An interrupted download can reuse files it already verified. **Discard partial download** frees those files while keeping saved dictionaries. When a new release arrives, the reader keeps using the previous release until the selected editions and shared files have been verified together. Removing the last edition also frees the shared files. A browser may clear local storage. Reopen Settings to check the saved editions or repair missing files.

The [MIT license](LICENSE) covers the Vulcanus software. Each dictionary and morphology engine retains the terms listed on the reader’s Sources page. The bundled [Tinos](https://github.com/googlefonts/tinos/tree/3b4482a99b80ea5fc75f187b1be3120a3f5905b3) and [Arimo](https://github.com/googlefonts/arimo/tree/4a6255f269916ae7ad3fc2706b0935e7621396b8) webfonts retain their original SIL Open Font Licenses. [Tinos license](app/fonts/tinos-3b4482a9/OFL.txt) · [Arimo license](app/fonts/arimo-4a6255f2/OFL.txt)

The regular Tinos webfont omits the attachment points for a breve above a macron. Vulcanus restores the designer’s positions for the twelve uppercase and lowercase Latin macron vowels. The original [Tinos design source](https://github.com/googlefonts/tinos/blob/3b4482a99b80ea5fc75f187b1be3120a3f5905b3/sources/Tinos-Regular.glyphs) and the [reproduction script](scripts/restore_tinos_breve.py) document the change.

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

For the 16 Silva headword pairs that share an article URL, the additional record displays the publisher’s search-index wording. The distinction appears on the entry. Source notices and editorial credits are available in the app under **Sources** and in `sources/`.

Submitting a word opens every enabled entry with the same normalized headword, including independently marked subentries. The original query stays in the search field when a reader selects a different headword. On a phone the analyses and headword browser open by default when the selected word has no entries. The sidebar shows the active view. Each direction starts on Morphology or Related. Choose **Matches** to see headwords whose articles contain the query. Selecting one of those headwords opens its exact entries. [Lookup rules and source fields](docs/lookup.md)

The Smith & Hall reader package comes from the sibling `vulcanus-smith-hall` edition. A pinned copy in `sources/smith-hall/` makes the build self-contained. Run `python3 scripts/build.py sh` to reproduce its 151 article blocks. The editors restored all 1,095 formerly detached passages to their 245 printed entries. The reader preserves stable record IDs and per-entry review status. This checkpoint adds 1,295 searchable headings and displays 48 reading notes across 45 entries. The editors have directly compared 19 of 964 main-dictionary pages with the facsimile. The separate, provisional proper-name index can be consulted in the facsimile linked from **Sources**. [Source and reuse terms](sources/smith-hall/RIGHTS.md)

LatMor retains native readings, quantities, and compound and enclitic analyses. Selecting a verb uses its fixed, quantity-sensitive citation from the [LatMor table](sources/latmor/citations.tsv). Other Latin lemmas and all Greek lemmas use their native spelling. A parser reading remains available with every dictionary disabled. [Citation provenance and reproducible audit](sources/latmor/NOTICE.md)

**From Greek** accepts polytonic Greek, unaccented Greek, and Perseus Beta Code. It shows possible Morpheus readings and links matching lemmas in the selected dictionaries. **To Greek** searches Woodhouse and the Ancient Greek Wikimedia glossary. Saved links use `?lang=grc&q=μῆνιν` and `?lang=en-grc&q=river`. The dictionary text, parser, and illustrated Autenrieth facsimile all open locally. Source editions and revisions are recorded under `sources/`. The [Morpheus notice](sources/morpheus/NOTICE.md) records the upstream review needed for public distribution of the stem data.

## Rebuild and verify

Run these checks from the project folder.

```sh
python3 scripts/build.py
python3 -m unittest discover -s tests -p 'test_*.py'
node --test tests/*.test.cjs
VULCANUS_MORPH_AUDIT=1 node --test tests/morphology.test.cjs
```

Every full or partial data build also stamps the static reader. For a reader-only change, run `python3 scripts/build.py reader`. The release identifier covers the reader, phone icons, dictionary indexes and parser models. The indexes identify their article blocks by content hash. The same files work under a static host’s project subdirectory.

The optional mobile-browser suite runs with `node --test tests/reader.browser.cjs` when Playwright Core and its Chromium and WebKit browsers are available. It serves test releases on loopback. Set `VULCANUS_READER_URL` to the Mini or Pages URL to exercise that reader as well, including Greek morphology across page loads.

The offline-browser suite takes a staged Pages directory. Run `python3 scripts/build_pages.py _site`, then `VULCANUS_OFFLINE_SITE=_site node --test tests/offline.browser.cjs` with Playwright Core, Chromium, and WebKit installed. The tests use temporary browser profiles and a loopback server. Set `VULCANUS_TEST_TLS_CERT` and `VULCANUS_TEST_TLS_KEY` to a temporary test certificate and key to exercise HTTPS.

The build verifies the Git blob hashes of the pinned dictionary sources, checks the Silva articles against the publisher’s full index, and checks the WASM package and Greek stem files before packaging them. The seven additional source snapshots and their SHA-256 checksums are recorded in `sources/dictionary-inputs.json`. To rebuild them, run `python3 scripts/build.py elem middle cun ubs wiki gaff bailly`. Reading the app requires only a browser. Rebuilding uses Python’s standard library and Node.js.

### Cloudflare Pages

Use a separate Pages project for Vulcanus.

- Framework preset: None
- Root directory: repository root
- Build command: `sh scripts/build_cloudflare_pages.sh`
- Build output directory: `_site`
- Build environment: `NODE_VERSION=24` (matches GitHub Actions)

The build uses the same public assets as GitHub Pages and checks the
[Cloudflare Pages Free plan limits](https://developers.cloudflare.com/pages/platform/limits/#files).
No R2 bucket is needed. Before attaching the custom domain, open a linked
Autenrieth figure on the Pages preview and download Autenrieth in Settings.
Reload offline and open a lookup and its figure. Existing downloads on GitHub
Pages stay on that origin; download dictionaries again on the new domain.
