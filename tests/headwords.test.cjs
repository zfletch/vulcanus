const assert = require("node:assert/strict");
const test = require("node:test");
const {indexEdition,selection,lookupKey,suggestions} = require("../app/lookup");
const {alphabet,anchor,entries,articleTextRow} = require("../app/headwords");

function catalog(source, rows, subentries = [], properStart) {
  return indexEdition(source,{size:192,blocks:[],rows,subentries,properStart});
}
const chosen = (index,term,id) => index.rows[anchor(index,term,id)]?.head;

test("Greek browse keeps accents and case, grouping canonical Unicode and dictionary copies",() => {
  const middle = catalog("middle",[["ἄγω"],["εἰμί",[],"1"],["εἶμι",[],"2"],["ζάω"],["τίς"],["τις"]]);
  const aut = catalog("aut",[["εἶμι".normalize("NFD"),[],"2"],["εἶμι",[],"3"],["Ἄγω"]]);
  const catalogs = [middle,aut], index = alphabet(catalogs,"grc");
  assert.equal(index.rows.length,7);
  assert.equal(chosen(index,"ei)mi/"),"εἰμί");
  assert.equal(chosen(index,"εἶμι".normalize("NFD")),"εἶμι");
  assert.equal(chosen(index,"εἶμι2","aut-0"),"εἶμι");
  assert.equal(chosen(index,"ἐωω"),"ζάω");
  const missingAccent = {key:middle.keyOf("εἴμι"),word:"εἴμι"};
  assert.equal(chosen(index,"εἴμι"),index.rows.find(r=>index.compare(r,missingAccent)>=0).head);
  assert.deepEqual(entries(catalogs,"grc","εἶμι").map(e=>e.id),["middle-1","middle-2","aut-0","aut-1"]);
  assert.deepEqual(entries(catalogs,"grc","ἄγω").map(e=>e.id),["middle-0","aut-2"]);
  assert.deepEqual(entries([middle],"grc","τις").map(e=>e.head),["τίς","τις"]);
});

test("Greek navigation joins internal hyphens while keeping accents, affix edges and printed articles",()=>{
  const editions=[catalog("lsj",[["ἀβλάβ-εια"],["τί-ς"],["-δε"],["προ-"]]),
    catalog("middle",[["ἀβλάβεια".normalize("NFD")],["τίς"],["τις"]])];
  for(const cats of [editions,[...editions].reverse()]) {
    const index=alphabet(cats,"grc");
    assert.equal(index.rows.length,5);
    for (const term of ["ἀβλάβεια","ἀβλάβ-εια","ἀβλάβ\u2010εια".normalize("NFD"),"a)bla/b-eia"]) {
      assert.equal(chosen(index,term),"ἀβλάβεια");
      assert.ok(suggestions(cats,term).includes("ἀβλάβεια"));
      assert.deepEqual(new Set(entries(cats,"grc",term).map(r=>r.head.normalize("NFC"))),new Set(["ἀβλάβεια","ἀβλάβ-εια"]));
    }
    assert.equal(chosen(index,"unused","lsj-0"),"ἀβλάβεια");
    for (const head of ["τίς","τις","-δε","προ-"]) assert.equal(chosen(index,head),head);
    assert.equal(entries(cats,"grc","δε").length,0);
    for(const catalog of cats) for(const row of catalog.records) {
      assert.deepEqual(articleTextRow(cats,"grc",row),index.rows[anchor(index,row.head)]);
    }
  }
  assert.equal(editions[0].records[0].head,"ἀβλάβ-εια");
  const marks=catalog("lsj",[["ἁβρο-πέδῑλος"],["ἁβροπέδιλος"],["ἄᾰτος"],["ἄᾱτος"],["ἆτος"],["ᾴ-δω"],["δῆθεν "],["δῆθεν"]]);
  const index=alphabet([marks],"grc");
  assert.equal(index.rows.length,5);
  assert.equal(chosen(index,"δῆθεν "),"δῆθεν");
  for(const [printed,display] of [["ἁβρο-πέδῑλος","ἁβροπέδιλος"],["ἄᾰτος","ἄατος"],["ἄᾱτος","ἄατος"],["ἆτος","ἆτος"],["ᾴ-δω","ᾴδω"]]) {
    assert.equal(chosen(index,printed.normalize("NFD")),display);
    assert.equal(articleTextRow([marks],"grc",entries([marks],"grc",printed).find(r=>r.head===printed)).head,display);
  }
  assert.deepEqual(entries([marks],"grc","ἄατος").map(r=>r.head),["ἄᾰτος","ἄᾱτος"]);
});

test("closing Greek punctuation groups labels in both lists while preserving source accent alternatives", () => {
  const lsj = catalog("lsj",[["ἁπαξοί.",["ἀπαξοί","ἁπαξοί"]],["τίς·",["τίς"]],["τις"]]);
  const middle = catalog("middle",[["τίς"],["ἁπαξοί"]]);
  for (const editions of [[lsj,middle],[middle,lsj],[lsj]]) {
    const index = alphabet(editions,"grc");
    assert.deepEqual(new Set(index.rows.map(row=>row.head)),new Set(["ἁπαξοί","ἀπαξοί","τίς","τις"]));
    for (const term of ["ἁπαξοί.","ἁπαξοί","ἀπαξοί","τίς·","τις"]) {
      const displayed = term.replace(/[.·]$/u,"");
      assert.equal(chosen(index,term),displayed);
      assert.deepEqual(entries(editions,"grc",term),entries(editions,"grc",displayed));
    }
    for (const edition of editions) for (const entry of edition.records) {
      assert.deepEqual(articleTextRow(editions,"grc",entry),index.rows[anchor(index,entry.head)]);
    }
  }
});

