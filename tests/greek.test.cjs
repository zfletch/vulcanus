const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const Greek = require("../app/greek");
const {indexEdition, exact, related, suggestions, selection, navigationHead} = require("../app/lookup");
const orthography = require("../app/orthography");

function asset(name) {
  const text = fs.readFileSync(path.join(__dirname,"../app/data",name + ".js"),"utf8");
  return JSON.parse(text.slice("document.currentScript.lexiconData=".length,-2));
}
const lsj = indexEdition("lsj",asset("lsj/index"));
const aut = indexEdition("aut",asset("aut/index"));
const wood = indexEdition("wood",asset("wood/index"));

test("Greek headwords support Beta Code, accents, breathings, final sigma and written variants", () => {
  for (const edition of [lsj,aut]) {
    for (const spelling of ["λόγος","λογος","λόγοσ","lo/gos"]) {
      assert.ok(exact(edition,spelling).some(e => e.head === "λόγος"));
    }
    assert.deepEqual(exact(edition,"εἰμί"),exact(edition,"εἶμι"));
    assert.ok(exact(edition,"ειμι").length >= 2);
    assert.ok(related(edition,"μῆν").some(e => e.head === "μῆνις"));
  }
  assert.equal(exact(aut,"Ἀχιλλεύς")[0].head,"Ἀχιλεύς");
  assert.deepEqual(exact(aut,"εἶμι2"),[]);
  assert.deepEqual(exact(lsj,"λογ-άδην"),exact(lsj,"λογάδην"));
  assert.ok(exact(lsj,"λογάδην").some(e => e.head === "λογ-άδην"));
  assert.equal(Greek.unicode(Greek.beta("ᾄδω")), "ᾄδω");
  assert.equal(Greek.beta("Ἄνθρωπος"), "*)/anqrwpos");
});

test("Greek suggestions merge diacritics in Unicode and Beta Code and honor explicit complete spellings", () => {
  const catalogs = [lsj,aut];
  const prefix = suggestions(catalogs,"λογ");
  assert.ok(prefix.includes("λογος"));
  for (const spelling of ["λόγ","λο\u0301γ","lo/g","log"]) {
    assert.deepEqual(suggestions(catalogs,spelling),prefix);
  }
  for (const spelling of ["ειμι","eimi","εϊμι"]) {
    assert.deepEqual(suggestions(catalogs,spelling),["ειμι"]);
  }
  assert.deepEqual(suggestions(catalogs,"εἶμι"),["εἶμι"]);
  assert.deepEqual(suggestions(catalogs,"ei)mi/"),["εἰμί"]);
  assert.deepEqual(suggestions([aut],"εἶμι2"),[]);
});

test("Greek headword punctuation follows same-record evidence across the complete editions", () => {
  const evidence = new Map();
  let separators = 0, withoutBareAlias = 0;
  const literalKey = word => orthography.key("grc",word);
  const printed = word => orthography.joinHeadword(word.trim()).normalize("NFD").replace(/[\u0304\u0306]/gu,"").normalize("NFC");
  for (const source of ["lsj","middle","aut","cun","ubs","bailly"]) {
    for (const [head,aliases] of asset(source+"/index").rows) {
      const forms = [head,...(aliases || [])];
      if (/[··]\s*$/u.test(head)) {
        const bare = head.trimEnd().slice(0,-1);
        separators++;
        if (!aliases?.some(a=>literalKey(a)===literalKey(bare))) withoutBareAlias++;
        assert.equal(orthography.headwordKey("grc",head),literalKey(bare));
      }
      for (const form of forms) {
        const word = form.trimEnd().normalize("NFC");
        if (!/[.,;:!?*†]$/u.test(word)) continue;
        const bare = printed(word.slice(0,-1));
        const paired = forms.some(other=>printed(other)===bare);
        const key = literalKey(word);
        evidence.set(key,paired && evidence.get(key)!==false);
      }
    }
  }
  assert.deepEqual([separators,withoutBareAlias],[4715,15]);
  assert.deepEqual([evidence.size,[...evidence.values()].filter(Boolean).length],[40,25]);
  for (const [word,paired] of evidence) {
    assert.equal(orthography.headwordKey("grc",word),paired ? word.slice(0,-1) : word,word);
  }
});

