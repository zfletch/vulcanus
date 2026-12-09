const assert = require("node:assert/strict");
const test = require("node:test");
const {indexEdition,readingSelection,greekAnalysisEntries} = require("../app/lookup");
const {alphabet,anchor,entries} = require("../app/headwords");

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
  assert.deepEqual(entries(catalogs,"grc","εἶμι").map(e=>e.id),["middle-2","aut-0","aut-1"]);
  assert.deepEqual(entries(catalogs,"grc","ἄγω").map(e=>e.id),["middle-0"]);
  assert.deepEqual(greekAnalysisEntries(middle,{lemma:"τις",pos:"pronoun"}).map(e=>e.head),["τις"]);
});

test("Latin browse groups quantity variants and homographs but preserves case, senses and printed quantities",() => {
  const elem = catalog("elem",[["mandātus",[],"1"],["mandātus",[],"2"],["Mālus"],["mālus"],["mălus"],["moveo"]],[[5,7,["mōtus"]]]);
  const gaff = catalog("gaff",[["mandatus"],["mandătus"]]);
  const catalogs = [elem,gaff], index = alphabet(catalogs,"la");
  assert.equal(index.rows.length,5);
  assert.equal(chosen(index,"mandatus"),"mandātus");
  assert.equal(chosen(index,"mo-tus","elem-5-s7"),"mōtus");
  assert.deepEqual(entries(catalogs,"la","manda\u0304tus").map(e=>e.id),["elem-0","elem-1","gaff-0","gaff-1"]);
  assert.deepEqual(entries(catalogs,"la","mălus").map(e=>e.id),["elem-3","elem-4"]);
  assert.deepEqual(entries(catalogs,"la","Mālus").map(e=>e.id),["elem-2"]);
  const mixed = catalog("elem",[["mōtus",[],"1"],["mōtus",[],"2"],["moveō"]],[[2,7,["mōtus"]]]);
  assert.deepEqual(entries([mixed],"la","motus").map(e=>e.id),["elem-0","elem-1"]);
  assert.equal(chosen(alphabet([mixed],"la"),"motus","elem-2-s7"),"mōtus");
});

test("both English lists group equivalent displayed words, respect proper names and clamp insertion points",() => {
  for (const [lang,sources] of [["en",["ra","sh"]],["en-grc",["wood","wiki"]]]) {
    const catalogs = [catalog(sources[0],[["GRANT"],["RIVER"],["STONE"],["STONE"],["Stone"]],[],4),
      catalog(sources[1],[["grant"],["river"],["stone"]])];
    const index = alphabet(catalogs,lang);
    assert.equal(index.rows.length,4);
    assert.equal(chosen(index,"river"),"river");
    assert.equal(chosen(index,"s’able").toLowerCase(),"stone");
    assert.equal(entries(catalogs,lang,"stone").length,3);
    assert.deepEqual(entries(catalogs,lang,"Stone").map(e=>e.id),[sources[0]+"-4"]);
    assert.equal(anchor(index,"aardvark"),0);
    assert.equal(anchor(index,"zzzz"),3);
  }
  assert.equal(anchor(alphabet([],"grc"),"λόγος"),-1);
});

test("the selected row accounts for the whole reading, including exact matches and individual articles",() => {
  const [one,two,three] = ["ls-1","elem-1","ls-2"].map(id=>({id}));
  const verb = {key:"v",entries:[one,two]}, noun = {key:"n",entries:[three]}, empty = {key:"empty",entries:[]};
  const groups = [verb,noun,empty];
  const full = {entries:[three,one,two]}, article = {entries:[two]};
  const resolve = (exact,article,key) => readingSelection(groups,exact,article,key);

  assert.deepEqual(resolve(),{choices:groups,active:verb,entries:verb.entries});
  assert.deepEqual(resolve(undefined,undefined,"v"),resolve());
  const matching = {entries:[two,one]};
  assert.deepEqual(resolve(matching),{choices:groups,active:verb,entries:matching.entries});
  assert.deepEqual(resolve(matching,undefined,"v"),resolve(matching));

  const choices = [full,...groups];
  assert.deepEqual(resolve(full),{choices,active:full,entries:full.entries});
  assert.deepEqual(resolve(full,undefined,"n"),{choices,active:noun,entries:noun.entries});
  assert.deepEqual(resolve(full,undefined,"empty"),{choices,active:empty,entries:[]});
  assert.deepEqual(resolve(full,undefined,"unknown"),resolve(full));
  assert.deepEqual(resolve(full,article,"v"),{choices:[article,...choices],active:article,entries:[two]});
  assert.deepEqual(resolve(full,{entries:[three]}),{choices,active:noun,entries:[three]});
  assert.deepEqual(resolve(article,{entries:[two]}),{choices:[article,...groups],active:article,entries:[two]});
});

test("an empty grouped headword keeps its scope and words without analyses have no selection controls",() => {
  const entry = {id:"ls-9"}, linked = {key:"verb",entries:[entry]}, noEntries = {key:"other",entries:[]};
  const grouped = {entries:[]};
  assert.deepEqual(readingSelection([linked,noEntries],grouped),
    {choices:[grouped,linked,noEntries],active:grouped,entries:[]});
  for (const [exact,article,entries] of [[undefined,undefined,[]],[{entries:[entry]},undefined,[entry]],
    [{entries:[entry,{id:"ls-10"}]},{entries:[entry]},[entry]]]) {
    assert.deepEqual(readingSelection([],exact,article),{choices:[],active:undefined,entries});
  }
});
