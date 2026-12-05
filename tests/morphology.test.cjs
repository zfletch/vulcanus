const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const SFST = require("../scripts/sfst");
const {analyze} = require("../scripts/morphology");
const {indexEdition} = require("../app/lookup");

const root = path.resolve(__dirname, "..");
const openModel = name => new SFST(fs.readFileSync(path.join(root, "sources/latmor", name + ".a")));
const models = {
  quantity: openModel("latmor-ascii-macron"), generator: openModel("latmor-gen"),
  macronizer: openModel("latmor-macronizer"), surface: openModel("latmor-macron-ascii")
};
const document = {currentScript: {}};
vm.runInNewContext(fs.readFileSync(path.join(root, "app/data/ls/index.js"), "utf8"), {document});
const {byKey, byId: entries, records} = indexEdition("ls", document.currentScript.lexiconData);
const lookup = word => analyze(word, models, byKey);
const labels = part => part.entries.map(id => entries.get(id).head + entries.get(id).homonym);
const associated = (word, lemma, pos) => [...new Set(
  lookup(word).flatMap(row => row.parts.filter(p => p.lemma === lemma && p.pos === pos).flatMap(labels))
)];

test("published SFST relations work on both tapes", () => {
  const ascii = openModel("latmor");
  assert.equal(ascii.analyze("malo").length, 11);
  assert.deepEqual(ascii.generate("laudare<V><pres><ind><active><sg><3>"), ["laudat"]);
  assert.deepEqual(openModel("latmor-robust").analyze("JURE"), ["ius<N><neut><sg><abl><i2j><UC>"]);
  assert.deepEqual(models.surface.analyze("turrīs"), ["turris<N><fem><pl><acc>"]);
  assert.deepEqual(models.generator.analyze("laudare<V><pres><ind><active><pl><3>"), ["laudant"]);
  assert.deepEqual(new Set(models.macronizer.analyze("status")), new Set(["status","statūs"]));
});

test("malo resolves every quantity, class and gender to the correct article", () => {
  const results = lookup("malo");
  assert.equal(results.length, 13);
  assert.deepEqual(results.map(r => r.raw), models.quantity.analyze("malo"));
  for (const {parts: [part]} of results) {
    const expected = {
      "mālle": "mālo", "malum": "mălum1", "mālum": "mālum2", "malus": "mălus1",
      "mālus": part.tags.includes("fem") ? "mālus2" : "mālus3"
    };
    assert.deepEqual(labels(part), [expected[part.lemma]]);
  }
});

test("a fully marked form takes precedence; a partial form can be completed", () => {
  const long = lookup("mālō"), short = lookup("malō");
  assert.equal(long.length, 7);
  assert.equal(short.length, 6);
  assert.deepEqual(lookup("mālo"), long);
  assert.deepEqual(lookup("ma\u0304lo\u0304"), long);
  assert.deepEqual(lookup("mălō"), short);
  assert.equal(short.some(s => s.parts[0].lemma.startsWith("mā")), false);
  assert.equal(lookup("mālŏ").length, 0);
});

test("generated citation forms preserve conjugation, voice and defectivity", () => {
  for (const [word, lemma, expected] of [
    ["fuerunt","esse","sum1"], ["dixit","dīcere","dīco2"], ["fert","ferre","fĕro"],
    ["volat","volāre","vŏlo2"], ["vult","velle","vŏlo1"], ["loquuntur","loquī","lŏquor"],
    ["meminit","meminisse","mĕmĭni"], ["odit","ōdisse","ōdi"], ["coepit","coepisse","coepĭo"],
    ["venit","venīre","vĕnĭo"], ["venit","vēnīre","vēnĕo"],
    ["inquiunt","inquit","inquam"], ["attulerit","adferre","affĕro"],
    ["attulerit","afferre","affĕro"]
  ]) {
    assert.deepEqual(associated(word, lemma, "V"), [expected], word + ", " + lemma);
  }
  assert.ok(!associated("amant","āmāre","V").includes("ămo"));
});

test("editorial hyphens are joined for lookup, morphology and cross-edition alignment", () => {
  const {exact, latinKey, suggestions} = require("../app/lookup");
  const catalog = {source:"ls", keyOf:latinKey, byKey};
  const [entry] = exact(catalog,"appropinquo");
  assert.equal(entry.head,"apprŏpinquo");
  assert.equal(entry.printedHead,"ap-prŏpinquo");
  assert.deepEqual(suggestions([catalog],"appropinquo"),["appropinquo"]);
  for (const spelling of ["ap-prŏpinquo","ap‐prŏpinquo","ap‑prŏpinquo","apprŏpinquo"]) {
    assert.equal(latinKey(spelling),"appropinquo");
    assert.deepEqual(exact(catalog,spelling),[entry]);
    assert.deepEqual(lookup(spelling),lookup("appropinquo"));
    assert.ok(suggestions([catalog],spelling).includes(entry.head));
  }
  assert.deepEqual(associated("appropinquaverunt","appropinquāre","V"),[entry.head]);
});

