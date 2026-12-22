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
const bop=catalog("bop"), gra=catalog("gra");
const from = [mw,apte], all = [...from,md,bop,gra];

test("all five Sanskrit headword indexes round-trip through Devanagari without merging phonemes",()=>{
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

test("marked article text preserves vowel pitch, consonants, spacing and punctuation",()=>{
  for (const [latin,deva] of [
    ["agní","अग्नि॑"],["áṃśa","अं॑श"],["śrī","श्री"],["kṛ́ṣṇa","कृ॑ष्ण"],["kṛṣṇá","कृष्ण॑"],
    ["anù","अनु᳠"],["a̱kṣā","अ॒क्षा"],["ḻa","ळ"],["ṝ,  ḹ","ॠ,  ॡ"],
    ["arddha, ardha","अर्द्ध, अर्ध"],["nadī,  sarit","नदी,  सरित्"],["‘kalama’","‘कलम’"],["॰ti","॰ति"]
  ]) {
    assert.equal(sa.articleDevanagari(latin),deva);
    assert.equal(sa.articleDevanagari(latin.normalize("NFD")),deva);
  }
  assert.equal(sa.key("अनु᳠"),sa.key("anù"));
  for (const text of ["codâver","pṛtanā˚́jya","-aveviṣam}","%ṛ%.","ka¯rṇāgocaraḥ -rā -raṃ","अग्नि agni","-"]) {
    assert.equal(sa.articleDevanagari(text),null,text);
  }
});

test("script, entry links, homonyms, suggestions and Entries preserve exact Sanskrit keys",()=>{
  const find = (catalogs,term)=>lookup.selection(catalogs,"sa",term).entries;
  const expected = find(from,"kṛṣṇa");
  assert.deepEqual(expected.map(r=>r.source),["mw","mw","mw","ap90"]);
  assert.deepEqual(find(from,"कृष्ण"),expected);
  assert.deepEqual(find(all,"कृष्ण").slice(0,expected.length),expected);
  assert.ok(find(from,"धर्म").every(r=>r.source==="mw"));
  assert.deepEqual(find(from,"dharmaḥ").map(r=>r.source),["ap90"]);
  const direct = find(all,"धर्म").find(row=>row.source==="md");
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

test("Bopp shared headings and Grassmann accents, supplements and citations retain their identities",async()=>{
  assert.equal(bop.byKey.size,8542);
  assert.equal(gra.byKey.size,11108);
  assert.equal(bop.records.flatMap(row=>row.aliases).length,48);
  assert.deepEqual(lookup.exact(bop,"अर्ध"),lookup.exact(bop,"arddha"));
  // The shared heading and the separate printed cross-reference both match.
  assert.deepEqual(lookup.exact(bop,"dhvraṇ").map(x=>x.ref),["bop:id-4425","bop:id-4449"]);
  assert.deepEqual(lookup.exact(bop,"dhvāne"),[]);
  assert.deepEqual(lookup.exact(bop,"गम्").map(x=>x.homonym),["1","2"]);
  assert.deepEqual(lookup.exact(gra,"akutrā").map(x=>x.ref),["gra:id-25.1"]);
  for (const spelling of ["kṛṣṇá","kṛ́ṣṇa","कृष्ण"]) {
    const result=lookup.selection([bop,gra],"sa",spelling);
    assert.deepEqual(result.entries.map(x=>x.ref),["bop:id-2389","gra:id-2691","gra:id-2692","gra:id-11088"]);
  }
  const alphabet=browser.alphabet([bop,gra],"sa");
  assert.equal(alphabet.rows.filter(r=>r.head==="agni").length,1);
  assert.equal(alphabet.rows[browser.anchor(alphabet,"अग्नि")].head,"agni");
  assert.equal(lookup.suggestions([bop,gra],"अग्नि").filter(w=>w==="अग्नि").length,1);
  for(const [dictionary,term,head] of [[bop,"praeterire","gam"],[gra,"somapflanze","soma"]]) {
    const hits=[];
    for await(const row of search.matches([dictionary],term,asset,[])) if(row) hits.push(row.head);
    assert.ok(hits.includes(head),term);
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