test("punctuated Greek queries preserve article unions, accent distinctions and marked readings", () => {
  const middle = indexEdition("middle",asset("middle/index"));
  const bailly = indexEdition("bailly",asset("bailly/index"));
  const catalogs = [lsj,middle,aut,bailly];
  const ids = (editions,word) => selection(editions,"grc",word).entries.map(e=>e.id);
  for (const word of ["δενέμωρ","δενέμωρ·","δενέμωρ·","δενέμωρ·".normalize("NFD"),"dene/mwr·"]) {
    assert.deepEqual(ids(catalogs,word),["lsj-24279"]);
    assert.deepEqual(suggestions(catalogs,word),["δενέμωρ"]);
  }
  for (const group of [catalogs,[middle],[bailly],[middle,bailly],[bailly,lsj]]) {
    assert.deepEqual(ids(group,"αἰωρ-έω·"),ids(group,"αἰωρέω"));
    assert.ok(ids(group,"αἰωρέω").length);
  }
  assert.deepEqual(ids(catalogs,"αἰωρ-έω·"),["lsj-2869","middle-970","bailly-10995"]);
  assert.deepEqual(ids(catalogs,"λόγος·"),ids(catalogs,"λόγος"));
  assert.deepEqual(ids([lsj],"μέθλην"),["lsj-66158","lsj-66159"]);
  assert.deepEqual(ids(catalogs,"ποτέρωθι\u037e"),["middle-27184"]);
  assert.deepEqual(ids(catalogs,"ποτέρωθι"),["lsj-86577","bailly-49790"]);
  assert.deepEqual(ids(catalogs,"πός*"),["middle-27146","bailly-55046"]);
  assert.deepEqual(ids(catalogs,"πός"),["lsj-86469","lsj-86470","middle-27146"]);
  assert.deepEqual(ids(catalogs,"Ρ."),["aut-8202"]);
  assert.ok(!ids(catalogs,"Ρ").includes("aut-8202"));
  assert.deepEqual(ids(catalogs,"κᾰρυ-χρ.."),["lsj-53952"]);
  assert.deepEqual(ids(catalogs,"καρυχρ"),[]);
  for (const term of ["δ’","-δε","προ-","ἀνεκλητ[. .]","ἀ·β","λέξις··"]) {
    assert.equal(orthography.headwordSpelling("grc",term),term);
  }
  assert.equal(navigationHead("grc","ἀποσυμβολ . . .·"),"ἀποσυμβολ . . .");
  assert.equal(orthography.headwordKey("la","rosa·"),"rosa·");
  assert.equal(orthography.headwordKey("en","word."),"word.");
  for (const entry of ["lsj:id-n24067","lsj-24279"]) {
    const result = selection(catalogs,"grc","δενέμωρ·",null,entry);
    assert.equal(result.active,"δενέμωρ");
    assert.equal(result.article.head,"δενέμωρ·");
    assert.equal(result.article.id,"lsj-24279");
    assert.equal(selection([middle],"grc","δενέμωρ·",null,entry).unavailable,true);
  }
});

test("the packaged Morpheus engine analyzes inflection, ambiguity, dialect and unknown words", async () => {
  const analyze = await Greek.createAnalyzer(asset("morpheus/engine"),asset("morpheus/stems"));
  const verb = analyze("ἔλυσα");
  assert.ok(verb.rows.some(r => r.lemma === "λύω" && /aorist.*indicative.*active.*first person.*singular/.test(r.features)));
  assert.match(verb.raw,/lu\/w/);
  assert.deepEqual(analyze("e)/lusa"),verb);
  assert.deepEqual(analyze("ἔ-λυσα"),verb);
  for (const spelling of ["έλυσα","ΕΛΥΣΑ"]) {
    assert.deepEqual(analyze(spelling).rows,[],"No inferred breathing is submitted to Morpheus");
  }
  const homer = analyze("μῆνιν").rows;
  assert.ok(homer.some(r => r.lemma === "μῆνις" && /accusative.*singular/.test(r.features)));
  assert.ok(homer.every(r => exact(lsj,r.lemma).length && exact(aut,r.lemma).length));
  const ambiguous = analyze("λόγους").rows;
  assert.ok(ambiguous.some(r => r.lemma === "λόγος" && r.pos === "noun"));
  assert.ok(ambiguous.some(r => r.lemma === "λογόω" && r.pos === "verb" && /Ionic/.test(r.features)));
  assert.ok(analyze("ανθρωποι").rows.some(r => r.lemma === "ἄνθρωπος"));
  assert.deepEqual(analyze("ζζζζζ").rows,[]);
  assert.deepEqual(analyze("two words").rows,[]);
});

test("Woodhouse distinguishes homographs and indexes the proper-name appendix", () => {
  assert.equal(exact(wood,"bank").length,2);
  assert.equal(exact(wood,"Abdera")[0].head,"Abdera");
  assert.equal(exact(wood,"river")[0].head,"River");
  assert.ok(related(wood,"bank").length);
  for (const [word,label] of [["riv","river"],["abando","abandon"],["attic","attic"],["Abdera","Abdera"],["January","January"],["I","I"]]) {
    assert.ok(suggestions([wood],word).includes(label));
  }
});

test("the bundled Perseids data is byte-for-byte the pinned runtime subset and never fetches", async t => {
  const {createHash} = require("node:crypto");
  const {gunzipSync} = require("node:zlib");
  const packed = asset("morpheus/stems");
  const directory = path.join(__dirname,"../sources/morpheus/stemlib");
  const manifest = JSON.parse(fs.readFileSync(path.join(directory,"stemlib-manifest.json"),"utf8"));
  assert.equal(manifest.dataset,"perseids");
  assert.equal(manifest.revision,"ab6898ffed335fc6169fa02c9940657a9b5a78e0");
  assert.equal(manifest.files.length,158);
  assert.deepEqual(Object.keys(packed).sort(),["files","gzip"]);
  assert.deepEqual(packed.files,manifest.files.map(({path,size})=>[path,size]));
  const originals = manifest.files.map(({path:name,size,sha256})=>{
    const data = fs.readFileSync(path.join(directory,name));
    assert.equal(data.length,size,name);
    assert.equal(createHash("sha256").update(data).digest("hex"),sha256,name);
    return data;
  });
  assert.deepEqual(gunzipSync(Buffer.from(packed.gzip,"base64")),Buffer.concat(originals));
  t.mock.method(globalThis,"fetch",()=>{throw new Error("Unexpected network request");});
  const engine = asset("morpheus/engine");
  const analyze = await Greek.createAnalyzer(engine,packed);
  assert.ok(analyze("μῆνιν").rows.some(r => r.lemma === "μῆνις" && r.features.includes("accusative")));
  // Preserve the extra Perseids reading rather than manufacturing Alpheios-equivalent results.
  assert.ok(analyze("ἔλυσα").rows.some(r => r.lemma === "ἐλύω" && r.features.includes("Homeric / Ionic")));
  await assert.rejects(Greek.createAnalyzer(engine,{files:packed.files}),/must be bundled/);
  await assert.rejects(Greek.createAnalyzer(engine,{...packed,gzip:"AAA="}));
});
