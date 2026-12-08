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

test("implicit and explicit analyses share one reader state while exact and single-article links retain their scope",() => {
  const [verb1,verb2,noun,other] = ["ls-1","elem-1","ls-2","ls-3"].map(id=>({id}));
  const verb = {key:"v",entries:[verb1,verb2]}, n = {key:"n",entries:[noun]}, empty = {key:"empty",entries:[]};
  const resolve = (direct,requested,key,browse) => readingSelection([verb,n,empty],direct,requested,key,browse);
  assert.deepEqual(resolve([]),resolve([],null,"v"));
  assert.deepEqual(resolve([]),{active:verb,entries:[verb1,verb2]});
  assert.deepEqual(resolve([noun,other]),{active:undefined,entries:[noun,other]});
  assert.deepEqual(resolve([],verb1),{active:undefined,entries:[verb1]});
  assert.deepEqual(resolve([],noun),{active:n,entries:[noun]});
  assert.deepEqual(resolve([noun],null,"empty"),{active:empty,entries:[]});
  assert.deepEqual(resolve([],null,null,[noun,other]),{active:undefined,entries:[noun,other]});
});
