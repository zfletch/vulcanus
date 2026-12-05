(() => {
  "use strict";
  const {joinHeadword} = typeof module === "object" && module.exports ? require("./orthography") : globalThis.VulcanusOrthography;
  const alphabet = "abgdezhqiklmncoprstufxywvj";
  const letters = "αβγδεζηθικλμνξοπρστυφχψωϝϳ";
  const signs = {")":"\u0313","(":"\u0314","+":"\u0308","/":"\u0301","\\":"\u0300","=":"\u0342","|":"\u0345","_":"\u0304","^":"\u0306"};
  const betaSign = Object.fromEntries(Object.entries(signs).map(([a,b]) => [b,a]));
  const order = "_^)(+/\\=|";
  const compareSigns = (a,b) => order.indexOf(a) - order.indexOf(b);
  const isGreek = value => /\p{Script=Greek}/u.test(value);

  function unicode(value) {
    if (isGreek(value)) return value.normalize("NFC");
    return value.replace(/(\*?)([()/\\=+_|^]*)([a-zA-Z])([()/\\=+_|^]*)/g,
      (whole, star, before, letter, after, index) => {
        let base = letters[alphabet.indexOf(letter.toLowerCase())];
        if (!base) return whole;
        if (base === "σ" && !/[a-z]/i.test(value[index + whole.length] || " ")) base = "ς";
        if (star || letter !== letter.toLowerCase()) base = base.toUpperCase();
        return base + [...before,...after].sort(compareSigns).map(s => signs[s]).join("");
      }).normalize("NFC");
  }

  function beta(value) {
    if (!isGreek(value)) return value.trim().toLowerCase();
    return value.trim().normalize("NFD").replace(/(\p{Script=Greek})(\p{M}*)/gu, (whole, letter, marks) => {
      const lower = letter.toLowerCase().replace("ς","σ");
      const base = alphabet[letters.indexOf(lower)];
      if (!base) return whole;
      const signs = [...marks].map(m => betaSign[m] || "").sort(compareSigns).join("");
      return letter === letter.toLowerCase() ? base + signs : "*" + signs + base;
    }).replace(/[’᾽ʼ]/gu,"'");
  }

  function normalized(value) {
    return joinHeadword(unicode(value)).replace(/[’᾽ʼ]/gu,"'").normalize("NFKD").toLowerCase().replace(/ς/g,"σ")
      .replace(/[·\u00ad]/g,"").replace(/\u0300/g,"\u0301").trim();
  }

  const key = word => normalized(word).replace(/\p{M}/gu,"");
  const characters = word => normalized(word).match(/[^\p{M}]\p{M}*/gu) || [];
  function matches(query, spelling) {
    const desired = characters(query), actual = characters(spelling);
    return desired.length === actual.length && desired.every((part,i) =>
      part[0] === actual[i][0] && [...part.slice(1)].every(mark => actual[i].includes(mark)));
  }

  function analyzerSpellings(term) {
    let word = joinHeadword(unicode(term.trim()));
    if (word === word.toUpperCase()) word = word.toLowerCase();
    const encode = form => beta(form).replace(/\\/g,"/").replace(/[_^]/g,"");
    const result = [encode(word)];
    const letters = word.normalize("NFD").match(/[^\p{M}]\p{M}*/gu) || [];
    const first = letters[0]?.[0].toLowerCase();
    if (!first || !"αεηιουωρ".includes(first)) return result;
    const pair = first + (letters[1]?.[0].toLowerCase() || "");
    const diphthong = ["αι","ει","οι","υι","αυ","ευ","ηυ","ου"].includes(pair) &&
      !/[\u0308]/u.test(letters[1]) && !/[\u0300\u0301\u0342\u0345]/u.test(letters[0]);
    const position = diphthong ? 1 : 0;
    if (letters.slice(0,position+1).some(c => /[\u0313\u0314]/u.test(c))) return result;
    for (const breathing of ["\u0313","\u0314"]) {
      const variant = [...letters];
      variant[position] += breathing;
      result.push(encode(variant.join("")));
    }
    return result;
  }

  // Numerical values follow libmorpheus' public C ABI. Case, gender, voice
  // and dialect can each describe multiple alternatives in a single analysis.
  const parts = ["","noun","verb","adjective","adverb","article","pronoun","numeral","preposition","conjunction","particle","interjection"];
  const tenses = ["","present","imperfect","future","aorist","perfect","pluperfect","future perfect","past absolute"];
  const moods = ["","conditional","gerundive","imperative","indicative","infinitive","optative","participle","subjunctive","supine"];
  function flags(value, names) {
    return names.filter((name, i) => value & (1 << i)).join(" / ");
  }
  function features(row) {
    return [tenses[row.tense], moods[row.mood],
      flags(row.voice, ["active","passive","middle"]),
      ["","first person","second person","third person"][row.person],
      flags(row.gender, ["adverbial","feminine","masculine","neuter"]),
      flags(row.grammaticalCase, ["ablative","accusative","dative","genitive","nominative","vocative"]),
      ["","singular","dual","plural"][row.number], ["","positive","comparative","superlative"][row.degree],
      flags(row.dialect, ["Aeolic","Attic","Doric","Homeric","Ionic","Lesbian","non-Homeric epic","paradigm","prose"])
    ].filter(Boolean).join(" · ");
  }

  function bytes(encoded) {
    return Uint8Array.from(atob(encoded), letter => letter.charCodeAt(0));
  }

  async function stemStorage(mode, operation) {
    let db;
    try {
      if (!globalThis.indexedDB) return;
      db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("vulcanus-morpheus", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("stems");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction("stems", mode);
        const request = operation(transaction.objectStore("stems"));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } catch {
      // Storage can be unavailable or full. The current lookup can still use the download.
      return undefined;
    } finally {
      db?.close();
    }
  }

  async function stemBuffer(stems) {
    if (stems.gzip) {
      const stream = new Blob([bytes(stems.gzip)]).stream().pipeThrough(new DecompressionStream("gzip"));
      return new Response(stream).arrayBuffer();
    }

    // On Pages each browser acquires the pinned Alpheios files from upstream.
    const cached = await stemStorage("readonly", store => store.get(stems.sha256));
    async function verified(buffer) {
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
      return Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") === stems.sha256;
    }
    if (cached instanceof ArrayBuffer && await verified(cached)) return cached;

    let total = 0;
    const parts = stems.files.map(([path, size]) => {
      const offset = total;
      total += size;
      return {path, size, offset};
    });
    const data = new Uint8Array(total);
    const pending = parts.values();
    // Cap simultaneous requests on the first lookup, especially on phones.
    async function download() {
      for (const {path, size, offset} of pending) {
        const url = new URL(path, stems.baseURL);
        const response = await fetch(url, {credentials:"omit", referrerPolicy:"no-referrer"});
        if (!response.ok) throw new Error("Could not load Greek morphology data (" + response.status + ")");
        const part = new Uint8Array(await response.arrayBuffer());
        if (part.length !== size) throw new Error("Incomplete Greek morphology data");
        data.set(part, offset);
      }
    }
    await Promise.all(Array.from({length:Math.min(8, parts.length)}, download));
    if (!await verified(data)) throw new Error("Greek morphology data checksum mismatch");
    await stemStorage("readwrite", store => store.put(data.buffer, stems.sha256));
    return data.buffer;
  }

  async function createAnalyzer(engine, stems) {
    const [api, {default: factory}, wasmModule, buffer] = await Promise.all([
      import(engine.facade), import(engine.factory), WebAssembly.compile(bytes(engine.wasm)),
      stemBuffer(stems)
    ]);
    const runtime = await api.createMorpheus({factory, wasmModule, moduleOptions: {locateFile: name => name}});
    let at = 0;
    const files = stems.files.map(([path, size]) => {
      const data = new Uint8Array(buffer, at, size);
      at += size;
      return [path, data];
    });
    if (at !== buffer.byteLength) throw new Error("Incomplete Morpheus stem library");
    const context = runtime.open({stemlib: runtime.writeStemlib(files), language: api.MorpheusLanguage.Greek});
    return term => {
      const words = analyzerSpellings(term);
      if (!/^[a-z*/()+=|'0-9-]+$/.test(words[0]) || words[0].length > 180) return {rows:[], raw:""};
      const ignoreAccents = !/[=/]/.test(words[0]);
      const compat = api.MorpheusCompatFlag;
      const flags = compat.PerseusFormat | (ignoreAccents ? compat.IgnoreAccents : 0);
      const analyses = [], reports = [], previous = new Set();
      for (const word of words) {
        const native = context.analyze(word,{strictCase:false,ignoreAccents});
        // The engine can infer a breathing itself. Keep each distinct reading
        // from a different spelling while retaining duplicates in a native result.
        const keys = native.map(({raw, workword, ...reading}) => JSON.stringify(reading));
        const added = native.filter((_,i) => !previous.has(keys[i]));
        if (added.length) {
          analyses.push(...added);
          reports.push(context.analyzeCompat(word,flags).text.trimEnd());
        }
        for (const key of keys) previous.add(key);
      }
      const rows = analyses.map(row => {
        const number = row.lemma.match(/\d+$/)?.[0] || "";
        return {lemma: unicode(row.lemma.replace(/\d+$/,"")), homonym:number, pos:parts[row.partOfSpeech] || "",
          features:features(row), betaLemma:row.lemma};
      });
      return {rows, raw:reports.join("\n\n")};
    };
  }

  const api = {unicode, beta, key, matches, createAnalyzer};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.VulcanusGreek = api;
})();
