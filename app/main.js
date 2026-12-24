(() => {
  "use strict";
  const q = selector => document.querySelector(selector);
  const content = q("#content");
  const form = q("#search");
  const input = q("#query");
  const list = q("#headwords");
  const noMatch = "No matches";
  const cache = new Map();
  const textCache = new Map();
  const indexes = new Map();
  let generation = 0;
  let suggestGeneration = 0;

  function cologne(code, name, year, description, title, lang) {
    return {name, year, code, description, lang, license:"by-nc-sa/3.0",
      credit:"Cologne Digital Sanskrit Dictionaries · University of Cologne",
      url:"https://www.sanskrit-lexicon.uni-koeln.de/scans/"+code+"Scan/2020/web/index.php",
      notice:title+" Digital edition © 2014 The Sanskrit Library and Thomas Malten. Vulcanus indexes the Cologne XML and transliterates the Sanskrit text.",
      notes:"sources/cologne/NOTICE.md"};
  }

  function wiktionary(language) {
    return {name:"Wiktionary", code:"Wikt.", wiktionary:true,
      description:language+" definitions, etymologies and inflection tables",
      credit:"Wiktionary contributors", url:"https://en.wiktionary.org/wiki/Category:"+language.replaceAll(" ","_")+"_lemmas",
      notice:language+" entries from English Wiktionary, October 1, 2026, extracted by Wiktextract via Kaikki.org. Vulcanus selects lexical senses, preserves available etymologies and formats the inflection tables for the reader. Each Source link leads to the original page and its contributor history.",
      notes:"sources/wiktionary/NOTICE.md"};
  }

  const newEditions = {
    mw: cologne("MW","Monier-Williams",1899,"Sanskrit–English dictionary","Monier Monier-Williams, A Sanskrit-English Dictionary (1899)."),
    ap90: cologne("AP90","Apte",1890,"Practical Sanskrit–English dictionary","Vaman Shivram Apte, The Practical Sanskrit-English Dictionary (1890)."),
    md: cologne("MD","Macdonell",1893,"Sanskrit–English dictionary","Arthur Anthony Macdonell, A Sanskrit-English Dictionary (1893)."),
    bop: cologne("BOP","Bopp",1847,"Sanskrit–Latin dictionary","Franz Bopp, Glossarium Sanscritum (1847). Definitions in Latin.","la"),
    gra: cologne("GRA","Grassmann",1873,"Sanskrit–German dictionary of the Rig-Veda","Hermann Grassmann, Wörterbuch zum Rig-Veda (1873). Definitions in German. The 2023 XML edition includes the corrections and additions.","de"),
    ae: cologne("AE","Apte, The Student’s English-Sanskrit Dictionary",null,"English–Sanskrit student dictionary","Vaman Shivram Apte, The Student’s English-Sanskrit Dictionary."),
    mwe: cologne("MWE","Monier-Williams",1851,"English–Sanskrit dictionary","Monier Monier-Williams, A Dictionary, English and Sanskrit (1851)."),
    elem: {name:"Lewis’s Elementary Latin Dictionary", code:"EL", description:"Latin–English school dictionary",
      credit:"Charlton T. Lewis · Perseus Digital Library", url:"https://github.com/PerseusDL/lexica",
      notice:"Charlton T. Lewis’s An Elementary Latin Dictionary (1890), digitized by the Perseus Project at Tufts University through a gift in the name of Carol F. Ross. Vulcanus indexes the TEI edition and renders its entries in HTML.",
      notes:"sources/lewis-elementary/README.upstream.md", perseus:true},
    gaff: {name:"Gaffiot", year:2016, code:"Gaf.", description:"Latin definitions in French",
      credit:"Félix Gaffiot · Gérard Gréco, Mark De Wilde, Bernard Maréchal and Katsuhiko Ôkubo",
      url:"http://gerardgreco.free.fr/spip.php?article47", license:"by-nc-nd/4.0", lang:"fr",
      notice:"The 2016 edition of Félix Gaffiot’s Dictionnaire latin–français, edited by Gérard Gréco, Mark De Wilde, Bernard Maréchal and Katsuhiko Ôkubo. The reader displays the French text from the digital-gaffiot JSON transcription of the May 2016 release. © Gérard Gréco 2015–2016. The edition notes give the May 2, 2016 source date and the editors’ full reuse terms.",
      notes:"sources/gaffiot/README.upstream.md"},
    wikt: wiktionary("Latin"),
    wiktgrc: wiktionary("Ancient Greek"),
    wiktsa: wiktionary("Sanskrit"),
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
    bailly: {name:"Bailly", year:2020, code:"Bail.", description:"Ancient Greek definitions in French",
      credit:"Anatole Bailly · Gérard Gréco, André Charbonnet, Mark De Wilde and Bernard Maréchal",
      url:"https://chaerephon.e-monsite.com/pages/litterature/grec-ancien/bailly2020.html", license:"by-nc-nd/4.0", lang:"fr",
      notice:"Anatole Bailly’s Dictionnaire grec–français, Bailly 2020 Hugo Chávez edition. The reader displays André Charbonnet’s StarDict 4.8 articles from the February 28, 2023 source text of the reference edition edited by Gérard Gréco, André Charbonnet, Mark De Wilde and Bernard Maréchal. © Gérard Gréco 2018–2026. The edition and its full reuse notice are linked below.",
      notes:"sources/bailly/LICENSE.txt", referenceURL:"http://gerardgreco.free.fr/spip.php?article52"},
    wiki: {name:"Ancient Greek Wikimedia glossary", code:"WM", description:"English to Greek for modern concepts",
      credit:"Ancient Greek project contributors · Wikimedia Incubator", url:"https://incubator.wikimedia.org/w/index.php?oldid=6719350",
      notice:"Erudite Greek terms for modern concepts is a community glossary for writing about contemporary subjects in Ancient Greek. Its entries include modern coinages and Katharevousa vocabulary. This searchable snapshot of revision 6719350 preserves the published translations, language columns and usage notes.",
      notes:"https://incubator.wikimedia.org/w/index.php?curid=58560&action=history", notesLabel:"Contributors and revision history"}
  };
  const defaultOff = new Set(["gaff","wikt","bailly","wiktgrc","md","bop","gra","wiktsa"]);
  const names = {ls:"Lewis & Short", ra:"Riddle & Arnold", sh:"Smith & Hall", si:"Morgan–Owens Silva", lsj:"LSJ", aut:"Autenrieth", wood:"Woodhouse"};
  const credits = {ls:"Perseus Digital Library · Chicago edition", ra:"Digitized by Fergus Walsh",
    sh:"Smith–Hall Transcription project · Distributed Proofreaders · Nikita Murzintcev",
    si:"David W. Morgan · Patrick M. Owens, editor", lsj:"Perseus Digital Library · Helma Dik and the Logeion editors",
    aut:"Georg Autenrieth · Robert P. Keep · Isaac Flagg · Perseus Digital Library", wood:"S. C. Woodhouse · Greek Learner Texts edition, James Tauber"};
  const sources = {ls:"https://github.com/helmadik/LewisShortLogeion",ra:"https://github.com/FergusJPWalsh/riddle-arnold",
    sh:"https://github.com/zfletch/smith-hall-transcription",
    lsj:"https://github.com/helmadik/LSJLogeion", aut:"https://github.com/gregorycrane/Homerica/blob/d71ed43cc912d3e053cbb0dd6341f798ea058378/autenrieth.xml",
    wood:"https://github.com/jtauber/woodhouse"};
  const definitionLanguages = new Intl.DisplayNames("en",{type:"language"});

  function dictionaryName(id, {includeLanguage = false} = {}) {
    const {year,lang} = newEditions[id] || {};
    const name = id === "lsj" ? "Liddell–Scott–Jones ("+names[id]+")" : names[id];
    const title = year ? name+" "+year : name;
    return includeLanguage && lang ? title+" ("+definitionLanguages.of(lang)+")" : title;
  }

  for (const [id, edition] of Object.entries(newEditions)) {
    names[id] = edition.name;
    credits[id] = edition.credit;
    sources[id] = edition.url;
  }
  const directions = {la:["ls","elem","gaff","wikt"], en:["ra","sh","si"], grc:["lsj","middle","aut","cun","ubs","bailly","wiktgrc"], "en-grc":["wood","wiki"],
    sa:VulcanusSanskrit.fromDictionaries, "en-sa":VulcanusSanskrit.toDictionaries};
  const languageNames = {la:"From Latin", en:"To Latin", grc:"From Greek", "en-grc":"To Greek", sa:"From Sanskrit", "en-sa":"To Sanskrit"};
  const preferencePrefix = "vulcanus.dictionary.v1.";
  const scriptKey = "vulcanus.sanskrit.script.v1";
  let sessionOnly = false;
  let disabled = readPreferences();
  let sanskritScript = readScript();

  function readScript() {
    try {
      const script = localStorage.getItem(scriptKey);
      if (script === "iast" || script === "both") return script;
    } catch { /* The choice can still be changed for this session. */ }
    return "deva";
  }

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
  const placeholders = {la:"Latin headword or inflected form", en:"Word or phrase to translate", grc:"Greek word or Beta Code", "en-grc":"Word or phrase to translate",
    sa:"Sanskrit in Devanagari or IAST", "en-sa":"Word or phrase to translate"};
  const titles = {V:"verb",N:"noun",ADJ:"adjective",ADV:"adverb",INTJ:"interjection",CONJ:"conjunction",NUM:"numeral",PRO:"pronoun",PREP:"preposition",PN:"proper name",PART:"particle"};
  const tags = {pres:"present",imperf:"imperfect",perf:"perfect",pqperf:"pluperfect",future:"future",futureI:"future",futureII:"future perfect",ind:"indicative",subj:"subjunctive",imp:"imperative",inf:"infinitive",part:"participle",gerund:"gerund",gerundivum:"gerundive",supinI:"first supine",supinII:"second supine",active:"active",passive:"passive",deponens:"deponent",sg:"singular",pl:"plural",masc:"masculine",fem:"feminine",neut:"neuter",nom:"nominative",gen:"genitive",dat:"dative",acc:"accusative",abl:"ablative",voc:"vocative",loc:"locative",1:"1st person",2:"2nd person",3:"3rd person",positive:"positive",comparative:"comparative",superlative:"superlative",card:"cardinal",ord:"ordinal",dist:"distributive",mult:"multiplicative",dig:"digits",dem:"demonstrative",indef:"indefinite",pers:"personal",poss:"possessive",quest:"interrogative",refl:"reflexive",rel:"relative",adj:"adjectival",alt:"alternate form",CAP:"capitalized",Cap:"capitalized",UC:"uppercase",i2j:"j spelling"};
  const number = n => new Intl.NumberFormat("en").format(n);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
  const href = (lang, query, entry) => "?" + new URLSearchParams(Object.assign({lang, q:query}, entry ? {entry} : {})).toString();
  const link = (lang, term, label = esc(term), id) => '<a data-local href="' + esc(href(lang,term,id)) + '">' + label + '</a>';

  class AssetLoadError extends Error {}

  function scriptData(path,signal) {
    // Classic local scripts also work when the dictionary is opened directly from Finder.
    return new Promise((resolve,reject) => {
      const script = document.createElement("script");
      const clean = () => { script.remove(); signal?.removeEventListener("abort",abort); };
      const abort = () => { clean(); reject(signal.reason); };
      if (signal?.aborted) { abort(); return; }
      signal?.addEventListener("abort",abort,{once:true});
      script.src = VulcanusInstall.dataURL(path);
      script.onload = () => {
        clean();
        if (script.lexiconData === undefined) reject(new Error("Empty local data file " + path));
        else resolve(script.lexiconData);
      };
      script.onerror = () => { clean(); reject(new AssetLoadError("Could not open app/data/" + path + ".js")); };
      document.head.append(script);
    });
  }

  function load(path, decode) {
    if (!cache.has(path)) cache.set(path,scriptData(path).then(decode).catch(error=>{ cache.delete(path); throw error; }));
    return cache.get(path);
  }

  async function loadMatchAsset(path,signal) {
    let value = textCache.get(path);
    if (value !== undefined) textCache.delete(path);
    else if (location.protocol === "file:") value = await scriptData(path,signal);
    else {
      const response = await fetch(VulcanusInstall.dataURL(path),{signal});
      if (!response.ok) throw new AssetLoadError("Could not open app/data/" + path + ".js");
      const data = (await response.text()).trimEnd(), prefix = "document.currentScript.lexiconData=";
      if (!data.startsWith(prefix) || !data.endsWith(";")) throw new Error("Invalid article text asset");
      value = JSON.parse(data.slice(prefix.length,-1));
    }
    if (signal.aborted) throw signal.reason;
    textCache.set(path,value);
    if (textCache.size > 32) textCache.delete(textCache.keys().next().value);
    return value;
  }

  function edition(source) {
    if (!indexes.has(source)) {
      indexes.set(source,scriptData(source + "/index").then(data => LexiconLookup.indexEdition(source,data))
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

  async function articleData(entry, catalog) {
    const bucket = Math.floor(entry.ordinal / catalog.blockSize);
    const data = await load(entry.source + "/" + (catalog.blocks?.[bucket] ?? bucket),
      block => typeof block === "string" ? VulcanusTextSearch.unpack(block) : block);
    return data[entry.ordinal % catalog.blockSize];
  }

  async function entryCard(entry,term) {
    const catalog = await edition(entry.source);
    return card(entry,await articleData(entry,catalog),catalog,term);
  }

  function pageLabel(locator) {
    if (locator == null || locator === "") return "";
    // Drop XML number padding only. Keep the edition's printed column or supplement suffix.
    return "p. " + esc(String(locator).replace(/^0+(?=\d)/,""));
  }

  function smithHallDivision(body, catalog, term) {
    const parent = body.parentId && catalog.byRef.get("sh:id-" + body.parentId);
    return parent ? "Under " + headLink("en",term,parent.head,parent.ref) :
      body.role === "subentry" ? "Subentry" : body.role === "proper_name" ? "Index of Proper Names" : "";
  }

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
    for (const id of Object.values(directions).flat()) {
      const e = newEditions[id];
      if (!e) continue;
      const references = ['<a href="' + esc(e.url) + '">Source edition</a>',editionLicense(id)];
      if (e.referenceURL) references.push('<a href="' + esc(e.referenceURL) + '">Editors’ reference edition</a>');
      if (e.perseus) references.push('<a href="https://www.perseus.tufts.edu/">Perseus Digital Library</a>');
      references.push('<a href="' + esc(e.notes) + '">' + esc(e.notesLabel || "Edition notes") + '</a>');
      fontLicenses.insertAdjacentHTML("beforebegin",'<article class="notice"><div><span class="source-code">' +
        esc(e.code) + '</span></div><div><h2 data-dictionary-name="' + id + '"></h2><p>' + esc(e.notice) +
        '</p><p class="references">' + references.join(" ") + '</p></div></article>');
    }
    for (const heading of content.querySelectorAll("[data-dictionary-name]")) {
      heading.textContent = dictionaryName(heading.dataset.dictionaryName);
    }
  }

  // Only structured source spans change scripts. Where Wiktionary supplies
  // both scripts, keep its exact pair, including the printed pitch accents.
  function sanskritPassages(html, head) {
    if (!html.includes('lang="sa"') || (sanskritScript === "iast" && !html.includes("data-deva="))) return {html,head};
    const template = document.createElement("template");
    template.innerHTML = html;
    // Use the same marked lemma for the expanded article and its disclosure.
    // An unpaired title stays in the original script.
    const lemma = template.content.querySelector(".lemma > span[data-deva]")?.parentElement;
    if (sanskritScript === "iast") return {html,head:lemma?.textContent ?? head};
    for (const span of template.content.querySelectorAll('span[lang="sa"]')) {
      if (span.childElementCount) continue;
      const deva = span.dataset.deva || VulcanusSanskrit.articleDevanagari(span.textContent);
      if (!deva) continue;
      const rendered = document.createElement("span");
      rendered.lang = "sa-Deva";
      rendered.textContent = deva;
      if (sanskritScript === "both") {
        span.before(rendered," (");
        span.after(")");
      } else span.replaceWith(rendered);
    }
    return {html:template.innerHTML,head:lemma?.textContent ?? head};
  }

  // Group the rendered tables after script selection. This keeps the
  // original article data, search index and direct links unchanged.
  function groupInflectionTables() {
    let sequence = 0;
    for (const section of content.querySelectorAll(".wikt > details")) {
      const grids = [...section.querySelectorAll(":scope > .paradigm")];
      if (grids.length < 2) continue;
      const titles = grids.map(grid => {
        const table = grid.querySelector("table");
        // Sanskrit verb tables put the title in a spanning header. Their
        // caption, when present, is a usage note and stays inside the table.
        const first = table.rows[0]?.cells;
        const title = first?.length === 1 && first[0].matches("th[colspan]") ? first[0] : table.caption;
        const label = title?.textContent.trim();
        return label && !label.includes("Template:") ? title : null;
      });
      const labels = titles.map(title => title?.textContent.trim());
      grids.forEach((grid, i) => {
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        summary.id = "inflection-table-" + ++sequence;
        const title = titles[i];
        if (title) {
          summary.append(...title.childNodes);
          if (title.tagName === "TH") {
            title.parentElement.remove();
            for (const node of summary.childNodes) {
              if (node.nodeType === Node.TEXT_NODE && /[:,]$/.test(node.data)) node.data += " ";
            }
          } else title.remove();
          if (labels.indexOf(labels[i]) !== labels.lastIndexOf(labels[i])) summary.append(" (" + (i+1) + ")");
        } else summary.textContent = "Table " + (i+1);
        grid.querySelector("table").setAttribute("aria-labelledby",summary.id);
        grid.before(details);
        details.append(summary,grid);
        while (details.nextElementSibling?.matches(".table-notes")) details.append(details.nextElementSibling);
      });
    }
  }

  function card(entry, body, catalog, term) {
    const source = entry.source;
    const title = dictionaryName(source);
    const external = esc(body.url || sources[source]);
    const parent = entry.sense === undefined ? null : catalog.records[entry.ordinal];
    const descriptor = parent ? "Under " + headLink("la",term,body.head,parent.ref)
      : source === "sh" ? smithHallDivision(body,catalog,term)
      : source === "si" ? (body.sharedUrl ? "Silva 3.1 · Published index" : "Silva 3.1")
      : esc(body.division);
    const showHomonym = !descriptor && entry.homonym;
    const category = showHomonym ? '<span class="sr-only">Homonym </span>' + esc(entry.homonym) : descriptor;
    const label = [category, esc(body.section), pageLabel(body.page ?? body.sourcePage ?? entry.page)]
      .filter(Boolean).join(" · ");
    let bodyHTML = body.html;
    if (source === "ra") {
      // Walsh's printed delimiter remains visible in its original position.
      bodyHTML = body.text.split("||").map((sense,i) =>
        '<p class="ra-sense">' + (i ? '||' : '') + esc(sense) + '</p>').join("");
    }
    if (parent) {
      const template = document.createElement("template");
      template.innerHTML = body.html;
      const sense = template.content.querySelector('[data-sense="'+entry.sense+'"]');
      if (!sense) throw new Error("Subentry unavailable.");
      bodyHTML = sense.outerHTML;
    }
    if (source === "sh" && body.apparatusHtml) bodyHTML += body.apparatusHtml;
    if (["ubs","cun"].includes(source) && bodyHTML.includes("entry="+source+"-")) {
      const template = document.createElement("template");
      template.innerHTML = bodyHTML;
      // The edition importer emitted these ordinals against this same catalog.
      for (const link of template.content.querySelectorAll("a[data-local]")) {
        const params = new URLSearchParams(link.getAttribute("href").slice(1));
        const target = catalog.byId.get(params.get("entry"));
        if (target) link.setAttribute("href",href("grc",params.get("q"),target.ref));
      }
      bodyHTML = template.innerHTML;
    }
    let head = entry.head;
    if (catalog.lang === "sa" || catalog.lang === "en-sa") {
      ({html:bodyHTML,head} = sanskritPassages(bodyHTML,head));
    }
    const isWiktionary = newEditions[source]?.wiktionary;
    const familyClass = isWiktionary && source !== "wikt" ? "wikt " : "";
    const embeddedHead = isWiktionary || catalog.lang === "sa" || catalog.lang === "en-sa" ||
      ["ls","lsj","aut","sh","elem","middle","bailly","gaff","cun"].includes(source);
    const heading = embeddedHead ? "" : '<h3>' + esc(body.head) + '</h3>';
    const articleLang = newEditions[source]?.lang;
    const shared = body.sharedUrl ? ' · Shared article for <a href="' + esc(body.sharedUrl) + '">' + esc(body.sharedHead) + '</a>' : "";
    const license = source === "si" ? "by-nc-nd" : "by-sa";
    const licenseLink = newEditions[source] ? editionLicense(source) : source === "sh" ? '<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0 (editorial work)</a>' :
      source === "aut" ? '<a href="sources/autenrieth/NOTICE.md">Edition notes</a>' :
      '<a href="https://creativecommons.org/licenses/' + license + '/4.0/">CC ' + license.toUpperCase() + ' 4.0</a>';
    const sourceLabel = ["sh","cun"].includes(source) ? "Facsimile" : "Source";
    const creditURL = source === "sh" ? esc(sources.sh) : external;
    const recordId = source === "sh" ? ' · ' + esc(body.originalId) : "";
    const panel = "entry-content-" + esc(entry.id);
    const homonym = displayHomonym(entry,catalog);
    // The category remains visible when collapsed. Only add a number here
    // when that category doesn't already show it.
    const identifier = esc(head) + (homonym && !showHomonym ? ' <small>' + esc(homonym) + '</small>' : "");
    const name = [head,homonym].filter(Boolean).join(" ");
    const buttonName = esc([name,body.section,title].filter(Boolean).join(", "));
    return '<article class="article" id="article-' + esc(entry.id) + '"><header><h2><button type="button" class="entry-toggle" aria-label="' +
      buttonName + '" aria-expanded="true" aria-controls="' + panel + '">' + esc(title) + '</button></h2>' +
      '<span class="entry-identifier">' + identifier + '</span><span class="category">' + label +
      '</span><a class="source-link" href="' + external + '">' + sourceLabel + '</a></header><div id="' + panel + '"><div class="article-body ' + familyClass +
      (source === "si" ? "silva" : source) + '"' + (articleLang ? ' lang="' + articleLang + '"' : "") + '>' + heading + bodyHTML +
      '</div><div class="article-source"><a href="' + creditURL + '">' + esc(credits[source]) + '</a> · ' +
      licenseLink + recordId + shared + '</div></div></article>';
  }

  async function renderEntries(entries, lang, catalogs, term) {
    if (!enabledSources(lang).length) {
      return '<p class="miss">No dictionaries selected for ' + languageNames[lang] +
        '. <a data-local href="' + esc(viewURL("settings")) + '">Choose dictionaries in Settings</a>.</p>';
    }
    if (!catalogs.length) return '<p class="miss">No offline dictionaries for this direction. <a data-local href="' +
      esc(viewURL("settings")) + '">Manage downloads in Settings</a>.</p>';
    if (!entries.length) return '<p class="miss">' + noMatch + '</p>';
    return (await Promise.all(entries.map(entry=>entryCard(entry,term)))).join("");
  }

  function relatedList(catalogs, term, lang) {
    const related = new Map();
    for (const catalog of catalogs) {
      for (const row of LexiconLookup.related(catalog,term)) related.set(catalog.keyOf(row.head),row);
    }
    const rows = [...related.values()];
    if (!rows.length) return '<p class="rail-message">No related headwords.</p>';
    const item = row => '<li>' + headLink(lang,term,row.head) + '</li>';
    const preview = rows.slice(0,8).map(item).join("");
    const more = rows.length > 8 ? '<details class="related" data-lang="' + lang + '" data-query="' + esc(term) + '"><summary>More headwords (' + number(rows.length-8) +
      ')</summary><template>' + esc(JSON.stringify(rows.slice(8).map(row=>row.head))) + '</template><ul></ul>' +
      '<button type="button" class="more-words">Show more</button></details>' : "";
    return '<section><ul class="side-links">' + preview + '</ul>' + more + '</section>';
  }

  function moreWords(details) {
    const words = JSON.parse(details.querySelector("template").content.textContent);
    const list = details.querySelector("ul");
    const start = list.childElementCount;
    const page = words.slice(start,start+40);
    list.insertAdjacentHTML("beforeend",page.map(word=>'<li>' + headLink(details.dataset.lang,details.dataset.query,word) + '</li>').join(""));
    details.querySelector("button").hidden = start + page.length >= words.length;
  }

  async function latinForms(term) {
    const [quantity,ascii,citations] = await Promise.all([model("quantity"),model("ascii"),load("models/citations")]);
    const rows = LatinMorphology.analyze(term,{quantity});
    const groups = LatinMorphology.analyses(rows,citations).map(part=>({
      lemma:part.lemma,citation:part.citation,pos:titles[part.pos] || part.pos,
      features:part.readings.map(reading=>reading.map(tag=>tags[tag] || tag).join(" · ")),
      native:rows.filter(row=>row.parts.some(p=>p.lemma===part.lemma && p.pos===part.pos)).map(row=>row.raw)
    }));
    const codes = values => values.map(raw=>'<code>'+esc(raw)+'</code>').join("");
    const plain = LatinMorphology.analyze(term,{quantity:ascii}).map(row=>row.raw);
    const raw = rows.length ? '<details class="raw"><summary>Transducer output</summary><h3>Quantity-marked lemmas</h3>'+
      codes(rows.map(row=>row.raw))+'<h3>Unmacronized lemmas</h3>'+codes(plain)+'</details>' : "";
    return {name:"LatMor",groups,raw};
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

  async function greekForms(term) {
    const analysis = await analyzeGreek(term);
    const groups = new Map();
    for (const row of analysis.rows) {
      const id = row.betaLemma+"|"+row.pos;
      if (!groups.has(id)) groups.set(id,{lemma:row.lemma,citation:row.lemma,homonym:row.homonym,pos:row.pos,features:[],native:[id]});
      const features = groups.get(id).features;
      if (row.features && !features.includes(row.features)) features.push(row.features);
    }
    const raw = analysis.raw ? '<details class="raw"><summary>Morpheus output</summary><pre>'+esc(analysis.raw.trim())+'</pre></details>' : "";
    return {name:"Morpheus",groups:[...groups.values()],raw};
  }

  async function sanskritForms(term) {
    const word = LexiconLookup.lookupKey("sa",term);
    const analysis = await VulcanusSanskrit.analyze(word,load,VulcanusTextSearch.unpack);
    const groups = analysis.groups.map(group=>{
      const lemma = VulcanusSanskrit.display(group.lemma,term);
      return {...group,lemma,citation:lemma};
    });
    const raw = analysis.raw ? '<details class="raw"><summary>Sanskrit Heritage output</summary><pre>'+esc(analysis.raw)+'</pre></details>' : "";
    return {name:"Sanskrit Heritage",groups,raw};
  }

  const analyzers = {la:["LatMor",latinForms],grc:["Morpheus",greekForms],sa:["Sanskrit Heritage",sanskritForms]};

  function headURL(lang,term,head,entry) {
    const params = new URLSearchParams({lang,q:term});
    if (head && head !== term) params.set("head",head);
    if (entry) params.set("entry",entry);
    return "?"+params;
  }

  function headLink(lang, term, head, ref) {
    return '<a data-local href="'+esc(headURL(lang,term,head,ref))+'">'+esc(head)+'</a>';
  }

  async function lookupResult(lang,term,params,savedOnly) {
    const [name,analyze] = analyzers[lang] || [];
    const [catalogs,forms] = await Promise.all([catalogsFor(lang,savedOnly),analyze?.(term).catch(error=>({
      name,groups:[],raw:"",error:error.message
    }))]);
    const legacy = params.get("analysis");
    const old = forms?.groups.find(g=>g.native.includes(legacy));
    const result = LexiconLookup.selection(catalogs,lang,term,params.get("head") || old?.citation,params.get("entry"));
    const lost = legacy && !params.has("head") && !params.has("entry") && !old;
    if (lost) { result.unavailable=true;result.entries=[]; }
    const {active,key,article,entries,unavailable} = result;
    const body = unavailable ? '<p class="miss">'+(lost ? "Analysis unavailable." : "Article unavailable.")+'</p>' :
      await renderEntries(entries,lang,catalogs,term);
    const queryHead = LexiconLookup.queryWord(lang,term);
    const back = article || unavailable || (params.has("head") && active !== queryHead) || key !== LexiconLookup.lookupKey(lang,term) ?
      '<a class="query-return" data-local href="'+esc(href(lang,term))+'">'+esc("Back to "+term)+'</a>' : "";
    let parallel = "";
    if (lang === "sa" && (entries.length || forms.groups.length)) {
      const other = VulcanusSanskrit.isDevanagari(active) ? key : VulcanusSanskrit.devanagari(key);
      if (other !== active) parallel = '<span lang="sa">'+esc(other)+'</span>';
    }
    const titleHTML = '<header class="read-title"><h1 lang="'+(lang.startsWith("en") ? "en" : lang)+'">'+esc(active)+'</h1>'+parallel+back+'</header>';
    const formsHTML = forms ? formList(forms,result,term,lang) : relatedList(catalogs,term,lang);
    return {catalogs,lang,term,active,entries,unavailable,requestedId:article?.id,selectedHead:params.get("head"),formsHTML,
      reading:'<div class="reading">'+titleHTML+'<section class="dictionary-entries"><h2>Dictionary entries</h2>'+body+'</section></div>'};
  }

  function formList(forms, selection, term, lang) {
    const blocks = forms.groups.map(group=>{
      const selected = !selection.unavailable && LexiconLookup.lookupKey(lang,group.citation) === selection.key;
      const label = group.lemma + (group.homonym ? " "+group.homonym : "");
      const citation = group.citation !== group.lemma ? '<span class="citation"> → '+esc(group.citation)+'</span>' : "";
      return '<div class="morph-group'+(selected ? ' selected' : '')+'"><a class="form-choice" data-local href="'+
        esc(headURL(lang,term,group.citation))+'"'+(selected ? ' aria-current="true"' : '')+'><span class="morph-name"><strong lang="'+lang+'">'+
        esc(label)+'</strong>'+citation+'<span class="part-name">'+esc(group.pos)+'</span></span>'+
        (group.features.length ? '<ul>'+group.features.map(f=>'<li>'+esc(f)+'</li>').join("")+'</ul>' : "")+'</a></div>';
    }).join("");
    const raw = forms.raw ? '<div class="form-details">'+forms.raw+'</div>' : "";
    const empty = forms.error ? esc(forms.name+" could not load. "+forms.error) : "No analysis for this form.";
    return '<section class="forms"><div class="form-heading"><h2>'+esc(forms.name)+'</h2></div><div id="form-options">'+
      (blocks || '<p class="rail-message">'+empty+'</p>')+'</div>'+raw+'</section>';
  }

  const rail = q("#rail"), railScroll = q("#rail-scroll"), railControls = q("#rail-controls");
  const matchStatus = q("#match-status");
  const modeButtons = rail.querySelectorAll("[data-rail-mode]");
  const formsLabel = rail.querySelector('[data-rail-mode="forms"] span');
  const formsPanel = q("#forms-panel"), browserPanel = q("#headword-panel");
  let railPage, browseIndex, wordList, textPage, searchFrame = 0;

  function fitRailControls() {
    if (!railControls.clientWidth) return;
    const visible = [...modeButtons].filter(button=>!button.hidden);
    const gap = parseFloat(getComputedStyle(railControls).columnGap);
    const width = visible.reduce((sum,button)=>sum+button.getBoundingClientRect().width,0);
    railControls.toggleAttribute("data-inline",width + (visible.length-1)*gap <= railControls.clientWidth);
  }
  const controlSize = new ResizeObserver(fitRailControls);
  controlSize.observe(railControls);
  for (const button of modeButtons) controlSize.observe(button);

  function sameCatalogs(a,b) {
    return a.length === b.length && a.every((catalog,i)=>catalog === b[i]);
  }

  function discardTextPage() {
    textPage?.controller.abort();
    textPage = undefined;
    cancelAnimationFrame(searchFrame);
    searchFrame = 0;
  }

  function textPageFor({lang,term,catalogs}) {
    const text = VulcanusTextSearch.query(lang,term);
    if (!text) return;
    if (textPage?.lang === lang && textPage.term === term && sameCatalogs(textPage.catalogs,catalogs)) return textPage;
    const excluded = catalogs.flatMap(c=>LexiconLookup.exact(c,term).map(e=>c.keyOf(e.head)));
    const controller = new AbortController();
    const page = {lang,term,catalogs,controller,rows:[],scrollTop:0,state:"idle"};
    page.matches = VulcanusTextSearch.matches(catalogs,text,path=>loadMatchAsset(path,controller.signal),excluded,()=>!controller.signal.aborted);
    return page;
  }

  function viewingMatches(page) {
    return textPage === page && rail.dataset.mode === "text" && !rail.hidden && railScroll.getClientRects().length > 0;
  }

  function updateTextList(page) {
    if (textPage !== page || rail.dataset.mode !== "text") return;
    const enabled = enabledSources(page.lang);
    let message = "";
    if (page.state === "error") message = "Could not finish loading matches.";
    else if (page.state === "loading" || (page.state === "idle" && !page.rows.length)) message = "Loading matches…";
    else if (page.state === "done") {
      if (!enabled.length) message = "No dictionaries selected.";
      else if (!page.catalogs.length) message = "No offline dictionaries for this direction.";
      else if (page.catalogs.filter(c=>c.search).length < enabled.length) message = "Some dictionaries are unavailable for text search.";
      else if (!page.rows.length) message = noMatch;
    }
    if (matchStatus.textContent !== message) matchStatus.textContent = message;
    matchStatus.hidden = !message;
    railScroll.setAttribute("aria-busy",String(page.state === "loading"));
    wordList.refresh();
  }

  // Fetch near the end of the shared viewport. A short or empty batch schedules
  // another frame until the viewport is filled or the generator actually ends.
  function queueMatches() {
    if (searchFrame || textPage?.state !== "idle" || rail.dataset.mode !== "text") return;
    searchFrame = requestAnimationFrame(() => {
      searchFrame = 0;
      const page = textPage;
      if (!page || page.state !== "idle" || !viewingMatches(page)) return;
      const height = railScroll.clientHeight;
      if (railScroll.scrollHeight-railScroll.scrollTop-height <= Math.max(100,height/2)) nextMatchBatch(page);
    });
  }
  railScroll.addEventListener("scroll",queueMatches,{passive:true});
  new ResizeObserver(queueMatches).observe(railScroll);

  async function nextMatchBatch(page) {
    page.state = "loading";
    updateTextList(page);
    const start = page.rows.length;
    let reads = 0;
    try {
      while (viewingMatches(page) && page.rows.length-start < 32 && reads < 4) {
        const {done,value} = await page.matches.next();
        if (textPage !== page) return;
        if (done) { page.state = "done"; break; }
        if (!value) { reads++; continue; }
        page.rows.push(VulcanusHeadwords.articleTextRow(page.catalogs,page.lang,value));
        if (page.rows.length === 1) updateTextList(page);
      }
    } catch {
      if (page.controller.signal.aborted) return;
      page.state = "error";
    } finally {
      if (page.state === "loading") page.state = "idle";
      updateTextList(page);
      queueMatches();
    }
  }

  function showRail(result, {mode = rail.dataset.mode, focusList = false, newLookup = false} = {}) {
    if (rail.dataset.mode === "text" && textPage && railScroll.clientHeight) textPage.scrollTop = railScroll.scrollTop;
    if (newLookup) expandRail(!result.entries?.length);
    wordList?.destroy();
    wordList = undefined;
    railScroll.scrollTop = 0;
    railScroll.removeAttribute("aria-busy");
    const {lang,catalogs,term,requestedId} = result;
    const nextText = textPageFor(result);
    if (newLookup && (railPage?.lang !== lang || (mode === "text" && (!nextText || nextText !== textPage)))) mode = "forms";
    if (nextText !== textPage) discardTextPage();
    railPage = result;
    textPage = nextText;
    rail.dataset.mode = mode;
    formsLabel.textContent = lang.startsWith("en") ? "Related" : "Morphology";
    for (const button of modeButtons) {
      const destination = button.dataset.railMode;
      button.hidden = destination === "text" && !textPage;
      button.setAttribute("aria-pressed",String(destination === mode));
    }
    matchStatus.hidden = true;
    formsPanel.hidden = mode !== "forms";
    browserPanel.hidden = mode === "forms";
    rail.hidden = false;
    fitRailControls();
    const linkTo = head => headURL(lang,term || head,head);
    formsPanel.innerHTML = mode === "forms" ? result.formsHTML : "";
    if (mode === "forms") {
      railScroll.setAttribute("role","region");
      railScroll.setAttribute("aria-label",formsLabel.textContent);
      browserPanel.replaceChildren();
    } else if (mode === "text") {
      const selectedKey = result.selectedHead && LexiconLookup.navigationKey(lang,result.selectedHead);
      const page = textPage;
      wordList = VulcanusHeadwords.mount(railScroll,browserPanel,page,{
        query:term,linkTo,label:"Matches",scrollTop:page.scrollTop,size:()=>page.state === "done" ? page.rows.length : -1,
        selected:head=>Boolean(selectedKey) && LexiconLookup.navigationKey(lang,head) === selectedKey
      });
      updateTextList(textPage);
      queueMatches();
    } else {
      if (browseIndex?.lang !== lang || !sameCatalogs(browseIndex.catalogs,catalogs)) browseIndex = VulcanusHeadwords.alphabet(catalogs,lang);
      const start = VulcanusHeadwords.anchor(browseIndex,result.active || term,requestedId);
      wordList = VulcanusHeadwords.mount(railScroll,browserPanel,browseIndex,{start,query:term,linkTo,label:"Entries"});
      if (start < 0) browserPanel.innerHTML = '<p class="rail-message">No dictionaries selected.</p>';
    }
    if (focusList) railScroll.focus({preventScroll:true});
  }

  for (const button of modeButtons) {
    button.addEventListener("click",() => {
      const mode = button.dataset.railMode;
      if (!railPage || mode === rail.dataset.mode) return;
      showRail(railPage,{mode,focusList:true});
    });
  }
  const disclosure = q("#rail-disclosure");
  function expandRail(open) {
    rail.dataset.open=String(open);
    disclosure.setAttribute("aria-expanded",String(open));
    if (open) { fitRailControls(); queueMatches(); }
  }
  disclosure.addEventListener("click",()=>expandRail(rail.dataset.open!=="true"));

  function direction(lang) {
    form.elements.lang.value = lang;
    input.placeholder = placeholders[lang];
    closeSuggestions();
  }

  function viewURL(view) {
    const params = new URLSearchParams(location.search);
    if (view) params.set("view",view);
    else params.delete("view");
    return "?" + params.toString();
  }

  function syncChoices() {
    for (const box of content.querySelectorAll("input[data-dictionary]")) box.checked = !disabled.has(box.value);
    for (const radio of content.querySelectorAll('input[name="sanskrit-script"]')) radio.checked = radio.value === sanskritScript;
  }

  function referencePage(page) {
    const body = q("#" + page + "-page");
    const template = q("#reference-page").content.cloneNode(true);
    template.querySelector("section").classList.add(page);
    template.querySelector("h1").textContent = body.dataset.title;
    template.querySelector(".page-sections").append(body.content.cloneNode(true));
    content.replaceChildren(template);
  }

  // The two lists share the same edition labels, order and group layout.
  // Enabling a dictionary and saving it offline remain independent choices.
  function renderDictionaryGroups(list, makeRow) {
    const groups = document.createDocumentFragment();
    for (const [lang,ids] of Object.entries(directions)) {
      const group = document.createElement("fieldset");
      const legend = document.createElement("legend");
      legend.textContent = languageNames[lang];
      group.append(legend);
      for (const id of ids) {
        const row = makeRow(id,dictionaryName(id,{includeLanguage:true}));
        if (!row) continue;
        row.dataset.id = id;
        row.classList.add("dictionary-row");
        group.append(row);
      }
      if (group.childElementCount > 1) groups.append(group);
    }
    list.replaceChildren(groups);
  }

  function settings() {
    renderDictionaryGroups(q(".dictionary-groups"), (id,name) => {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = id;
      box.dataset.dictionary = "";
      label.append(box,name);
      return label;
    });
    syncChoices();
    showStorageStatus();
    VulcanusInstall.showControls();
    VulcanusOffline.mount(q("#offline-editions"),renderDictionaryGroups);
  }

  const lastLookupKey = "vulcanus.lookup.v1";
  const lookupSelectionParams = ["head","entry","analysis"];
  const firstLookup = {lang:"grc",q:"μῆνις"};

  function checkedLookup(value) {
    if (!value || typeof value.lang !== "string" || !Object.hasOwn(directions,value.lang) ||
        typeof value.q !== "string" || !value.q.trim() || value.q.length > 180) return;
    const state = {lang:value.lang,q:value.q.trim()};
    for (const name of lookupSelectionParams) {
      if (!Object.hasOwn(value,name)) continue;
      if (typeof value[name] !== "string" || !value[name].trim()) return;
      state[name] = value[name];
    }
    return state;
  }

  function lastLookup() {
    try { return checkedLookup(JSON.parse(localStorage.getItem(lastLookupKey))) || firstLookup; }
    catch { return firstLookup; }
  }

  function rememberLookup(lang,term,params) {
    const lookup = {lang,q:term};
    for (const name of lookupSelectionParams) {
      const value = params.get(name);
      if (value) lookup[name] = value;
    }
    const state = checkedLookup(lookup);
    if (!state) return;
    try { localStorage.setItem(lastLookupKey,JSON.stringify(state)); }
    catch { /* Reading and explicit links still work when storage is blocked. */ }
  }

  async function render({remember = true} = {}) {
    const current = ++generation;
    const params = new URLSearchParams(location.search);
    const view = params.get("view");
    const page = ["sources","settings","about"].includes(view) ? view : "lookup";
    if (page === "lookup" && !params.toString()) {
      const url = new URL(location.href);
      for (const [name,value] of Object.entries(lastLookup())) params.set(name,value);
      url.search = params;
      try { history.replaceState(history.state,"",url.href); }
      catch { location.replace(url.href); return; }
    }
    const language = params.get("lang");
    const lang = Object.hasOwn(directions,language) ? language : "la";
    const term = (params.get("q") || "").trim().slice(0,180);
    if (textPage && (page !== "lookup" || textPage.term !== term || textPage.lang !== lang)) discardTextPage();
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
      wordList?.destroy();
      wordList = undefined;
      referencePage(page);
      if (page === "settings") settings();
      if (page === "sources") editionNotices();
      return;
    }
    content.setAttribute("aria-busy","true");
    try {
      async function lookup(savedOnly) {
        if (!term) return {lang,term,catalogs:await catalogsFor(lang,savedOnly),formsHTML:"",reading:'<div class="reading"></div>'};
        return lookupResult(lang,term,params,savedOnly);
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
      groupInflectionTables();
      showRail(result,{focusList:refocus,newLookup:true});
      disclosure.querySelector("span").textContent=lang.startsWith("en") ? "Related words and other entries" : "Morphology and other entries";
      if (remember) rememberLookup(lang,term,params);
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
    let key, value;
    if (box.matches('input[name="sanskrit-script"]')) {
      sanskritScript = box.value;
      key = scriptKey;
      value = sanskritScript;
    } else if (box.matches("input[data-dictionary]")) {
      if (box.checked) disabled.delete(box.value);
      else disabled.add(box.value);
      key = preferencePrefix + box.value;
      const enabledByDefault = !defaultOff.has(box.value);
      if (box.checked !== enabledByDefault) value = box.checked ? "on" : "off";
    } else return;
    try {
      if (value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key,value);
      sessionOnly = false;
    } catch { sessionOnly = true; }
    showStorageStatus();
  });

  window.addEventListener("storage", e => {
    const dictionaries = e.key === null || e.key.startsWith(preferencePrefix);
    if (!dictionaries && e.key !== scriptKey) return;
    if (dictionaries) disabled = readPreferences();
    if (e.key === null || e.key === scriptKey) sanskritScript = readScript();
    if (content.querySelector(".dictionary-groups")) { syncChoices(); return; }
    if (!dictionaries && !["sa","en-sa"].includes(form.elements.lang.value)) return;
    const draft = input.value;
    const editing = document.activeElement === input;
    render({remember:false});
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
