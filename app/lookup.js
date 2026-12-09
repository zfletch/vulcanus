(() => {
  "use strict";

  const {joinHeadword} = typeof module === "object" && module.exports ? require("./orthography") : globalThis.VulcanusOrthography;
  const Greek = typeof module === "object" && module.exports ? require("./greek") : globalThis.VulcanusGreek;
  const greekEdition = source => ["lsj","aut","middle","cun","ubs","bailly"].includes(source);
  const latinEdition = source => ["ls","elem","gaff"].includes(source);
  const fold = value => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replaceAll("æ", "ae").replaceAll("œ", "oe").trim();
  const latinKey = value => fold(joinHeadword(value)).replaceAll("j", "i").replaceAll("v", "u");
  const englishKey = value => fold(value).replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}']+/gu, " ").trim();
  const compact = key => key.replace(/[-·|]/g, "");

  function indexEdition(source, data) {
    const byKey = new Map();
    const keyOf = greekEdition(source) ? Greek.key : latinEdition(source) ? latinKey : englishKey;
    const byId = new Map();
    function insert(row, i, sense) {
      const id = source + "-" + i + (sense === undefined ? "" : "-s" + sense);
      const record = {id, source, head: row[0], ordinal: i, aliases: []};
      if (sense !== undefined) record.sense = sense;
      if (source === "ls") {
        [record.head, record.pos, record.gender, record.inflections, record.homonym,
          record.aliases, record.secondaryPos = []] = row;
      } else if (source !== "ra") {
        if (latinEdition(source)) record.inflections = "";
        record.aliases = row[1] || [];
        record.homonym = row[2] || "";
      }
      if (latinEdition(source) || greekEdition(source)) {
        const joined = joinHeadword(record.head);
        if (joined !== record.head) {
          record.printedHead = record.head;
          record.head = joined;
        }
        record.aliases = record.aliases.map(joinHeadword);
        if (greekEdition(source) && /\(\p{Script=Greek}{1,3}\)/u.test(record.head)) {
          const ending = /\((\p{Script=Greek}{1,3})\)/gu;
          record.aliases.push(record.head.replace(ending,"$1"),record.head.replace(ending,""));
        }
      }
      if (i >= data.properStart) record.properName = true;
      const keys = new Set([record.head, ...record.aliases].map(keyOf));
      if (latinEdition(source)) for (const key of [...keys]) keys.add(compact(key));
      for (const key of keys) {
        if (!key) continue;
        if (!byKey.has(key)) byKey.set(key, []);
        byKey.get(key).push(record);
      }
      byId.set(id,record);
      return record;
    }
    const records = data.rows.map((row,i) => insert(row,i));
    for (const [parent,sense,row] of data.subentries || []) insert(row,parent,sense);
    return {source, records, byKey, byId, blockSize: data.size, blocks: data.blocks, keyOf};
  }

  function vowels(word) {
    const bases = [];
    const spelling = joinHeadword(word).toLowerCase().replaceAll("æ","ae").replaceAll("œ","oe");
    for (const char of spelling.normalize("NFD").replace(/[-·|]/g, "")) {
      if (char === "\u0304" || char === "\u0306") {
        if (bases.length) bases[bases.length - 1] |= char === "\u0304" ? 1 : 2;
      } else if (!/\p{M}/u.test(char)) {
        bases.push(0);
      }
    }
    return bases;
  }

  function exact(edition, query) {
    if (greekEdition(edition.source)) {
      const homonym = query.match(/\d+$/)?.[0] || "";
      const word = homonym ? query.slice(0,-homonym.length) : query;
      const rows = edition.byKey.get(edition.keyOf(word)) || [];
      return rows.filter(row => (!homonym || row.homonym === homonym) &&
        [row.head,...row.aliases].some(spelling => Greek.matches(word,spelling)));
    }
    const key = edition.keyOf(query);
    let rows = edition.byKey.get(key) || (latinEdition(edition.source) && edition.byKey.get(compact(key))) || [];
    if (!latinEdition(edition.source)) {
      const literal = fold(query);
      return [...rows].sort((a,b) => Number(fold(b.head) === literal) - Number(fold(a.head) === literal));
    }
    const primary = rows.filter(entry => compact(latinKey(entry.head)) === compact(key));
    if (primary.length) rows = primary;
    if (!/[\u0304\u0306]/u.test(query.normalize("NFD"))) return rows;
    const marks = vowels(query);
    return rows.filter(entry => [entry.head,...entry.aliases].some(spelling => {
      if (compact(latinKey(spelling)) !== compact(key)) return false;
      const observed = vowels(spelling);
      return marks.every((mark,i) => !mark || !observed[i] || Boolean(observed[i] & mark));
    }));
  }

  function entriesForLookup(direct, linked, requestedId) {
    if (requestedId) {
      const selected = [...direct,...linked].find(entry => entry.id === requestedId);
      if (selected) return [selected];
    }
    const standalone = direct.filter(entry => entry.sense === undefined);
    if (standalone.length) return standalone;
    return direct.length ? direct : [...new Set(linked)];
  }

  function greekAnalysisEntries(catalog, row) {
    const spelling = word => Greek.unicode(word).normalize("NFD").replace(/[\u0304\u0306]/gu,"")
      .replace(/ς/gu,"σ").normalize("NFC");
    const lemma = spelling(row.lemma);
    const candidates = exact(catalog,row.lemma);
    const matches = candidates.filter(entry => [entry.head,...entry.aliases].some(word => spelling(word) === lemma));
    // Some editions capitalize a lemma that Morpheus writes in lower case.
    let pool = matches.length ? matches : candidates.filter(entry => [entry.head,...entry.aliases]
      .some(word => spelling(word).toLowerCase() === lemma.toLowerCase()));
    // Some lexica print a grave on enclitics that the parser leaves unaccented.
    if (!pool.length && !/[\u0300\u0301\u0342]/u.test(lemma.normalize("NFD"))) {
      pool = candidates.filter(entry => spelling(entry.head).normalize("NFD").replace(/\u0300/gu,"") === lemma.normalize("NFD"));
    }
    if (!row.homonym || !["lsj","aut"].includes(catalog.source)) return pool;
    const numbered = pool.filter(entry => entry.homonym === row.homonym);
    return numbered.length ? numbered : pool.filter(entry => !entry.homonym);
  }

  // Consult the printed grammatical opening when an edition's index links multiple
  // homographs. Homograph numbers from different dictionaries are independent.
  function latinGrammar(html) {
    const opening = html.replace(/^[\s\S]*?<\/(?:strong|h3)>/i,"").split(/<div class="sense|<br\b|<cite\b/i)[0]
      .replace(/<[^>]*>/g,"").replace(/\s+/g," ").trim().slice(0,130);
    const gender = opening.match(/(?:^|,\s*)([mfn])\.?(?=\s*(?:[,;:(]|$))/i)?.[1]?.toLowerCase();
    if (gender) return {pos:"N",gender:{m:"masc",f:"fem",n:"neut"}[gender]};
    if (/^(?:adv\.|.*?\bpris advt\b)/i.test(opening)) return {pos:"ADV"};
    if (/^(?:adj\.|a,\s*um\b)/i.test(opening)) return {pos:"ADJ"};
    if (/^(?:prep|prép)\./i.test(opening)) return {pos:"PREP"};
    if (/^(?:conj|conjc)\./i.test(opening)) return {pos:"CONJ"};
    if (/^(?:pron)\./i.test(opening)) return {pos:"PRO"};
    if (/^(?:interj)\./i.test(opening)) return {pos:"INTJ"};
    if (/\b(?:tr|intr)\.(?:\s|,|$)/i.test(opening)) return {pos:"V"};
    return {};
  }

  function latinHomographs(part, candidates, grammar) {
    const pos = part.pos === "PN" ? "N" : part.pos;
    const matches = candidates.filter(entry => {
      const hint = grammar.get(entry.id) || {};
      return (!hint.pos || hint.pos === pos) && (!hint.gender || !part.tags.some(t =>
        ["masc","fem","neut"].includes(t) && t !== hint.gender));
    });
    const marked = matches.filter(entry => entry.head.normalize("NFC") === part.lemma.normalize("NFC"));
    return marked.length && /\u0304/u.test(part.lemma.normalize("NFD")) ? marked : matches;
  }

  // Match a dictionary scope to a real analysis only when it represents every
  // article in that scope. Keep unmatched scopes selectable alongside analyses.
  function readingSelection(groups, exact, article, analysisKey) {
    if (!groups.length) return {choices:[],active:undefined,entries:article?.entries || exact?.entries || []};
    const choices = [...groups];
    function include(scope) {
      if (!scope) return;
      const ids = new Set(scope.entries.map(entry => entry.id));
      const match = ids.size && choices.find(choice => choice.entries.length === ids.size &&
        choice.entries.every(entry => ids.has(entry.id)));
      if (match) return match;
      choices.unshift(scope);
      return scope;
    }
    const exactChoice = include(exact);
    const active = include(article) || groups.find(group => group.key === analysisKey) ||
      exactChoice || groups.find(group => group.entries.length) || groups[0];
    // A matched analysis can list the same entries in a different source order.
    const entries = active === exactChoice ? exact.entries : active.entries;
    return {choices,active,entries};
  }

  const spellingKey = head => head.normalize("NFC").toLowerCase();
  const unmarked = head => head.normalize("NFD").replace(/\p{M}/gu,"").normalize("NFC");

  function related(edition, query, max = Infinity, distinctBy = spellingKey) {
    const key = edition.keyOf(query);
    if (!key) return [];
    const prefix = [], inside = [], seen = new Set();
    for (const [normalized, records] of edition.byKey) {
      if (key === normalized) continue;
      const isPrefix = normalized.startsWith(key);
      if (!isPrefix && (latinEdition(edition.source) || greekEdition(edition.source) || !normalized.includes(" " + key))) continue;
      for (const record of records) {
        const spelling = distinctBy(record.head);
        if (seen.has(spelling) || edition.keyOf(record.head) === key) continue;
        seen.add(spelling);
        (isPrefix ? prefix : inside).push(record);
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

  function suggestions(catalogs, term, limit = 12) {
    if (!catalogs.length || !term || limit <= 0) return [];
    const input = term.trim();
    const first = catalogs[0];
    const greek = greekEdition(first.source);
    const classical = greek || latinEdition(first.source);
    const distinctBy = classical ? first.keyOf : spellingKey;
    const typed = classical ? joinHeadword(greek ? Greek.unicode(input) : input).normalize("NFC") : input;
    const query = classical ? unmarked(typed) : typed;
    if (!query) return [];
    const direct = catalogs.flatMap(catalog => exact(catalog,query));

    // Keep marks and homograph numbers the reader explicitly supplied for a
    // matching full headword. They can distinguish articles or morphology.
    const numbered = greek && /\d+$/.test(typed);
    const explicit = classical && direct.length && (numbered || typed !== query) &&
      catalogs.some(catalog => exact(catalog,typed).length);
    const preciseKey = explicit ? distinctBy(numbered ? typed.replace(/\d+$/,"") : typed) : null;

    const words = new Map();
    function add(row) {
      const head = suggestionLabel(row);
      const key = distinctBy(head);
      let label = classical ? unmarked(head) : head;
      if (key === preciseKey) label = typed;
      const previous = words.get(key);
      if (!previous || row.properName || (!previous.properName && (row.source === "si" ||
          (previous.label === previous.label.toUpperCase() && label !== label.toUpperCase())))) {
        words.set(key,{label,properName:row.properName});
      }
    }

    direct.forEach(add);
    const nearby = catalogs.map(catalog => related(catalog,query,limit,distinctBy));
    const longest = Math.max(0,...nearby.map(rows => rows.length));
    for (let i = 0; i < longest; i++) {
      for (const rows of nearby) if (rows[i]) add(rows[i]);
    }
    return [...words.values()].slice(0,limit).map(word => word.label);
  }

  const api = {indexEdition, exact, related, suggestions, suggestionLabel, entriesForLookup, greekAnalysisEntries, latinGrammar, latinHomographs, readingSelection, latinKey, englishKey};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.LexiconLookup = api;
})();