test("enclitics and enclitic prepositions retain their own source links", () => {
  const [result] = lookup("mecumque");
  assert.equal(result.raw, "egō<PRO><pers><1><sg><abl> cum<PREP> que<PART>");
  assert.deepEqual(result.parts.map(labels), [["ĕgō̆"],["cum1"],["quĕ"]]);
  assert.deepEqual(associated("virumve", "ve", "PART"), ["vĕ1"]);
  assert.deepEqual(associated("quidne", "ne", "PART"), ["-nĕ2"]);
  for (const {parts: [p]} of lookup("quid")) {
    if (p.lemma === "quis") assert.deepEqual(labels(p), [p.tags.includes("quest") ? "quis1" : "quis2"]);
  }
});

test("orthographic alternatives, proper-name case and unknown input", () => {
  assert.deepEqual(lookup("jure"), lookup("iure"));
  assert.deepEqual(lookup("cælum"), lookup("caelum"));
  assert.deepEqual(lookup("romae"), lookup("Romae"));
  assert.deepEqual(associated("uoluit","volvere","V"), ["volvo"]);
  assert.deepEqual(associated("uoluit","velle","V"), ["vŏlo1"]);
  assert.deepEqual(associated("Romani","Rōmānus","ADJ"), ["Rōmānus"]);
  assert.deepEqual(lookup("zzqqx"), []);
});

test("headword grammar, explicitly attested senses, and secondary spellings", () => {
  const byHead = head => records.find(row => row.head === head);
  for (const head of ["fŏrum","sŏlum","pīsum"]) {
    assert.equal(byHead(head).pos, "N");
    assert.equal(byHead(head).gender, "neut");
  }
  assert.equal(byHead("cănālis").gender, "common");
  assert.equal(byHead("sŏdālis").pos, "N");
  assert.ok(byHead("sŏdālis").secondaryPos.includes("ADJ"));
  assert.deepEqual(associated("artifex","artifex","ADJ"), ["artĭfex"]);
  assert.deepEqual(associated("sodales","sodālis","ADJ"), ["sŏdālis"]);
  assert.deepEqual(associated("silvester","silvester","ADJ"), ["silvestris"]);
  assert.deepEqual(associated("doleri","dolērī","V"), ["dŏlĕo"]);
  assert.deepEqual(associated("bovis","bos","N"), ["bōs"]);
  assert.deepEqual(associated("bovis","bōs","N"), ["bōs"]);
  assert.deepEqual(associated("praegubernantium","praegubernāre","V"), ["praegŭbernans"]);
  assert.deepEqual(associated("manicae","manica","N"), ["mănĭcae"]);
  for (const [query, lemma, pos] of [
    ["intercapedinans","intercapēdināre","V"], ["manicae","manicos","ADJ"], ["semi","sēmus","ADJ"]
  ]) {
    const analyses = lookup(query).flatMap(result => result.parts).filter(p => p.lemma === lemma && p.pos === pos);
    assert.ok(analyses.length);
    assert.ok(analyses.every(p => !p.entries.length));
  }
});

// Reproduce linkage coverage over the independent Chicago headwords in this edition.
if (process.env.VULCANUS_MORPH_AUDIT === "1") {
  test("audit the complete Chicago headword sample", t => {
    const words = new Set(), lemmas = new Map();
    const counts = {queries: 0, queriesWithParses: 0, queriesWithLink: 0,
      parses: 0, fullyLinkedParses: 0, lemmaPosPairs: 0, linkedLemmaPosPairs: 0};
    for (const {head} of records) {
      const word = head.normalize("NFD").replace(/\p{M}|[- ]/gu,"").replace(/j/g,"i").replace(/J/g,"I");
      if (words.has(word) || !/^[A-Za-z]+$/.test(word)) continue;
      words.add(word);
      const results = lookup(word);
      if (results.length) counts.queriesWithParses++;
      let hasLink = false;
      counts.parses += results.length;
      for (const {parts} of results) {
        if (parts.every(p => p.entries.length)) {
          counts.fullyLinkedParses++;
          hasLink = true;
        }
        for (const p of parts) {
          const pair = p.lemma + "<" + p.pos + ">";
          lemmas.set(pair, lemmas.get(pair) || p.entries.length > 0);
        }
      }
      if (hasLink) counts.queriesWithLink++;
    }
    counts.queries = words.size;
    counts.lemmaPosPairs = lemmas.size;
    counts.linkedLemmaPosPairs = [...lemmas.values()].filter(Boolean).length;
    t.diagnostic(JSON.stringify(counts));
  });
}
