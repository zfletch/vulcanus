const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const Greek = require("../app/greek");
const {indexEdition, exact, related, suggestions} = require("../app/lookup");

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
    assert.ok(exact(edition,"εἰμί").every(e => e.head === "εἰμί"));
    assert.ok(exact(edition,"εἶμι").every(e => e.head === "εἶμι"));
    assert.ok(exact(edition,"ειμι").length >= 2);
    assert.ok(exact(edition,"εἰμί").length && exact(edition,"εἶμι").length);
    assert.ok(related(edition,"μῆν").some(e => e.head === "μῆνις"));
  }
  assert.equal(exact(aut,"Ἀχιλλεύς")[0].head,"Ἀχιλεύς");
  assert.equal(exact(aut,"εἶμι2")[0].homonym,"2");
  assert.deepEqual(exact(lsj,"λογ-άδην"),exact(lsj,"λογάδην"));
  assert.ok(exact(lsj,"λογάδην").some(e => e.head === "λογάδην" && e.printedHead === "λογ-άδην"));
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
  assert.deepEqual(suggestions([aut],"εἶμι2"),["εἶμι2"]);
});

test("the packaged Morpheus engine analyzes inflection, ambiguity, dialect and unknown words", async () => {
  const analyze = await Greek.createAnalyzer(asset("morpheus/engine"),asset("morpheus/stems"));
  const verb = analyze("ἔλυσα");
  assert.ok(verb.rows.some(r => r.lemma === "λύω" && /aorist.*indicative.*active.*first person.*singular/.test(r.features)));
  assert.match(verb.raw,/lu\/w/);
  assert.deepEqual(analyze("e)/lusa"),verb);
  assert.deepEqual(analyze("ἔ-λυσα"),verb);
  for (const spelling of ["έλυσα","ΕΛΥΣΑ"]) {
    assert.ok(analyze(spelling).rows.some(r => r.lemma === "λύω" && r.features.includes("aorist")));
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

test("Pages verifies the upstream Greek files and analyzes the same inflected form", async t => {
  const {createHash} = require("node:crypto");
  const {gunzipSync} = require("node:zlib");
  const packed = asset("morpheus/stems");
  const digest = createHash("sha256").update(gunzipSync(Buffer.from(packed.gzip,"base64"))).digest("hex");
  const stems = {files:packed.files, baseURL:"https://upstream.example/", sha256:digest};
  const directory = path.join(__dirname,"../sources/morpheus/stemlib");
  let corrupt = true;
  t.mock.method(globalThis,"fetch",async url => {
    assert.equal(url.origin,"https://upstream.example");
    const name = url.pathname.slice(1);
    const data = fs.readFileSync(path.join(directory,name));
    if (corrupt && name === packed.files[0][0]) data[0] ^= 1;
    return new Response(data);
  });
  const engine = asset("morpheus/engine");
  await assert.rejects(Greek.createAnalyzer(engine,stems),/checksum mismatch/);
  corrupt = false;
  const analyze = await Greek.createAnalyzer(engine,stems);
  assert.ok(analyze("μῆνιν").rows.some(r => r.lemma === "μῆνις" && r.features.includes("accusative")));
});
