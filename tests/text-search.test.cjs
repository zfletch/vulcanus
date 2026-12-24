const test=require("node:test"),assert=require("node:assert/strict");
const {gzipSync}=require("node:zlib");
const textSearch=require("../app/text-search"),{indexEdition}=require("../app/lookup");
const encode=x=>gzipSync(JSON.stringify(x)).toString("base64");
const asset=name=>JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname,"../app/data",name+".js"),"utf8").slice(35,-2));

test("substring filters verify the entire text, skip exact heads, deduplicate and stop on a superseded query",async()=>{
  const text="abcdef", grams=["abcd","cdef","bcde"], data=new Map(), slots=Array.from({length:textSearch.shardCount},(_,i)=>"s"+i);
  for (const gram of grams) {
    const name=slots[textSearch.shard(gram)], values=data.get(name)||{};
    values[gram]=[0];data.set(name,values);
  }
  data.set("body",["abcd cdef bcde","abcdef","abcdef","has abcdef here","abcdef"]);
  const c=indexEdition("elem",{rows:[["false-positive"],["skip"],["iūs"],["jūs"],["last"]],search:{filters:slots,chunks:[[0,"body"]]}});
  const load=async path=>encode(data.get(path.split("/")[1]));
  const collect=async(gen)=>{const rows=[];for await(const row of gen) if(row)rows.push(row.head);return rows;};
  assert.deepEqual(await collect(textSearch.matches([c],text,load,[c.keyOf("skip")])),["iūs","last"]);
  assert.deepEqual(await collect(textSearch.matches([c],text,()=>{throw Error("stale");},[],()=>false)),[]);
  assert.equal(textSearch.query("la","--ā--"),"");assert.equal(textSearch.query("grc","ᾄδω"),"");
  assert.equal(textSearch.query("la","Jū-Vĕnis"),"iuuenis");
  assert.equal(textSearch.query("grc","that"),"that");
});
test("Greek article-text rows group joined spellings and preserve accent distinctions",async()=>{
  const text="harm",filters=Array.from({length:textSearch.shardCount},()=>"filter");
  const c=indexEdition("lsj",{rows:[["ἀβλάβ-εια"],["ἀβλάβεια".normalize("NFD")],["τί-ς"],["τις"],["τίς"],["τῐς"]],
    search:{filters,chunks:[[0,"body"]]}});
  const load=async name=>name.endsWith("filter") ? encode({harm:[0]}) : encode(Array(6).fill(text));
  async function heads(exactKeys) {
    const result=[];
    for await(const row of textSearch.matches([c],text,load,exactKeys)) if(row) result.push(row.head);
    return result;
  }
  assert.deepEqual(await heads([]),["ἀβλάβ-εια","τί-ς","τις"]);
  assert.deepEqual(await heads([c.keyOf("τίς")]),["ἀβλάβ-εια"]);
});

test("Greek article text searches retain literal punctuation and link to the clean headword",async()=>{
  const {articleTextRow}=require("../app/headwords");
  const c=indexEdition("lsj",asset("lsj/index"));
  const listed=async term=>{
    const query=textSearch.query("grc",term),rows=[];
    for await(const entry of textSearch.matches([c],query,async name=>asset(name),[])) {
      if(entry && entry.id==="lsj-24279") rows.push(articleTextRow([c],"grc",entry).head);
    }
    return rows;
  };
  assert.equal(textSearch.query("grc","κροκόδειλος·"),"κροκοδειλοσ·");
  assert.deepEqual(await listed("κροκόδειλος,"),["δενέμωρ"]);
  assert.deepEqual(await listed("κροκόδειλος·"),[]);
  assert.deepEqual(await listed("Δένθις·"),["δενέμωρ"]);
});

test("Greek and Sanskrit Wiktionary Matches use definitions but exclude inflection cells and etymologies",async()=>{
  for (const [id,head,visible,hidden] of [
    ["wiktgrc","λόγος","that which is said",["Proto-Hellenic","λόγοις","Pronunciation","Second declension of ὁ λόγος"]],
    ["wiktsa","अग्नि","sacrificial fire",["Proto-Indo-Aryan","agníbhyām","Declension"]]
  ]) {
    const catalog=indexEdition(id,asset(id+"/index"));
    async function found(term) {
      const query=textSearch.query(catalog.lang,term);
      for await(const row of textSearch.matches([catalog],query,async path=>asset(path),[])) {
        if(row?.head===head) return true;
      }
      return false;
    }
    assert.ok(await found(visible));
    // The printed heading of λόγος itself says “second declension”.
    if (id==="wiktgrc") assert.ok(await found("second declension"));
    for(const term of hidden) assert.equal(await found(term),false,term);
  }
});

test("Wiktionary Matches indexes definitions and excludes all disclosure content",async()=>{
  const c=indexEdition("wikt",asset("wikt/index"));
  async function found(term,head){
    for await(const e of textSearch.matches([c],textSearch.query("la",term),async name=>asset(name),[])){
      if(e?.head===head) return true;
    }
    return false;
  }
  assert.ok(await found("a dog, a hound","canis"));
  for (const term of ["earlier canēs","Italianate Ecclesiastical","canārius","Sardinian","Alternative forms"]) {
    assert.equal(await found(term,"canis"),false,term);
  }
  assert.equal(await found("amābāmus","amō"),false);
});

test("a real full-text result occurs in the recorded visible article and headword links round-trip",async()=>{
  const c=indexEdition("wiki",asset("wiki/index"));
  const found=[];
  for await(const e of textSearch.matches([c],"hydrogen",async name=>asset(name),[])) {
    if (e) found.push(e);
  }
  assert.ok(found.some(e=>e.head==="Hydrogen"));
  for (const e of found) {
    const article=asset("wiki/"+c.blocks[Math.floor(e.ordinal/c.blockSize)])[e.ordinal%c.blockSize];
    assert.match(article.head+" "+article.html.replace(/<[^>]+>/g,""),/hydrogen/i);
    assert.ok(c.byKey.get(c.keyOf(e.head)).includes(e));
  }
});
