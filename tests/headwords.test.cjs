const assert = require("node:assert/strict");
const test = require("node:test");
const {indexEdition} = require("../app/lookup");
const {alphabet, anchor} = require("../app/headwords");

function catalog(source, rows, subentries = []) {
  return indexEdition(source,{size:192,blocks:[],rows,subentries});
}
const chosen = (index,term,id) => index.rows[anchor(index,term,id)]?.entry;

test("Greek alphabetical anchors distinguish accents, Beta Code, homographs and dictionary copies",() => {
  const middle = catalog("middle",[["ἄγω"],["εἰμί",[],"1"],["εἶμι",[],"2"],["ζάω"]]);
  const aut = catalog("aut",[["εἶμι",[],"2"]]);
  const index = alphabet([middle,aut],"grc");
  assert.equal(chosen(index,"ειμι").head.normalize("NFD").replace(/\p{M}/gu,""),"ειμι");
  assert.equal(chosen(index,"ei)mi/").head,"εἰμί");
  assert.equal(chosen(index,"εἶμι").head,"εἶμι");
  assert.equal(chosen(index,"εἶμι2","aut-0").id,"aut-0");
  assert.equal(chosen(index,"ἐωω").head,"ζάω");
  assert.equal(chosen(alphabet([middle],"grc"),"εἶμι","aut-0").source,"middle");
});

test("Latin browser preserves quantities, joined spellings and embedded sense identities",() => {
  const elem = catalog("elem",[["mālus"],["mălus"],["moveo"]],[[2,7,["mōtus"]]]);
  const index = alphabet([elem],"la");
  assert.equal(chosen(index,"ma\u0304lus").head,"mālus");
  assert.equal(chosen(index,"mălus").head,"mălus");
  assert.equal(chosen(index,"mo-tus","elem-2-s7").sense,7);
  assert.equal(chosen(index,"maluz").head,"mōtus");
});

test("both English directions preserve source records and use the next alphabetical position on misses",() => {
  for (const [lang,sources] of [["en",["ra","sh"]],["en-grc",["wood","wiki"]]]) {
    const catalogs = sources.map(s=>catalog(s,[["Grant"],["River"],["Stone"],["Stone"]]));
    const index = alphabet(catalogs,lang);
    assert.equal(index.rows.length,8);
    assert.equal(chosen(index,"RÍVER",sources[1]+"-1").id,sources[1]+"-1");
    assert.equal(chosen(index,"s’able").head,"Stone");
    assert.equal(chosen(index,"stone",sources[0]+"-3").ordinal,3);
    assert.equal(anchor(index,"aardvark"),0);
    assert.equal(anchor(index,"zzzz"),7);
  }
  assert.equal(anchor(alphabet([],"grc"),"λόγος"),-1);
});
