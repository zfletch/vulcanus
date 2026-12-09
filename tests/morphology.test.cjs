const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const SFST = require("../scripts/sfst");
const {analyze,analyses}=require("../scripts/morphology");
const {indexEdition,exact}=require("../app/lookup");
const root=path.join(__dirname,"..");
const model=name=>new SFST(fs.readFileSync(path.join(root,"sources/latmor",name+".a")));
const asset=name=>JSON.parse(fs.readFileSync(path.join(root,"app/data",name+".js"),"utf8").split("lexiconData=")[1].slice(0,-2));
const quantity=model("latmor-ascii-macron"), citations=asset("models/citations");
const raw=word=>analyze(word,{quantity});
const groups=word=>analyses(raw(word),citations);

test("native analyses retain quantities, constituent parts, raw voice and case",()=>{
  for (const word of ["catto","cattorum"]) {
    const rows=raw(word);assert.ok(rows.length);
    assert.deepEqual([...new Set(rows.flatMap(r=>r.parts.map(p=>p.lemma)))],["cattus"]);
    assert.ok(rows.every(r=>r.raw.startsWith("cattus<N>")));
    assert.deepEqual(groups(word).map(g=>g.citation),["cattus"]);
  }
  assert.ok(groups("malis").some(g=>g.lemma==="mālle" && g.citation==="malo"));
  assert.ok(groups("malum").some(g=>g.lemma==="mālum"));
  assert.ok(groups("armaque").some(g=>g.lemma==="que"));
  assert.deepEqual(raw("ap-prŏpinquo"),raw("appropinquo"));
  assert.deepEqual(raw("unknown stuff"),[]);
  const withoutTable=analyses(raw("malis"),{});
  assert.ok(withoutTable.some(g=>g.lemma==="mālle" && g.citation===g.lemma));
});

test("fixed verb citations distinguish quantity and retain evidence for unresolved lemmas",()=>{
  const table=fs.readFileSync(path.join(root,"sources/latmor/citations.tsv"),"utf8").trimEnd().split("\n").slice(1).map(s=>s.split("\t"));
  assert.equal(table.length,8944);
  assert.deepEqual(Object.fromEntries(table.filter(r=>r[3]).map(r=>[r[0],r[3]])),citations);
  for (const [lemma,head] of Object.entries({conpellere:"compello",conpellāre:"compello",inpedīre:"impedio",vortere:"verto",coenāre:"ceno",neclegere:"neglego",coepisse:"coepio",inquit:"inquam",meminisse:"memini"})) assert.equal(citations[lemma],head,lemma);
  for (const lemma of ["īrī","convehī","īnsipere"]) {
    assert.equal(citations[lemma],undefined);
    const [{citation}]=analyses([{parts:[{lemma,pos:"V",tags:[]}]}],citations);
    assert.equal(citation,lemma);
  }
  assert.ok(!Object.values(citations).includes("meminissei"));
});

test("published SFST generates and analyzes each side of a native relation",()=>{
  const trans=model("latmor");
  assert.ok(trans.analyze("amo").includes("amare<V><pres><ind><active><sg><1>"));
  assert.ok(trans.generate("amare<V><pres><ind><active><sg><1>").includes("amo"));
  assert.ok(quantity.analyze("amo").includes("amāre<V><pres><ind><active><sg><1>"));
});

if (process.env.VULCANUS_MORPH_AUDIT==="1") {
  test("all full native verb lemmas, generated candidates and round trips", t=>{
    t.diagnostic(JSON.stringify(require("../scripts/audit_citations.cjs").audit()));
  });
  test("audit original Chicago headword sample without parser-based article routing",t=>{
    const ls=indexEdition("ls",asset("ls/index")), words=new Set();
    let parsed=0,readings=0,citationsCovered=0;
    for (const {head} of ls.records) {
      const word=head.normalize("NFD").replace(/\p{M}|[- ]/gu,"").replace(/j/g,"i").replace(/J/g,"I");
      if (words.has(word) || !/^[A-Za-z]+$/.test(word)) continue;
      words.add(word);
      const rows=raw(word);
      if (rows.length) parsed++;
      readings+=rows.length;
      for (const g of analyses(rows,citations)) {
        assert.equal(g.citation,(g.pos==="V" && citations[g.lemma]) || g.lemma);
        if (exact(ls,g.citation).length) citationsCovered++;
      }
    }
    assert.equal(words.size,49917);
    t.diagnostic(JSON.stringify({words:words.size,parsed,readings,groupsWithAnExactChicagoHead:citationsCovered}));
  });
}
