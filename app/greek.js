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

  const ortho = typeof module === "object" && module.exports ? require("./orthography") : globalThis.VulcanusOrthography;
  const key = word => ortho.headwordKey("grc",unicode(word));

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

  async function createAnalyzer(engine, stems) {
    const [api, {default: factory}, wasmModule, buffer] = await Promise.all([
      import(engine.facade), import(engine.factory), WebAssembly.compile(bytes(engine.wasm)),
      (typeof module === "object" && module.exports ? require("./stems") : globalThis.VulcanusStems)
        .stemBuffer(stems,{readPacked:globalThis.VulcanusOffline?.readStems})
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
      const word = beta(joinHeadword(unicode(term.trim()))).replace(/\\/g,"/").replace(/[_^]/g,"");
      if (!/^[a-z*/()+=|'0-9-]+$/.test(word) || word.length > 180) return {rows:[],raw:""};
      const ignoreAccents = !/[=/]/.test(word);
      const flags = api.MorpheusCompatFlag;
      const analyses = context.analyze(word,{strictCase:false,ignoreAccents});
      const raw = context.analyzeCompat(word,flags.PerseusFormat | (ignoreAccents ? flags.IgnoreAccents : 0)).text.trimEnd();
      const rows = analyses.map(row => {
        const number = row.lemma.match(/\d+$/)?.[0] || "";
        return {lemma: unicode(row.lemma.replace(/\d+$/,"")), homonym:number, pos:parts[row.partOfSpeech] || "",
          features:features(row), betaLemma:row.lemma};
      });
      return {rows, raw};
    };
  }

  const api = {unicode, beta, key, createAnalyzer};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.VulcanusGreek = api;
})();
