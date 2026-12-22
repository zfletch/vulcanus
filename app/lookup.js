(() => {
  "use strict";
  const ortho = typeof module === "object" && module.exports ? require("./orthography") : globalThis.VulcanusOrthography;
  const Greek = typeof module === "object" && module.exports ? require("./greek") : globalThis.VulcanusGreek;
  const Sanskrit = typeof module === "object" && module.exports ? require("./sanskrit") : globalThis.VulcanusSanskrit;
  const greekEdition = id => ["lsj","middle","aut","cun","ubs","bailly"].includes(id);
  const latinEdition = id => ["ls","elem","gaff"].includes(id);
  const language = id => {
    if (["mw","ap90","md"].includes(id)) return "sa";
    if (["ae","mwe"].includes(id)) return "en-sa";
    return greekEdition(id) ? "grc" : latinEdition(id) ? "la" : "en";
  };
  const latinKey = word => ortho.key("la",word);
  const englishKey = word => ortho.key("en",word);
  const spellingKey = englishKey;
  const queryWord = (lang,word) => ortho.headwordSpelling(lang,lang === "grc" ? Greek.unicode(word) : word);
  const lookupKey = (lang,word) => ortho.key(lang,queryWord(lang,word));

  function indexEdition(source, data) {
    const lang = language(source), byKey = new Map(), byId = new Map(), byRef = new Map();
    const keyOf = word => ortho.headwordKey(lang,word);
    function insert(row, ordinal, sense, stable) {
      const id = source+"-"+ordinal+(sense === undefined ? "" : "-s"+sense);
      const ref = stable ? source+":"+stable : undefined;
      const aliases = row[1];
      const entry = {id,ref,source,ordinal,sense,head:row[0],aliases:aliases || [],
        homonym:row[2] || "",properName:ordinal >= data.properStart};
      for (const key of new Set([entry.head,...entry.aliases].map(keyOf))) {
        if (!key) continue;
        if (!byKey.has(key)) byKey.set(key,[]);
        byKey.get(key).push(entry);
      }
      byId.set(id,entry);
      if (ref) byRef.set(ref,entry);
      return entry;
    }
    const records = data.rows.map((row,i) => insert(row,i,undefined,data.refs?.[i]));
    const children = (data.subentries || []).map(([parent,sense,row],i) => insert(row,parent,sense,data.subrefs?.[i]));
    return {source,lang,records,searchRecords:children.length ? records.concat(children) : records,byId,byRef,byKey,keyOf,blockSize:data.size,blocks:data.blocks,
      search:data.search,legacy:data.legacy === true,legacyOrdinals:data.legacyOrdinals};
  }

  function exact(catalog, query) {
    return catalog.byKey.get(lookupKey(catalog.lang,query)) || [];
  }

  function linkedArticle(catalog, id) {
    if (!catalog) return;
    if (id.startsWith(catalog.source+":")) return catalog.byRef.get(id);
    if (catalog.legacy) return catalog.byId.get(id);
    const number = id.slice(catalog.source.length+1);
    if (/^(0|[1-9]\d*)$/.test(number)) {
      const ordinal = catalog.legacyOrdinals?.[number];
      if (Number.isInteger(ordinal)) return catalog.records[ordinal];
    }
  }

  function selection(catalogs, lang, query, head, articleId) {
    const active = queryWord(lang,head || query);
    const key = ortho.key(lang,active);
    if (articleId) {
      const catalog = catalogs.find(c => articleId.startsWith(c.source+":") || articleId.startsWith(c.source+"-"));
      const article = linkedArticle(catalog,articleId);
      return {active:article ? ortho.headwordSpelling(lang,article.head) : active,key:article ? catalog.keyOf(article.head) : key,
        entries:article ? [article] : [],article,unavailable:!article};
    }
    return {active,key,entries:catalogs.flatMap(c => c.byKey.get(key) || []),unavailable:false};
  }

  // Navigation may use an edition's explicit alternate spelling. Keep the
  // article object intact, and always navigate by the displayed spelling.
  function namesFor(catalog, entry) {
    // A marked head and its bare alias can have different breathings. Compare
    // the printed keys here and let navigation group their displayed spellings.
    const printedKey = word => ortho.key(catalog.lang,word);
    const primary = printedKey(entry.head);
    return [entry.head, ...entry.aliases.filter(word=>printedKey(word)!==primary)];
  }

  function named(entry, head) {
    return head === entry.head ? entry : {...entry,head};
  }

  function related(edition, query, max = Infinity, distinctBy = spellingKey) {
    const key = edition.keyOf(query);
    if (!key) return [];
    const prefix = [], inside = [], seen = new Set();
    for (const [normalized, records] of edition.byKey) {
      if (key === normalized) continue;
      const isPrefix = normalized.startsWith(key);
      if (!isPrefix && (!edition.lang.startsWith("en") || !normalized.includes(" " + key))) continue;
      for (const record of records) {
        for (const head of namesFor(edition,record)) {
          if (edition.keyOf(head) !== normalized) continue;
          const spelling = distinctBy(head);
          if (seen.has(spelling)) continue;
          seen.add(spelling);
          (isPrefix ? prefix : inside).push(named(record,head));
        }
      }
      if (prefix.length >= max) break;
    }
    return prefix.concat(inside).slice(0, max);
  }

  // A few classes of English words keep their capitals even in the main
  // vocabulary. Personal and geographical names come from the source divisions.
  const englishCapitals = new Map((
    "I Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February April June July September October November December " +
    "African American Arabic Arabian Armenian Asian Assyrian Athenian Babylonian British Carthaginian Celtic Chinese Christian " +
    "Danish Dutch Egyptian English England Etruscan European French Gaulish German Gothic Greek Hebrew Homeric Indian Irish Italian " +
    "Jewish Latin Macedonian Persian Phoenician Roman Russian Scottish Sicilian Spanish Spartan Syrian Trojan Turkish " +
    "Anglicism Englishman Grecian Grecism Hellenic Latinity Latinist Latinize Ciceronian Doric Gallic " +
    "Bible Biblical Christ Christendom Christianity Christmas Easter Epiphany Eucharist Pentecost Judaism Islam " +
    "Jesuit Quaker Presbyterian Calvinism Calvinist Lutheran Whitsunday Whitsuntide Iliad Odyssey Olympiad Michaelmas"
  ).split(" ").map(word => [word.toLowerCase(),word]));

  const wikiCapitals = new Set(("Higgs Higgsino Charon Internet Earth Freud Whigs Pyrrhonism Marx Christianity " +
    "Buddhism Hinduism Confucianism Catholicism Islam Judaism Shinto Taoism Platonism Euclidean " +
    "Heidegger Fermat Poincaré Hilbert Möbius Fourier Banach Riemann Euler Newton Lorentz Lie Néel " +
    "Klein Borel Galois Minkowski Minkowskian Langlands Boolean Cartesian Schrödinger Heisenberg").split(" "));
  wikiCapitals.add("Big Bang");

  function suggestionLabel(row) {
    if (row.source === "wiki") {
      // The glossary capitalizes headings. Keep initials, acronyms, mixed-case
      // terms and named concepts while displaying common English words in lower case.
      if (wikiCapitals.has(row.head)) return row.head;
      return row.head.replace(/\p{L}+/gu, word =>
        englishCapitals.get(word.toLowerCase()) || (wikiCapitals.has(word) || !/^\p{Lu}\p{Ll}+$/u.test(word) ? word : word.toLowerCase()));
    }
    if (row.properName || !["ra","wood","sh"].includes(row.source)) return row.head;
    let text = row.head;
    if (text === text.toUpperCase()) text = text.toLowerCase();
    else if (row.source === "wood") text = text.replace(/^\p{Lu}/u,letter => letter.toLowerCase());
    return text.replace(/\p{L}+/gu,word => englishCapitals.get(word.toLowerCase()) || word);
  }

  function navigationHead(lang, word) {
    if (lang === "la") word = ortho.unmarked(ortho.latinDisplay(word));
    if (lang === "grc") word = ortho.joinHeadword(ortho.headwordSpelling(lang,word)).normalize("NFD").replace(/[\u0304\u0306]/gu,"").trim().replace(/\s+/gu," ");
    return word.normalize("NFC");
  }

  function navigationKey(lang,word) {
    return lang === "grc" ? navigationHead(lang,queryWord(lang,word)) : ortho.key(lang,word);
  }

  // The relaxed spelling is for discovery only. Each suggestion submits a
  // real indexed headword, preserving vowel length and consonant distinctions.
  function sanskritSuggestions(catalogs, term, limit) {
    const key = ortho.headwordKey("sa",term);
    if (!key) return [];
    const folded = ortho.unmarked(key);
    const exact = new Set(), variants = new Set(), prefix = new Set(), nearby = new Set();
    for (const catalog of catalogs) {
      if (catalog.byKey.has(key)) exact.add(key);
      // Two flat arrays keep the discovery index small on phones. Scan
      // the full list for exact variants even once the prefix list is full.
      if (!catalog.folded) {
        const heads = [...catalog.byKey.keys()];
        catalog.folded = {heads,bare:heads.map(ortho.unmarked)};
      }
      const {heads,bare} = catalog.folded;
      for (let i=0; i<heads.length; i++) {
        if (bare[i] === folded) variants.add(heads[i]);
        else if (prefix.size < limit && heads[i].startsWith(key)) prefix.add(heads[i]);
        else if (nearby.size < limit && bare[i].startsWith(folded)) nearby.add(heads[i]);
      }
    }
    const choices = new Set([...exact,...variants,...prefix,...nearby]);
    return [...choices].slice(0,limit).map(word=>Sanskrit.display(word,term));
  }

  function suggestions(catalogs, term, limit = 12) {
    if (!catalogs.length || !term.trim() || limit < 1) return [];
    const {lang} = catalogs[0], typed = queryWord(lang,term.trim());
    if (lang === "sa") return sanskritSuggestions(catalogs,typed,limit);
    const key = ortho.key(lang,typed), labels = new Map();
    function add(row) {
      const displayed = navigationHead(lang,suggestionLabel(row));
      const word = lang === "grc" ? ortho.unmarked(displayed) : displayed;
      const id = ortho.key(lang,word);
      if (!labels.has(id) || row.properName) labels.set(id,word);
    }
    const matches = catalogs.flatMap(c => c.byKey.get(key) || []);
    if (matches.length) {
      // A source alias is a valid query in its own right. Selecting its suggestion
      // must keep all articles for that alias, including those in other editions.
      for (const catalog of catalogs) {
        for (const row of catalog.byKey.get(key) || []) {
          for (const head of namesFor(catalog,row)) if (catalog.keyOf(head) === key) add(named(row,head));
        }
      }
      if (lang === "grc") {
        const spelling = navigationHead(lang,typed);
        if (spelling !== ortho.unmarked(spelling) && matches.some(row=>
          [row.head,...row.aliases].some(head=>navigationHead(lang,head)===spelling))) labels.set(key,spelling);
      }
    }
    const nearby = catalogs.map(c => related(c,typed,limit,c.keyOf));
    for (let i=0; i<Math.max(0,...nearby.map(rows=>rows.length)); i++) {
      for (const rows of nearby) if (rows[i]) add(rows[i]);
    }
    return [...labels.values()].slice(0,limit);
  }

  const api = {language,indexEdition,exact,selection,related,namesFor,suggestions,suggestionLabel,navigationHead,navigationKey,lookupKey,queryWord,latinKey,englishKey};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.LexiconLookup = api;
})();
