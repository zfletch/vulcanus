const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const sa = require("../app/sanskrit");
const lookup = require("../app/lookup");
const search = require("../app/text-search");
const browser = require("../app/headwords");

function asset(name) {
  const data = fs.readFileSync(path.join(__dirname,"../app/data",name+".js"),"utf8");
  return JSON.parse(data.slice("document.currentScript.lexiconData=".length,-2));
}
const catalog = source=>lookup.indexEdition(source,asset(source+"/index"));
const mw=catalog("mw"), apte=catalog("ap90"), md=catalog("md");
const from = [mw,apte], all = [...from,md];

test("all three Sanskrit headword indexes round-trip through Devanagari without merging phonemes",()=>{
  for (const edition of all) {
    assert.equal(edition.byRef.size,edition.records.length);
    for (const key of edition.byKey.keys()) assert.equal(sa.key(sa.devanagari(key)),key);
  }
  for (const [a,b] of [["bala","bāla"],["śara","sara"],["ṣa","śa"],["ṭa","ta"],["g·ha","gha"],["aï","ai"]]) {
    assert.notEqual(sa.key(a),sa.key(b));
    assert.notEqual(sa.devanagari(a),sa.devanagari(b));
  }
  for (const [a,b] of [["कृष्ण","kṛṣṇá"],["रामः","Rāmaḥ"],["ऋग्वेद","ṛgveda"],["भवति","bhavati"],
    ["गम्","gam"],["ॐ","oṁ"],["गच्‍छति","gacchati"],["अहं","ahaṃ"],["सोऽहम्","so’ham"]]) {
    assert.equal(sa.key(a),sa.key(b.normalize("NFD")));
  }
});

test("script, entry links, homonyms, suggestions and Entries preserve exact Sanskrit keys",()=>{
  const find = (catalogs,term)=>lookup.selection(catalogs,"sa",term).entries;
  const expected = find(from,"kṛṣṇa");
  assert.deepEqual(expected.map(r=>r.source),["mw","mw","mw","ap90"]);
  assert.deepEqual(find(from,"कृष्ण"),expected);
  assert.deepEqual(find(all,"कृष्ण").slice(0,-1),expected);
  assert.ok(find(from,"धर्म").every(r=>r.source==="mw"));
  assert.deepEqual(find(from,"dharmaḥ").map(r=>r.source),["ap90"]);
  const direct = find(all,"धर्म").at(-1);
  assert.equal(direct.source,"md");
  assert.ok(lookup.selection(from,"sa","धर्म",null,direct.ref).unavailable);
  assert.deepEqual(lookup.selection(all,"sa","धर्म",null,direct.ref).entries,[direct]);
  assert.deepEqual(find(from,"गच्छति"),[]);
  const suggestions=lookup.suggestions(from,"bala");
  assert.equal(suggestions[0],"bala");
  assert.ok(suggestions.includes("bāla"));
  assert.ok(lookup.suggestions(from,"krsna").includes("kṛṣṇa"));
  assert.equal(lookup.suggestions(from,"कृष्ण")[0],"कृष्ण");
  const list = browser.alphabet(from,"sa");
  const anchor = browser.anchor(list,"कृष्ण");
  assert.equal(list.rows[anchor].head,"kṛṣṇa");
  assert.equal(browser.anchor(list,"kṛṣṇa"),anchor);
  assert.equal(list.rows.filter(r=>r.head==="kṛṣṇa").length,1);
  for (const source of ["ae","mwe"]) {
    const edition = catalog(source);
    assert.equal(lookup.exact(edition,"River").length,1);
    assert.equal(lookup.suggestions([edition],"river")[0],"river");
  }
});

test("Heritage retains readings even without an article and requests at most one bucket per form",async()=>{
  async function analyze(q) {
    const loaded=[];
    const data=await sa.analyze(sa.key(q),name=>{loaded.push(name);return asset(name);},search.unpack);
    assert.ok(loaded.length<=2);
    return data;
  }
  const {groups,raw} = await analyze("भवति");
  assert.deepEqual(groups.map(g=>[g.lemma,g.pos]),[["bhavat","nominal"],["bhū","verb"],
    ["bhavat","participle"],["bhavat","initial compound member"]]);
  assert.match(raw,/Bavati → BU#1/);
  const word = await analyze("गच्छति");
  assert.deepEqual(word.groups.map(g=>g.citation),["gam","gacchat"]);
  assert.match(word.groups[0].features[0],/present.*singular.*3rd person/);
  assert.match((await analyze("रामः")).raw,/rAmas → rAma · na.nom.sg.mas/);
  assert.deepEqual((await analyze("notasanskritword")).groups,[]);
  assert.equal(search.query("sa","कृष्ण"),search.query("sa","kṛṣṇa"));
  assert.equal(search.query("en-sa","गम्"),"");
  assert.equal(search.query("en-sa","नदी"),"nadī");
  assert.equal(search.query("en-sa","सरित्"),"sarit");
});
