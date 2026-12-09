(() => {
  "use strict";
  const q = selector => document.querySelector(selector);
  const content = q("#content");
  const form = q("#search");
  const input = q("#query");
  const list = q("#headwords");
  const noMatch = "No matching entry.";
  const cache = new Map();
  const indexes = new Map();
  let generation = 0;
  let suggestGeneration = 0;

  const newEditions = {
    elem: {name:"Lewis’s Elementary Latin Dictionary", code:"EL", description:"Latin–English school dictionary",
      credit:"Charlton T. Lewis · Perseus Digital Library", url:"https://github.com/PerseusDL/lexica",
      notice:"Charlton T. Lewis’s An Elementary Latin Dictionary (1890), digitized by the Perseus Project at Tufts University through a gift in the name of Carol F. Ross. Vulcanus indexes the TEI edition and renders its entries in HTML.",
      notes:"sources/lewis-elementary/README.upstream.md", perseus:true},
    gaff: {name:"Gaffiot 2016", code:"Gaf.", description:"Latin definitions in French",
      credit:"Félix Gaffiot · Gérard Gréco, Mark De Wilde, Bernard Maréchal and Katsuhiko Ôkubo",
      url:"http://gerardgreco.free.fr/spip.php?article47", license:"by-nc-nd/4.0", language:"French",
      notice:"The 2016 edition of Félix Gaffiot’s Dictionnaire latin–français, edited by Gérard Gréco, Mark De Wilde, Bernard Maréchal and Katsuhiko Ôkubo. The reader displays the French text from the digital-gaffiot JSON transcription of the May 2016 release. © Gérard Gréco 2015–2016. The edition notes give the May 2, 2016 source date and the editors’ full reuse terms.",
      notes:"sources/gaffiot/README.upstream.md"},
    middle: {name:"Middle Liddell", code:"ML", description:"Intermediate Greek–English lexicon",
      credit:"H. G. Liddell and R. Scott · Perseus Digital Library · Benjamin Linskey", url:"https://github.com/blinskey/middle-liddell",
      notice:"An Intermediate Greek–English Lexicon (1889), by Henry George Liddell and Robert Scott. The Perseus Project at Tufts University prepared the electronic edition with support from the Annenberg/CPB Project. Vulcanus renders Benjamin Linskey’s maintained transcription, converting Beta Code to Unicode Greek.",
      perseus:true, license:"by-sa/3.0/us", notes:"sources/middle-liddell/LICENSE.md"},
    cun: {name:"Cunliffe", code:"Cun.", description:"Homeric Greek, with references to the Iliad and Odyssey",
      credit:"Richard John Cunliffe · Perseus Digital Library · Gregory Crane, Helma Dik and Open Greek", url:"https://github.com/open-greek/lexicon-cunliffe",
      notice:"Richard John Cunliffe’s A Lexicon of the Homeric Dialect (1924). Open Greek’s November 30, 2026 edition was checked against the University of Michigan copy. It draws on the Perseus transcription edited by Gregory Crane and Helma Dik. Vulcanus indexes the main lexicon and its prefixes and suffixes, with the edition’s corrections and links to the printed pages.",
      notes:"sources/cunliffe/README.open-greek.md", perseus:true},
    ubs: {name:"UBS Dictionary", code:"UBS", description:"Greek New Testament vocabulary and Scripture references",
      credit:"© United Bible Societies 2023 · Scripture references from SIL", url:"https://github.com/ubsicap/ubs-open-license/tree/a15a96cfaa4ca18a6c0339016645ba1e534db3c8/dictionaries/greek",
      notice:"UBS Dictionary of the Greek New Testament, English edition 1.1, © United Bible Societies 2023. Derived from the Semantic Dictionary of Biblical Greek and the Greek–English Lexicon of the New Testament Based on Semantic Domains by J. P. Louw and Eugene A. Nida. SIL contributed the Scripture references. Vulcanus renders the published glosses, definitions, references and semantic domains as HTML.",
      notes:"sources/ubs/README.upstream.md"},
    bailly: {name:"Bailly 2020", code:"Bail.", description:"Ancient Greek definitions in French",
      credit:"Anatole Bailly · Gérard Gréco, André Charbonnet, Mark De Wilde and Bernard Maréchal",
      url:"https://chaerephon.e-monsite.com/pages/litterature/grec-ancien/bailly2020.html", license:"by-nc-nd/4.0", language:"French",
      notice:"Anatole Bailly’s Dictionnaire grec–français, Bailly 2020 Hugo Chávez edition. The reader displays André Charbonnet’s StarDict 4.8 articles from the February 28, 2023 source text of the reference edition edited by Gérard Gréco, André Charbonnet, Mark De Wilde and Bernard Maréchal. © Gérard Gréco 2018–2026. The edition and its full reuse notice are linked below.",
      notes:"sources/bailly/LICENSE.txt", referenceURL:"http://gerardgreco.free.fr/spip.php?article52"},
    wiki: {name:"Ancient Greek Wikimedia glossary", code:"WM", description:"English to Greek for modern concepts",
      credit:"Ancient Greek project contributors · Wikimedia Incubator", url:"https://incubator.wikimedia.org/w/index.php?oldid=6719350",
      notice:"Erudite Greek terms for modern concepts is a community glossary for writing about contemporary subjects in Ancient Greek. Its entries include modern coinages and Katharevousa vocabulary. This searchable snapshot of revision 6719350 preserves the published translations, language columns and usage notes.",
      notes:"https://incubator.wikimedia.org/w/index.php?curid=58560&action=history", notesLabel:"Contributors and revision history"}
  };
  const defaultOff = new Set(["gaff","bailly"]);
  const names = {ls:"Lewis & Short", ra:"Riddle & Arnold", sh:"Smith & Hall", si:"Morgan–Owens Silva", lsj:"LSJ", aut:"Autenrieth", wood:"Woodhouse"};
  const credits = {ls:"Perseus Digital Library · Chicago edition", ra:"Digitized by Fergus Walsh",
    sh:"Distributed Proofreaders · Nikita Murzintcev · Vulcanus working edition",
    si:"David W. Morgan · Patrick M. Owens, editor", lsj:"Perseus Digital Library · Helma Dik and the Logeion editors",
    aut:"Georg Autenrieth · Robert P. Keep · Isaac Flagg · Perseus Digital Library", wood:"S. C. Woodhouse · Greek Learner Texts edition, James Tauber"};
  const sources = {ls:"https://github.com/helmadik/LewisShortLogeion",ra:"https://github.com/FergusJPWalsh/riddle-arnold",
    sh:"https://latin-dict.github.io/dictionaries/SmithHall1871.html",
    lsj:"https://github.com/helmadik/LSJLogeion", aut:"https://github.com/gregorycrane/Homerica/blob/d71ed43cc912d3e053cbb0dd6341f798ea058378/autenrieth.xml",
    wood:"https://github.com/jtauber/woodhouse"};
  for (const [id, edition] of Object.entries(newEditions)) {
    names[id] = edition.name;
    credits[id] = edition.credit;
    sources[id] = edition.url;
  }
  const directions = {la:["ls","elem","gaff"], en:["ra","sh","si"], grc:["lsj","middle","aut","cun","ubs","bailly"], "en-grc":["wood","wiki"]};
  const languageNames = {la:"From Latin", en:"To Latin", grc:"From Greek", "en-grc":"To Greek"};
  const preferencePrefix = "vulcanus.dictionary.v1.";
  let sessionOnly = false;
  let disabled = readPreferences();

  function readPreferences() {
    try {
      return new Set(Object.keys(names).filter(id => {
        const saved = localStorage.getItem(preferencePrefix + id);
        return saved === "off" || (saved !== "on" && defaultOff.has(id));
      }));
    } catch { /* Private or file browsing can restrict storage. */ }
    return new Set(defaultOff);
  }

  const enabledSources = lang => directions[lang].filter(id => !disabled.has(id));
  async function catalogsFor(lang, savedOnly = false) {
    const ids = enabledSources(lang), saved = await VulcanusOffline.savedEditions();
    const cached = () => Promise.all(ids.filter(id => saved.includes(id)).map(edition));
    if (saved && (savedOnly || !navigator.onLine)) return cached();
    try { return await Promise.all(ids.map(edition)); }
    catch (error) { if (saved) return cached(); throw error; }
  }
  const placeholders = {la:"Latin headword or inflected form", en:"Word or phrase to translate", grc:"Greek word or Beta Code", "en-grc":"Word or phrase to translate"};
  const titles = {V:"verb",N:"noun",ADJ:"adjective",ADV:"adverb",INTJ:"interjection",CONJ:"conjunction",NUM:"numeral",PRO:"pronoun",PREP:"preposition",PN:"proper name",PART:"particle"};
  const tags = {pres:"present",imperf:"imperfect",perf:"perfect",pqperf:"pluperfect",future:"future",futureI:"future",futureII:"future perfect",ind:"indicative",subj:"subjunctive",imp:"imperative",inf:"infinitive",part:"participle",gerund:"gerund",gerundivum:"gerundive",supinI:"first supine",supinII:"second supine",active:"active",passive:"passive",deponens:"deponent",sg:"singular",pl:"plural",masc:"masculine",fem:"feminine",neut:"neuter",nom:"nominative",gen:"genitive",dat:"dative",acc:"accusative",abl:"ablative",voc:"vocative",loc:"locative",1:"1st person",2:"2nd person",3:"3rd person",positive:"positive",comparative:"comparative",superlative:"superlative",card:"cardinal",ord:"ordinal",dist:"distributive",mult:"multiplicative",dig:"digits",dem:"demonstrative",indef:"indefinite",pers:"personal",poss:"possessive",quest:"interrogative",refl:"reflexive",rel:"relative",adj:"adjectival",alt:"alternate form",CAP:"capitalized",Cap:"capitalized",UC:"uppercase",i2j:"j spelling"};
  const number = n => new Intl.NumberFormat("en").format(n);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
  const cleanLabel = (entry, homonym = entry.homonym) => esc(entry.head) + (homonym ? ' <small>' + esc(homonym) + '</small>' : "");
  const querySpelling = (lang,word) => lang === "la" || lang === "grc" ? VulcanusOrthography.joinHeadword(word) : word;
  const href = (lang, query, headword = false) => "?" + new URLSearchParams({
    lang,q:querySpelling(lang,query),...(headword ? {headword:1} : {})
  });
  const entryURL = (base, id) => base + "&" + new URLSearchParams({entry:id});
  const link = (url, label) => '<a data-local href="' + esc(url) + '">' + label + '</a>';

  class AssetLoadError extends Error {}

  function load(path) {
    if (cache.has(path)) return cache.get(path);
    const promise = new Promise((resolve,reject) => {
      const script = document.createElement("script");
      // Classic local scripts also work when the dictionary is opened directly from Finder.
      script.src = VulcanusInstall.dataURL(path);
      script.onload = () => {
        const value = script.lexiconData;
        script.remove();
        if (value === undefined) reject(new Error("Empty local data file " + path));
        else resolve(value);
      };
      script.onerror = () => { script.remove(); reject(new AssetLoadError("Could not open app/data/" + path + ".js")); };
      document.head.append(script);
    }).catch(error => { cache.delete(path); throw error; });
    cache.set(path,promise);
    return promise;
  }

  function edition(source) {
    if (!indexes.has(source)) {
      indexes.set(source,load(source + "/index").then(data => LexiconLookup.indexEdition(source,data))
        .catch(error => { indexes.delete(source); throw error; }));
    }
    return indexes.get(source);
  }

  const modelCache = new Map();
  function model(name) {
    if (!modelCache.has(name)) {
      modelCache.set(name, load("models/" + name).then(encoded =>
        new SFST(Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0))))
        .catch(error => { modelCache.delete(name); throw error; }));
    }
    return modelCache.get(name);
  }

  async function modelsFor(term) {
    const keys = ["quantity","generator"];
    if (/[\u0304\u0306]/u.test(term.normalize("NFD"))) keys.push("macronizer","surface");
    else keys.push("ascii");
    const values = await Promise.all(keys.map(model));
    return Object.fromEntries(keys.map((key,i) => [key,values[i]]));
  }

  async function articleData(entry, catalog) {
    const bucket = Math.floor(entry.ordinal / catalog.blockSize);
    const data = await load(entry.source + "/" + (catalog.blocks?.[bucket] ?? bucket));
    return data[entry.ordinal % catalog.blockSize];
  }

  async function entryCard(entry) {
    const catalog = await edition(entry.source);
    return card(entry,await articleData(entry,catalog),catalog);
  }

  function smithHallBody(body, catalog) {
    const template = document.createElement("template");
    template.innerHTML = body.html;
    for (const ref of template.content.querySelectorAll('a[data-sh-reference="found"]')) {
      const term = new URLSearchParams(ref.getAttribute("href").slice(1)).get("q");
      const matches = LexiconLookup.exact(catalog,term);
      if (matches.length === 1) ref.setAttribute("href",entryURL(href("en",term),matches[0].id));
    }
    return template.innerHTML;
  }

  const smithHallReview = {unreviewed:"Unreviewed transcription", locus_image_reviewed:"Passage checked against scan (AI)",
    entry_image_reviewed:"Entry checked against scan (AI)"};

  function displayHomonym(entry, catalog) {
    if (entry.homonym || !["ra","sh","si","wood"].includes(entry.source)) return entry.homonym;
    const peers = (catalog.byKey.get(catalog.keyOf(entry.head)) || []).filter(other => other.head === entry.head);
    return peers.length > 1 ? peers.indexOf(entry) + 1 : "";
  }

  function editionLicense(id) {
    const info = newEditions[id];
    const path = info.license || "by-sa/4.0";
    const [type,version,country] = path.split("/");
    return '<a href="https://creativecommons.org/licenses/' + path + '/">CC ' + type.toUpperCase() + ' ' +
      version + (country ? ' ' + country.toUpperCase() : '') + '</a>';
  }

  function editionNotices() {
    const fontLicenses = q("#font-licenses");
    for (const info of Object.values(directions).flat().filter(id => newEditions[id])) {
      const e = newEditions[info];
      const references = ['<a href="' + esc(e.url) + '">Source edition</a>',editionLicense(info)];
      if (e.referenceURL) references.push('<a href="' + esc(e.referenceURL) + '">Editors’ reference edition</a>');
      if (e.perseus) references.push('<a href="https://www.perseus.tufts.edu/">Perseus Digital Library</a>');
      references.push('<a href="' + esc(e.notes) + '">' + esc(e.notesLabel || "Edition notes") + '</a>');
      fontLicenses.insertAdjacentHTML("beforebegin",'<article class="notice"><div><span class="source-code">' +
        esc(e.code) + '</span></div><div><h2>' + esc(e.name) + '</h2><p>' + esc(e.notice) +
        '</p><p class="references">' + references.join(" ") + '</p></div></article>');
    }
  }

  function card(entry, body, catalog) {
    const source = entry.source;
    const external = esc(body.url || sources[source]);
    const homonymLabel = entry.homonym ? '<span class="sr-only">Homonym </span>' + esc(entry.homonym) : "";
    const label = source === "ls" ? (entry.sense !== undefined ? "Under " + esc(body.head) : homonymLabel)
      : source === "sh" ? [body.role === "subentry" ? "Subentry" : "", body.sourcePage && "p. " + esc(body.sourcePage),
        smithHallReview[body.reviewStatus]].filter(Boolean).join(" · ")
      : source === "si" ? (body.sharedUrl ? "Silva 3.1 · Published index" : "Silva 3.1")
      : body.division ? esc(body.division) : [homonymLabel,
        body.page ? "p. " + esc(body.page) : ""].filter(Boolean).join(" · ");
    let bodyHTML = body.html;
    if (source === "ra") {
      // Walsh's printed delimiter remains visible in its original position.
      bodyHTML = body.text.split("||").map((sense,i) =>
        '<p class="ra-sense">' + (i ? '||' : '') + esc(sense) + '</p>').join("");
    }
    if (source === "sh") bodyHTML = smithHallBody(body,catalog);
    const heading = ["ls","lsj","aut","sh","elem","middle","bailly","gaff","cun"].includes(source) ? "" : '<h3>' + esc(body.head) + '</h3>';
    const shared = body.sharedUrl ? ' · Shared article for <a href="' + esc(body.sharedUrl) + '">' + esc(body.sharedHead) + '</a>' : "";
    const license = source === "si" ? "by-nc-nd" : "by-sa";
    const licenseLink = newEditions[source] ? editionLicense(source) : source === "sh" ? '<a href="sources/smith-hall/RIGHTS.md">Public domain and CC0</a>' :
      source === "aut" ? '<a href="sources/autenrieth/NOTICE.md">Edition notes</a>' :
      '<a href="https://creativecommons.org/licenses/' + license + '/4.0/">CC ' + license.toUpperCase() + ' 4.0</a>';
    const sourceLabel = ["sh","cun"].includes(source) ? "Facsimile" : "Source";
    const recordId = source === "sh" ? ' · ' + esc(body.originalId) : "";
    const panel = "entry-content-" + esc(entry.id);
    const homonym = displayHomonym(entry,catalog);
    const buttonName = esc([entry.head,homonym].filter(Boolean).join(" ") + ", " + names[source]);
    return '<article class="article" id="article-' + esc(entry.id) + '"><header><h2><button type="button" class="entry-toggle" aria-label="' +
      buttonName + '" aria-expanded="true" aria-controls="' + panel + '">' + esc(names[source]) + '</button></h2>' +
      '<span class="entry-identifier">' + cleanLabel(entry,homonym) + '</span><span class="category">' + label +
      '</span><a class="source-link" href="' + external + '">' + sourceLabel + '</a></header><div id="' + panel + '"><div class="article-body ' +
      (source === "si" ? "silva" : source) + '"' + (newEditions[source]?.language === "French" ? ' lang="fr"' : "") + '>' + heading + bodyHTML +
      '</div><div class="article-source"><a href="' + external + '">' + credits[source] + '</a> · ' +
      licenseLink + recordId + shared + '</div></div></article>';
  }

  async function renderEntries(entries, lang, catalogs) {
    if (!enabledSources(lang).length) {
      return '<p class="miss">No dictionaries selected for ' + languageNames[lang] +
        '. <a data-local href="' + esc(viewURL("settings")) + '">Choose dictionaries in Settings</a>.</p>';
    }
    if (!catalogs.length) return '<p class="miss">No offline dictionaries for this direction. <a data-local href="' +
      esc(viewURL("settings")) + '">Manage downloads in Settings</a>.</p>';
    if (!entries.length) return '<p class="miss">' + noMatch + '</p>';
    return (await Promise.all(entries.map(entryCard))).join("");
  }

  function relatedList(catalogs, term, lang) {
    const related = new Map();
    for (const catalog of catalogs) {
      for (const row of LexiconLookup.related(catalog,term)) related.set(catalog.keyOf(row.head),row);
    }
    const rows = [...related.values()];
    if (!rows.length) return '<p class="rail-message">No related headwords.</p>';
    const item = row => '<li>' + link(href(lang,row.head),esc(row.head)) + '</li>';
    const preview = rows.slice(0,8).map(item).join("");
    const more = rows.length > 8 ? '<details class="related" data-lang="' + lang + '"><summary>More headwords (' + number(rows.length-8) +
      ')</summary><template>' + esc(JSON.stringify(rows.slice(8).map(row=>row.head))) + '</template><ul></ul>' +
      '<button type="button" class="more-words">Show more</button></details>' : "";
    return '<section><h2>Related headwords</h2><ul class="side-links">' + preview + '</ul>' + more + '</section>';
  }

  function moreWords(details) {
    const words = JSON.parse(details.querySelector("template").content.textContent);
    const list = details.querySelector("ul");
    const start = list.childElementCount;
    const page = words.slice(start,start+40);
    list.insertAdjacentHTML("beforeend",page.map(word=>'<li>' + link(href(details.dataset.lang,word),esc(word)) + '</li>').join(""));
    details.querySelector("button").hidden = start + page.length >= words.length;
  }

  function groupAnalyses(analyses) {
    const groups = new Map();
    for (const analysis of analyses) {
      const id = JSON.stringify(analysis.parts.map(p=>[p.lemma,p.pos,p.entries]));
      if (!groups.has(id)) groups.set(id,{parts:analysis.parts, rows:[]});
      groups.get(id).rows.push(analysis);
    }
    return [...groups.values()];
  }

  function readable(parts) {
    return parts.map(part => part.tags.map(t => tags[t] || t).join(" · ")).filter(Boolean).join(" + ");
  }

  function latinForms(analyses, rows, asciiRows, baseURL) {
    const entriesById = new Map(rows.map(e => [e.id,e]));
    function dictionaryLemma(part) {
      const heads = part.entries.map(id => entriesById.get(id)?.head).filter(Boolean);
      if (!heads.length || !heads.every(h => LexiconLookup.latinKey(h) === LexiconLookup.latinKey(heads[0]))) return part.lemma;
      // Prefer the most fully quantity-marked published spelling of a shared citation form.
      const marks = head => (head.normalize("NFD").match(/[\u0304\u0306]/gu) || []).length;
      return heads.reduce((best,head) => marks(head) > marks(best) ? head : best);
    }
    const groups = groupAnalyses(analyses).map(group => ({
      key:group.rows[0].raw,
      lemma:group.parts.map(dictionaryLemma).join(" + "),
      pos:group.parts.map(p => titles[p.pos] || p.pos).join(" + "),
      entries:[...new Set(group.parts.flatMap(p => p.entries.map(id => entriesById.get(id)).filter(Boolean)))],
      features:[...new Set(group.rows.map(a => readable(a.parts)).filter(Boolean))]
    }));
    const asciiDetails = asciiRows.map(raw => {
      const ids = new Set(analyses.filter(a => a.raw.normalize("NFD").replace(/\p{M}/gu,"") === raw)
        .flatMap(a => a.parts[0].entries));
      const split = raw.match(/^([^<\s]+)(<.*)$/u);
      const text = ids.size === 1 && split ? link(entryURL(baseURL,[...ids][0]),esc(split[1])) + esc(split[2]) : esc(raw);
      return '<code>' + text + '</code>';
    });
    const raw = analyses.length ? '<details class="raw"><summary>Transducer output</summary>' +
      '<h3>Quantity-marked lemmas</h3>' + analyses.map(a => '<code>' + esc(a.raw) + '</code>').join("") +
      (asciiDetails.length ? '<h3>Unmacronized lemmas</h3>' + asciiDetails.join("") : "") + '</details>' : "";
    return {name:"LatMor",groups,raw};
  }

  async function refineLatinHomographs(analyses, editions) {
    const pending = new Map();
    const grammar = new Map();
    async function resolve(part) {
      const bySource = new Map();
      for (const id of part.entries) {
        const source = id.split("-")[0];
        if (!bySource.has(source)) bySource.set(source,[]);
        bySource.get(source).push(editions.get(source).byId.get(id));
      }
      const result = [];
      for (const [source,rows] of bySource) {
        if (source === "ls" || rows.length < 2) { result.push(...rows); continue; }
        await Promise.all(rows.map(async entry => {
          if (!grammar.has(entry.id)) {
            const article = await articleData(entry,editions.get(source));
            grammar.set(entry.id,LexiconLookup.latinGrammar(article.html));
          }
        }));
        result.push(...LexiconLookup.latinHomographs(part,rows,grammar));
      }
      return result.map(entry => entry.id);
    }
    await Promise.all(analyses.flatMap(analysis => analysis.parts.map(async part => {
      const candidates = part.entries;
      if (!pending.has(candidates)) pending.set(candidates,resolve(part));
      part.entries = await pending.get(candidates);
    })));
  }

  async function latin(term, selection, savedOnly) {
    const [catalogs, models] = await Promise.all([catalogsFor("la",savedOnly), modelsFor(term)]);
    const editions = new Map(catalogs.map(c => [c.source,c]));
    const direct = catalogs.flatMap(c => LexiconLookup.exact(c,term));
    const analyses = LatinMorphology.analyze(term,models,editions.get("ls")?.byKey,
      catalogs.filter(c => c.source !== "ls").map(c => c.byKey));
    await refineLatinHomographs(analyses,editions);
    const linkedIds = new Set(analyses.flatMap(a => a.parts.flatMap(p => p.entries)));
    const linked = [...linkedIds].map(id => editions.get(id.split("-")[0]).byId.get(id));
    const forms = latinForms(analyses,linked,models.ascii?.analyze(term) || [],href("la",term,selection.headword));
    return lookupResult("la",term,catalogs,direct,forms,selection);
  }

  let greekAnalyzer;
  function analyzeGreek(term) {
    if (!greekAnalyzer) {
      greekAnalyzer = Promise.all([load("morpheus/engine"), load("morpheus/stems")])
        .then(([engine, stems]) => VulcanusGreek.createAnalyzer(engine, stems))
        .catch(error => { greekAnalyzer = undefined; throw error; });
    }
    return greekAnalyzer.then(analyze => analyze(term));
  }

  async function greek(term, selection, savedOnly) {
    const [catalogs, analysis] = await Promise.all([
      catalogsFor("grc",savedOnly),
      analyzeGreek(term).catch(error => ({rows:[], raw:"", error:error.message}))
    ]);
    const direct = catalogs.flatMap(c => LexiconLookup.exact(c,term));
    const groups = new Map();
    for (const row of analysis.rows) {
      const key = row.betaLemma + "|" + row.pos;
      if (!groups.has(key)) {
        const matches = catalogs.flatMap(c => LexiconLookup.greekAnalysisEntries(c,row));
        groups.set(key,{row, matches, readings:new Set()});
      }
      if (row.features) groups.get(key).readings.add(row.features);
    }

    const forms = {
      name:"Morpheus",
      groups:[...groups.values()].map(({row,matches,readings}) => ({
        key:row.betaLemma + "|" + row.pos,
        lemma:[row.lemma,row.homonym].filter(Boolean).join(" "), pos:row.pos,
        entries:matches, features:[...readings]
      })),
      raw:analysis.raw ? '<details class="raw"><summary>Morpheus output</summary><pre>' + esc(analysis.raw.trim()) + '</pre></details>' : "",
      error:analysis.error
    };
    return lookupResult("grc",term,catalogs,direct,forms,selection);
  }

  async function english(term, lang, selection, savedOnly) {
    const catalogs = await catalogsFor(lang,savedOnly);
    const direct = catalogs.flatMap(catalog => LexiconLookup.exact(catalog,term));
    return lookupResult(lang,term,catalogs,direct,null,selection);
  }

  async function lookupResult(lang, term, catalogs, direct, forms, {entryId,analysis,headword}) {
    const groups = forms?.groups || [];
    const linked = [...new Set(groups.flatMap(group => group.entries))];
    const source = catalogs.find(catalog => catalog.source === entryId?.split("-")[0]);
    const candidate = source?.byId.get(entryId);
    const requested = candidate && (direct.includes(candidate) || linked.includes(candidate) ||
      source.keyOf(candidate.head) === source.keyOf(term)) ? candidate : undefined;
    const word = lang === "grc" ? VulcanusGreek.unicode(term) : term;
    const baseURL = href(lang,term,headword);
    const exactEntries = headword ? VulcanusHeadwords.entries(catalogs,lang,term) : LexiconLookup.entriesForLookup(direct,[]);
    const exact = exactEntries.length || headword ? {
      lemma:word,pos:"Exact matches",features:[],entries:exactEntries,url:baseURL
    } : undefined;
    const article = requested && {
      lemma:[requested.head,displayHomonym(requested,source)].filter(Boolean).join(" "),
      pos:names[requested.source],features:[],entries:[requested],url:entryURL(baseURL,requested.id)
    };
    const selection = LexiconLookup.readingSelection(groups,exact,article,analysis);
    const {active,entries} = selection;
    const reading = await renderEntries(entries,lang,catalogs);
    const title = active?.lemma || requested?.head || word;
    const titleHTML = '<header class="read-title"><h1 lang="' + (lang.startsWith("en") ? "en" : lang) + '">' + esc(title) + '</h1>' +
      (active?.pos ? '<span>' + esc(active.pos) + '</span>' : '') +
      (active?.features.length === 1 ? '<small>' + esc(active.features[0]) + '</small>' : '') + '</header>';
    const formsHTML = forms ? formList(forms,selection,baseURL,lang,catalogs,[...direct,...exactEntries],linked) : relatedList(catalogs,term,lang);
    return {catalogs, lang, term, requestedId:requested?.id, formsHTML,
      reading:'<div class="reading">' + titleHTML + reading + '</div>'};
  }

  function formList(forms, {choices,active,entries}, baseURL, lang, catalogs, candidates, linked) {
    const blocks = choices.map(group => {
      const chosen = group === active;
      return '<div class="morph-group' + (chosen ? ' selected' : '') + '"><a class="form-choice" data-local href="' +
        esc(group.url || baseURL + "&" + new URLSearchParams({analysis:group.key})) + '"' + (chosen ? ' aria-current="true"' : '') + '><span class="morph-name"><strong lang="' +
        lang + '">' + esc(group.lemma) + '</strong><span class="part-name">' + esc(group.pos) + '</span></span>' +
        (group.features.length ? '<ul>' + group.features.map(f => '<li>' + esc(f) + '</li>').join("") + '</ul>' : "") + '</a></div>';
    }).join("");
    const alternatives = choices.length > 1 ? '<button class="other-forms" type="button" aria-expanded="false" aria-controls="form-options">Other analyses <span aria-hidden="true">▾</span></button>' : "";
    const refs = [...new Set([...linked,...candidates.filter(e => entries.length > 1 || !entries.includes(e))])];
    const references = refs.length ? '<details class="form-refs"><summary>Dictionary entries</summary><div class="morph-entries">' +
      refs.map(e => {
        const c = catalogs.find(c => c.source === e.source);
        const under = e.sense === undefined ? '' : ' <small>in ' + esc(c.records[e.ordinal].head) + '</small>';
        return link(entryURL(baseURL,e.id),esc(names[e.source]) + ' · ' + cleanLabel(e,displayHomonym(e,c)) + under);
      }).join("") + '</div></details>' : "";
    const empty = forms.error ? esc(forms.name + " could not load. " + forms.error) : "No analysis for this form.";
    return '<section class="forms"><div class="form-heading"><h2>' + esc(forms.name) + '</h2>' + alternatives + '</div>' +
      '<div id="form-options">' + (blocks || '<p class="rail-message">' + empty + '</p>') + '</div><div class="form-details">' +
      references + forms.raw + '</div></section>';
  }

  const rail = q("#rail"), modeButton = q("#rail-mode"), formsPanel = q("#forms-panel"), browserPanel = q("#headword-panel");
  const railModes = new Map();
  const railScroll = q("#rail-scroll");
  let railPage, browseIndex, unmountBrowser;
  function showRail(result, focusBrowser = false) {
    unmountBrowser?.();
    unmountBrowser = undefined;
    railScroll.scrollTop = 0;
    railPage = result;
    const {lang,catalogs,term,requestedId} = result;
    const browsing = railModes.get(lang) ?? lang.startsWith("en");
    rail.dataset.mode = browsing ? "browse" : "forms";
    const label = browsing ? (lang.startsWith("en") ? "Show related headwords" : "Show analyses") : "Browse headwords";
    modeButton.querySelector("span").textContent = label;
    modeButton.classList.toggle("show-forms",browsing);
    formsPanel.hidden = browsing;
    browserPanel.hidden = !browsing;
    rail.hidden = false;
    railScroll.setAttribute("role",browsing ? "listbox" : "region");
    railScroll.setAttribute("aria-label",browsing ? "Dictionary headwords" : (lang.startsWith("en") ? "Related headwords" : "Word analyses"));
    if (!browsing) {
      browserPanel.replaceChildren();
      formsPanel.innerHTML = result.formsHTML;
      return;
    }
    formsPanel.replaceChildren();
    if (!browseIndex || browseIndex.lang !== lang || browseIndex.catalogs.length !== catalogs.length ||
        !catalogs.every((c,i) => browseIndex.catalogs[i] === c)) browseIndex = VulcanusHeadwords.alphabet(catalogs,lang);
    const at = VulcanusHeadwords.anchor(browseIndex,term,requestedId);
    if (at < 0) {
      browserPanel.innerHTML = '<p class="rail-message">No dictionaries selected.</p>';
      return;
    }
    unmountBrowser = VulcanusHeadwords.mount(railScroll,browserPanel,browseIndex,at,
      head => href(lang,head,true));
    if (focusBrowser) railScroll.focus({preventScroll:true});
  }

  modeButton.addEventListener("click",() => {
    if (!railPage) return;
    railModes.set(railPage.lang,browserPanel.hidden);
    showRail(railPage,true);
  });
  rail.addEventListener("click",event => {
    const control = event.target.closest(".other-forms");
    if (!control) return;
    const expanded = control.getAttribute("aria-expanded") === "false";
    control.setAttribute("aria-expanded",String(expanded));
    control.closest(".forms").classList.toggle("expanded",expanded);
  });

  function direction(lang) {
    form.elements.lang.value = lang;
    input.placeholder = placeholders[lang];
    closeSuggestions();
  }

  function joinPrintedHead(element) {
    if (!element) return;
    const printed = element.textContent;
    const walker = document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      node.data = VulcanusOrthography.joinHeadword(node.data);
    }
    if (element.textContent !== printed) element.title = printed;
  }

  function viewURL(view) {
    const params = new URLSearchParams(location.search);
    if (view) params.set("view",view);
    else params.delete("view");
    return "?" + params.toString();
  }

  function syncCheckboxes() {
    for (const box of content.querySelectorAll("input[data-dictionary]")) box.checked = !disabled.has(box.value);
  }

  function referencePage(page) {
    const body = q("#" + page + "-page");
    const template = q("#reference-page").content.cloneNode(true);
    template.querySelector("section").classList.add(page);
    template.querySelector("h1").textContent = body.dataset.title;
    template.querySelector(".page-sections").append(body.content.cloneNode(true));
    content.replaceChildren(template);
  }

  function settings() {
    q(".dictionary-groups").innerHTML = Object.entries(directions).map(([lang,ids]) =>
      '<fieldset><legend>' + languageNames[lang] + '</legend>' +
      ids.map(id => '<label><input type="checkbox" data-dictionary value="' + id + '"> ' +
        esc(id === "lsj" ? "Liddell–Scott–Jones (LSJ)" : names[id] + (newEditions[id]?.language ? " (" + newEditions[id].language + ")" : "")) + '</label>').join("") + '</fieldset>'
    ).join("");
    syncCheckboxes();
    showStorageStatus();
    VulcanusInstall.showControls();
    VulcanusOffline.mount(q("#offline-editions"),names,directions,languageNames);
  }

  async function render() {
    const current = ++generation;
    const params = new URLSearchParams(location.search);
    const view = params.get("view");
    const page = ["sources","settings","about"].includes(view) ? view : "lookup";
    if (page === "lookup" && !params.has("lang") && !params.has("q") && !params.has("entry")) {
      const url = new URL(location.href);
      params.set("lang","grc");
      params.set("q","μῆνιν");
      url.search = params;
      try { history.replaceState(history.state,"",url.href); }
      catch { location.replace(url.href); return; }
    }
    const language = params.get("lang");
    const lang = Object.hasOwn(directions,language) ? language : "la";
    const term = querySpelling(lang,(params.get("q") || "").trim().slice(0,180));
    const refocus = !browserPanel.hidden && railScroll.contains(document.activeElement);
    direction(lang);
    input.value = term;
    document.body.dataset.page = page;
    q("#search-panel").hidden = page !== "lookup";
    for (const name of ["lookup","sources","about","settings"]) {
      const nav = q("#nav-" + name);
      nav.setAttribute("href",viewURL(name === "lookup" ? "" : name));
      if (name === page) nav.setAttribute("aria-current","page");
      else nav.removeAttribute("aria-current");
    }
    document.title = ({sources:"Sources",settings:"Settings",about:"About"}[page] || term || "Lookup") + " · Vulcanus";
    content.removeAttribute("aria-busy");
    if (page !== "lookup") {
      rail.hidden = true;
      railPage = undefined;
      unmountBrowser?.();
      unmountBrowser = undefined;
      referencePage(page);
      if (page === "settings") settings();
      if (page === "sources") editionNotices();
      return;
    }
    content.setAttribute("aria-busy","true");
    try {
      const entryId = params.get("entry");
      const selection = {entryId,analysis:params.get("analysis"),headword:params.get("headword") === "1"};
      async function lookup(savedOnly) {
        if (!term) return {lang,term,catalogs:await catalogsFor(lang,savedOnly),formsHTML:"",reading:'<div class="reading"></div>'};
        if (lang === "la") return latin(term,selection,savedOnly);
        if (lang === "grc") return greek(term,selection,savedOnly);
        return english(term,lang,selection,savedOnly);
      }
      let result;
      try { result = await lookup(false); }
      catch (error) {
        // A warm online index may still be in memory after its unsaved article blocks become unreachable.
        if (!(error instanceof AssetLoadError)) throw error;
        const saved = await VulcanusOffline.savedEditions();
        if (!saved || enabledSources(lang).every(id => saved.includes(id))) throw error;
        result = await lookup(true);
      }
      if (current !== generation) return;
      content.innerHTML = result.reading;
      showRail(result,refocus);
      for (const head of content.querySelectorAll(".article-body.ls > .lemma, .article-body.lsj > .lemma, .article-body.aut > .orth")) {
        joinPrintedHead(head);
      }
      const articles = content.querySelectorAll(".reading > .article");
      for (const article of articles) {
        const sense = article.id.match(/-s(\d+)$/)?.[1];
        if (sense) {
          const target = article.querySelector('[data-sense="' + sense + '"]');
          target?.classList.add("selected-sense");
          joinPrintedHead(target?.querySelector(":scope > .orth"));
        }
      }
      if (articles.length === 1 && browserPanel.hidden) {
        const target = articles[0].querySelector(".selected-sense");
        if (target) target.scrollIntoView({block:"center"});
        else if (articles[0].id === "article-" + entryId && matchMedia("(max-width:700px)").matches) articles[0].scrollIntoView();
      }
      q("#announcement").textContent = term ? "Lookup complete for " + term : "";
    } catch (error) {
      if (current === generation) {
        rail.hidden = true;
        content.innerHTML = '<p class="miss" role="alert">' + esc(error.message) + '</p>';
      }
      console.error(error);
    } finally {
      if (current === generation) content.removeAttribute("aria-busy");
    }
  }

  function go(url) {
    if (VulcanusInstall.navigateIfUpdated(url)) return;
    try { history.pushState(null,"",url); }
    catch { location.assign(url); return; }
    window.scrollTo(0,0);
    render();
    VulcanusInstall.checkOnNavigation();
  }

  form.addEventListener("submit",e => {
    e.preventDefault();
    const term = input.value.trim();
    if (term) go(href(form.elements.lang.value,term));
    else input.focus();
  });
  form.addEventListener("change",e => {
    if (e.target.name !== "lang") return;
    const lang = form.elements.lang.value;
    go(href(lang,input.value.trim()));
    if (!input.value.trim()) input.focus();
  });
  document.addEventListener("click",e => {
    const more = e.target.closest(".more-words");
    if (more) { moreWords(more.closest("details")); return; }
    const a = e.target.closest("a[data-local]");
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(a.getAttribute("href"));
  });
  content.addEventListener("click", e => {
    const button = e.target.closest(".entry-toggle");
    if (!button) return;
    const wasOpen = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-expanded",String(!wasOpen));
    document.getElementById(button.getAttribute("aria-controls")).hidden = wasOpen;
    button.closest(".article").classList.toggle("is-collapsed",wasOpen);
  });

  function showStorageStatus() {
    q(".storage-status").textContent = sessionOnly ? "Browser storage is unavailable. These choices apply for this session." : "";
  }

  content.addEventListener("change", e => {
    const box = e.target;
    if (!box.matches("input[data-dictionary]")) return;
    if (box.checked) disabled.delete(box.value);
    else disabled.add(box.value);
    try {
      const key = preferencePrefix + box.value;
      if (box.checked === !defaultOff.has(box.value)) localStorage.removeItem(key);
      else localStorage.setItem(key,box.checked ? "on" : "off");
      sessionOnly = false;
    } catch { sessionOnly = true; }
    showStorageStatus();
  });

  window.addEventListener("storage", e => {
    if (e.key !== null && !e.key.startsWith(preferencePrefix)) return;
    disabled = readPreferences();
    if (content.querySelector(".dictionary-groups")) { syncCheckboxes(); return; }
    const draft = input.value;
    const editing = document.activeElement === input;
    render();
    if (editing) { input.value = draft; showSuggestions(); }
  });

  rail.addEventListener("toggle", e => {
    const details = e.target;
    if (details.matches("details.related") && details.open && !details.querySelector("ul").childElementCount) moreWords(details);
  }, true);
  function closeSuggestions() {
    ++suggestGeneration;
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute("aria-expanded","false");
    input.removeAttribute("aria-activedescendant");
  }

  async function showSuggestions() {
    closeSuggestions();
    const version = suggestGeneration;
    const term = input.value.trim();
    if (!term || document.activeElement !== input) return false;
    let catalogs;
    try { catalogs = await catalogsFor(form.elements.lang.value); }
    catch { return false; } // Submitting the query reports any index load error in the reading pane.
    if (version !== suggestGeneration) return false;
    const words = LexiconLookup.suggestions(catalogs,term);
    if (!words.length) return false;
    list.replaceChildren(...words.map((word,i) => {
      const option = document.createElement("li");
      option.id = "headword-" + i;
      option.setAttribute("role","option");
      option.setAttribute("aria-selected","false");
      option.textContent = word;
      return option;
    }));
    list.hidden = false;
    input.setAttribute("aria-expanded","true");
    return true;
  }

  input.addEventListener("input", e => { if (!e.isComposing) showSuggestions(); });
  input.addEventListener("focus",showSuggestions);
  input.addEventListener("blur",closeSuggestions);
  input.addEventListener("compositionstart",closeSuggestions);
  input.addEventListener("compositionend",showSuggestions);
  input.addEventListener("keydown", async e => {
    if (e.isComposing || e.keyCode === 229) return;
    const active = list.querySelector('[aria-selected="true"]');
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!input.value.trim()) return;
      e.preventDefault();
      if (list.hidden && !await showSuggestions()) return;
      const next = e.key === "ArrowDown" ? active?.nextElementSibling || list.firstElementChild :
        active?.previousElementSibling || list.lastElementChild;
      active?.setAttribute("aria-selected","false");
      next.setAttribute("aria-selected","true");
      input.setAttribute("aria-activedescendant",next.id);
      next.scrollIntoView({block:"nearest"});
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active) input.value = active.textContent;
      form.requestSubmit();
    } else if (e.key === "Escape") {
      if (!list.hidden) e.preventDefault();
      closeSuggestions();
    }
  });
  list.addEventListener("mousedown", e => { if (e.button === 0) e.preventDefault(); });
  list.addEventListener("click", e => {
    const option = e.target.closest('[role="option"]');
    if (!option) return;
    input.value = option.textContent;
    form.requestSubmit();
  });
  window.addEventListener("popstate",render);
  render();
})();