test("Latin browse groups quantity variants and homographs but preserves case, senses and printed quantities",() => {
  const elem = catalog("elem",[["mandātus",[],"1"],["mandātus",[],"2"],["Mālus"],["mālus"],["mălus"],["moveo"]],[[5,7,["mōtus"]]]);
  const gaff = catalog("gaff",[["mandatus"],["mandătus"]]);
  const catalogs = [elem,gaff], index = alphabet(catalogs,"la");
  assert.equal(index.rows.length,4);
  assert.equal(chosen(index,"mandatus"),"mandātus");
  assert.equal(chosen(index,"mo-tus","elem-5-s7"),"mōtus");
  assert.deepEqual(entries(catalogs,"la","manda\u0304tus").map(e=>e.id),["elem-0","elem-1","gaff-0","gaff-1"]);
  assert.deepEqual(entries(catalogs,"la","mălus").map(e=>e.id),["elem-2","elem-3","elem-4"]);
  assert.deepEqual(entries(catalogs,"la","Mālus").map(e=>e.id),["elem-2","elem-3","elem-4"]);
  const mixed = catalog("elem",[["mōtus",[],"1"],["mōtus",[],"2"],["moveō"]],[[2,7,["mōtus"]]]);
  assert.deepEqual(entries([mixed],"la","motus").map(e=>e.id),["elem-0","elem-1","elem-2-s7"]);
  assert.equal(chosen(alphabet([mixed],"la"),"motus","elem-2-s7"),"mōtus");
});

test("both English lists group equivalent displayed words, respect proper names and clamp insertion points",() => {
  for (const [lang,sources] of [["en",["ra","sh"]],["en-grc",["wood","wiki"]]]) {
    const catalogs = [catalog(sources[0],[["GRANT"],["RIVER"],["STONE"],["STONE"],["Stone"]],[],4),
      catalog(sources[1],[["grant"],["river"],["stone"]])];
    const index = alphabet(catalogs,lang);
    assert.equal(index.rows.length,3);
    assert.equal(chosen(index,"river"),"river");
    assert.equal(chosen(index,"s’able").toLowerCase(),"stone");
    assert.equal(entries(catalogs,lang,"stone").length,4);
    assert.deepEqual(entries(catalogs,lang,"Stone").map(e=>e.id),[sources[0]+"-2",sources[0]+"-3",sources[0]+"-4",sources[1]+"-2"]);
    assert.equal(anchor(index,"aardvark"),0);
    assert.equal(anchor(index,"zzzz"),2);
  }
  assert.equal(anchor(alphabet([],"grc"),"λόγος"),-1);
});

test("selection is the union of the same per-source exact sets through all orthographic spellings",()=>{
  for (const [lang,source,other,words] of [
    ["grc","middle","aut",["ᾄδω","ΑΔΩ","ἀίδω".replace("ί",""),"a)/|dw","ᾄδω".normalize("NFD")]],
    ["la","elem","gaff",["Jū-vĕnis","iuuenis","JUVENIS"]],
    ["en","sh","ra",["GOOD-FOR-NOTHING","goodfornothing"]],
    ["en-grc","wood","wiki",["Œuvre","oeuvre"]]
  ]) {
    const [a,b]=[source,other].map(id=>indexEdition(id,{rows:[[words[0]],[words[1]]],refs:["A","B"]}));
    for (const term of words) {
      assert.equal(lookupKey(lang,term),lookupKey(lang,words[0]));
      const read=cats=>selection(cats,lang,"unrelated",term).entries.map(r=>r.id);
      assert.deepEqual(read([a,b]),[...read([a]),...read([b])]);
      assert.equal(read([a,b]).length,4);
    }
    assert.equal(selection([a],lang,"missing").entries.length,0);
    assert.equal(selection([a],lang,"missing",undefined,source+":A").entries[0].id,source+"-0");
    assert.ok(selection([b],lang,words[0],undefined,source+":A").unavailable);
    assert.ok(selection([a],lang,words[0],undefined,source+"-0").unavailable);
  }
});
test("article-text records resolve to the same displayed row as the enabled alphabet",()=>{
  for (const [lang,records] of [
    ["la",[["ls","ăb-ălĭēno"],["elem","abalieno"],["gaff","vĕrsus"],["elem","uersus"]]],
    ["grc",[["middle","τίς"],["aut","τις"],["lsj","τίς".normalize("NFD")]]],
    ["en",[["ra","STONE-PIT"],["sh","stonepit"]]],
    ["en-grc",[["wood","Earth"],["wiki","Earth"]]]
  ]) {
    const sources=records.map(([source,head])=>catalog(source,[[head]]));
    for (const cats of [sources,[...sources].reverse()]) {
      const index=alphabet(cats,lang);
      for (const c of cats) {
        const hit=c.records[0],row=articleTextRow(cats,lang,hit);
        assert.deepEqual(row,index.rows[anchor(index,hit.head)]);
      }
    }
  }
});

test("Latin display uses i for j across edition orders without changing printed heads",()=>{
  const a=catalog("elem",[["iūcundē"],["iūcundus"]]), b=catalog("gaff",[["jūcundē"],["jūcundus"]]);
  for (const cats of [[a,b],[b,a],[b]]) {
    assert.deepEqual(suggestions(cats,"juc"),["iucunde","iucundus"]);
    assert.deepEqual(alphabet(cats,"la").rows.map(r=>r.head),["iūcundē","iūcundus"]);
    assert.equal(selection(cats,"la","iucundus").entries.length,cats.length);
  }
  assert.equal(b.records[0].head,"jūcundē");
});
