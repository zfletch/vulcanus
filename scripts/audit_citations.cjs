// Reproduce the native inventory and candidate column independently of the dictionaries.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const SFST = require("./sfst");
const {unmarked} = require("../app/orthography");
const directory = path.join(__dirname,"../sources/latmor");
const model = file => new SFST(fs.readFileSync(path.join(directory,file+".a")));

function reachable(seeds, predecessors) {
  const found = new Uint8Array(predecessors.length), work = [...seeds];
  for (const node of seeds) found[node] = 1;
  for (let i=0; i<work.length; i++) {
    for (const node of predecessors[work[i]]) {
      if (!found[node]) { found[node]=1; work.push(node); }
    }
  }
  return found;
}

function verbLemmas(fst, tape) {
  const reverse = Array.from(fst.start,()=>[]), prefix = Array.from(fst.start,()=>[]), verbs = [];
  const literal = symbol => !symbol.startsWith("<") || ["<CAP>","<UC>"].includes(symbol);
  for (let node=0; node<fst.start.length; node++) {
    for (let i=fst.start[node]; i<fst.start[node]+fst.degree[node]; i++) {
      const target=fst.destination[i], symbol=fst.symbols[tape[i]];
      reverse[target].push(node);
      if (literal(symbol)) prefix[target].push(node);
      if (symbol === "<V>") verbs.push([node,target]);
    }
  }
  const finals = Array.from(fst.final.keys()).filter(n=>fst.final[n]);
  const live = reachable(finals,reverse);
  const beforeVerb = reachable(verbs.filter(([,n])=>live[n]).map(([n])=>n),prefix);
  const lemmas=new Set(), visited=new Set(), queue=[[0,""]];
  for (let j=0; j<queue.length; j++) {
    const [node,word]=queue[j], state=node+"|"+word;
    if (visited.has(state)) continue;
    visited.add(state);
    assert.ok(word.length < 120,"Unexpected productive lemma cycle");
    for (let i=fst.start[node]; i<fst.start[node]+fst.degree[node]; i++) {
      const target=fst.destination[i], symbol=fst.symbols[tape[i]];
      if (symbol === "<V>" && live[target]) lemmas.add(word);
      else if (literal(symbol) && beforeVerb[target]) queue.push([target,word+(symbol.startsWith("<") ? "" : symbol)]);
    }
  }
  return lemmas;
}

const paradigms = [
  ["present1",["<pres><ind><active><sg><1>","<pres><ind><deponens><sg><1>"]],
  ["perfect1",["<perf><ind><active><sg><1>"]],
  ["present3",["<pres><ind><active><sg><3>","<pres><ind><deponens><sg><3>","<pres><ind><passive><sg><3>"]]
];

function audit() {
  const quantity=model("latmor-ascii-macron"), lemmas=verbLemmas(quantity,quantity.lower);
  const plain=new Set([...lemmas].map(word=>unmarked(word).toLowerCase()));
  for (const [name,tape] of [["latmor","lower"],["latmor-gen","upper"]]) {
    const other=model(name);
    assert.deepEqual(verbLemmas(other,other[tape]),plain);
  }
  const rows=fs.readFileSync(path.join(directory,"citations.tsv"),"utf8").trimEnd().split("\n").slice(1);
  assert.equal(lemmas.size,8944); assert.equal(plain.size,8842);
  const totals={native:0,reviewed:0,unresolved:0}, classes={present1:0,perfect1:0,present3:0};
  let roundTrips=0;
  for (const row of rows) {
    const [lemma,paradigm,recorded,citation,decision,evidence]=row.split("\t");
    assert.ok(lemmas.delete(lemma),lemma);
    assert.ok(Object.hasOwn(totals,decision) && evidence,lemma);
    assert.equal(Boolean(citation),decision!=="unresolved");
    totals[decision]++;
    let verified=false;
    for (const [kind,tags] of paradigms) {
      const forms=new Set();
      for (const tag of tags) {
        const reading=lemma+"<V>"+tag;
        for (const form of quantity.generate(reading)) {
          assert.ok(quantity.analyze(form).includes(reading),reading+" "+form);
          forms.add(form); roundTrips++;
        }
      }
      if (!forms.size) continue;
      assert.equal(kind,paradigm,lemma); assert.equal([...forms].sort().join("|"),recorded,lemma);
      if (decision==="native") assert.ok(forms.has(citation),lemma);
      classes[kind]++; verified=true; break;
    }
    assert.ok(verified,lemma);
  }
  assert.equal(lemmas.size,0);
  assert.deepEqual(classes,{present1:8897,perfect1:7,present3:40});
  return {quantityLemmas:rows.length,unmarkedLemmas:plain.size,roundTrips,classes,totals};
}

if (require.main===module) console.log(audit());
module.exports={audit};
