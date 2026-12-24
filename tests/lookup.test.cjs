const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {indexEdition, exact, related, suggestions, selection} = require("../app/lookup");

function catalog(code) {
  const file = path.join(__dirname, "..", "app", "data", code, "index.js");
  const asset = fs.readFileSync(file,"utf8");
  const json = asset.slice("document.currentScript.lexiconData=".length, -2);
  return indexEdition(code, JSON.parse(json));
}
const ls = catalog("ls"), ra = catalog("ra"), sh = catalog("sh"), si = catalog("si");

test("Wiktionary indexes only lexical Greek and Sanskrit records using each direction’s keys", () => {
  const greek = catalog("wiktgrc"), sanskrit = catalog("wiktsa");
  assert.equal(greek.lang,"grc");
  assert.equal(sanskrit.lang,"sa");
  assert.equal(greek.byRef.size,22701);
  assert.equal(sanskrit.byRef.size,13025);
  // The ano teleia itself is a Wiktionary article, not an empty heading.
  for (const symbol of ["·","·"]) {
    assert.deepEqual(exact(greek,symbol).map(row=>row.head),["·"]);
    assert.deepEqual(suggestions([greek],symbol,1),["·"]);
  }
  assert.deepEqual(exact(greek,"lo/gos").map(row=>row.head),["λόγος"]);
  assert.deepEqual(exact(greek,"λογος"),exact(greek,"λόγος".normalize("NFD")));
  assert.deepEqual(exact(greek,"ἀνδρός").map(row=>row.head),["Ἄνδρος"]);
  for (const q of ["λόγους","ἔλυσα","μῆνιν","ἄνδρα"]) assert.deepEqual(exact(greek,q),[]);
  for (const q of ["ἔρρωσο","κράτιστος","κύων"]) assert.ok(exact(greek,q).length);
  for (const q of ["agnim","अग्निः","गच्छामि","देवः"]) assert.deepEqual(exact(sanskrit,q),[]);
  const entries = exact(sanskrit,"अग्नि");
  assert.equal(entries.length,2);
  assert.deepEqual(exact(sanskrit,"agní"),entries);
  assert.deepEqual(suggestions([sanskrit],"अग्नि",1),["अग्नि"]);
  assert.deepEqual(suggestions([sanskrit],"agni",1),["agni"]);
  assert.equal(exact(sanskrit,"gam")[0].head,"गम्");
  const mw = catalog("mw");
  assert.deepEqual(selection([mw,sanskrit],"sa","agni").entries,[...exact(mw,"agni"),...entries]);
  const ref = entries[0].ref;
  assert.deepEqual(selection([mw,sanskrit],"sa","agni",null,ref).entries,[entries[0]]);
  assert.ok(selection([mw],"sa","agni",null,ref).unavailable);
});

test("Latin Wiktionary keeps lexical homographs and excludes form-only records", () => {
  const w = catalog("wikt");
  assert.equal(w.lang,"la");
  assert.equal(w.byRef.size,59821);
  assert.deepEqual(exact(w,"AMO").map(r=>r.head),["amō","amō"]);
  assert.deepEqual(exact(w,"malum").map(r=>r.head),["malum","malum","mālum"]);
  assert.deepEqual(exact(w,"ciuis"),exact(w,"cīvis"));
  assert.deepEqual(exact(w,"*fagina").map(r=>r.head),["*fāgīna"]);
  assert.deepEqual(exact(w,"fagina").map(r=>r.head),["fāgīna"]);
  assert.equal(exact(w,"amans").length,2);
  for (const word of ["amamus","amābāmus","rosae","malis","fortior","cattorum"]) {
    assert.deepEqual(exact(w,word),[]);
    assert.ok(!suggestions([w],word).includes(word));
  }
  const all = selection([ls,w],"la","amo");
  assert.deepEqual(all.entries,[...exact(ls,"amo"),...exact(w,"amo")]);
  const ref = exact(w,"amo")[1].ref;
  assert.deepEqual(selection([ls,w],"la","amo",null,ref).entries,[exact(w,"amo")[1]]);
  assert.ok(selection([ls],"la","amo",null,ref).unavailable);
});

test("the new editions match printed variants, Greek accents, Latin homonyms and glossary aliases", () => {
  const elem = catalog("elem"), gaff = catalog("gaff"), bailly = catalog("bailly"), wiki = catalog("wiki");
  for (const source of [elem,gaff]) assert.deepEqual(exact(source,"motus").map(r=>r.homonym),["1","2"]);
  assert.ok(exact(bailly,"αυτοβουλος").some(r=>r.head.includes("ϐ")));
  for (const code of ["middle","ubs","cun","bailly"]) {
    const c = code === "bailly" ? bailly : catalog(code);
    assert.ok(exact(c,"lo/gos").length,code);
    assert.ok(suggestions([c],"λογο").length,code);
  }
  const cun = catalog("cun");
  assert.ok(exact(cun,"-δε").some(row => row.head === "-δε"));
  assert.ok(exact(cun,"δέ").every(row => row.head !== "-δε"));
  for (const [q,head] of [["car","Automobile, Car"],["AIDS","Acquired Immune Deficiency Syndrome"],
    ["H","Hydrogen"],["Atom(e)","Atom(e)"],["Confederation","Union"]]) {
    assert.ok(exact(wiki,q).some(r=>r.head === head),q);
  }
  for (const [printed,changed] of [["Ζitterbewegung","Zitterbewegung"],["Ηypercholesterolemia","Hypercholesterolemia"],["Εntgegen-","Entgegen-"],["Αnsatz","Ansatz"],["Α cappella","A cappella"]]) {
    assert.ok(exact(wiki,printed).some(row=>row.head===printed));
    assert.ok(!exact(wiki,changed).some(row=>row.head===printed));
  }
  assert.equal(exact(wiki,"atom").some(r=>r.head==="Atom(e)"),false);
  assert.ok(suggestions([wiki],"comput").includes("computer"));
  assert.ok(suggestions([wiki],"dvd").includes("DVD"));
});

test("English search reaches all three editions, homographs and proper names", () => {
  for (const edition of [ra, sh, si]) assert.ok(exact(edition,"abbreviation").length);
  assert.equal(exact(ra,"river").length,1);
  assert.equal(exact(ra,"bank").length,2);
  assert.equal(exact(ra,"Aaron")[0].head,"Aaron");
  assert.ok(exact(si,"computer").some(record=>record.head==="computer"));
  assert.ok(related(si,"computer").some(record=>record.head==="computer programmer"));
});

test("suggestions merge casing across dictionaries while retaining proper names and distinct spellings", () => {
  for (const query of ["earthq","EARTHQUAKE"]) {
    assert.deepEqual(suggestions([ra,sh,si],query),["earthquake"]);
    assert.deepEqual(suggestions([si,sh,ra],query),["earthquake"]);
  }
  assert.equal(suggestions([ra],"abbrevia")[0],"abbreviate");
  assert.equal(suggestions([ra,sh,si],"aaron")[0],"Aaron");
  assert.equal(suggestions([ra],"Greek")[0],"Greek");
  assert.equal(suggestions([ra],"air-pump")[0],"air-pump");
  assert.equal(suggestions([sh],"cab")[0],"cab");
  assert.ok(exact(si,"bay").every(row=>row.head!=="(bay)"));
  assert.ok(suggestions([ra,si],"bay").includes("bay"));
});

test("Latin suggestions group quantities across editions before the dropdown limit", () => {
  const elem = catalog("elem"), gaff = catalog("gaff");
  for (const editions of [[ls,elem],[elem,ls],[ls],[elem],[ls,elem,gaff]]) {
    assert.deepEqual(suggestions(editions,"precor"),["precor"]);
    assert.ok(suggestions(editions,"preco").includes("precor"));
  }
  const both = [ls,elem];
  assert.deepEqual(both.flatMap(c => exact(c,"precor")).map(r => r.head),["prĕcor","precor"]);
  assert.deepEqual(suggestions(both,"malus"),["malus"]);
  assert.deepEqual(suggestions(both,"ma\u0304lus"),["malus"]);

  const prefixes = indexEdition("elem",{rows:[["rōsa"],["rŏsa"],["rosa"],["rōsārium"]],size:192});
  assert.deepEqual(suggestions([prefixes],"ros",2),["rosa","rosarium"]);
});

test("standalone headwords open together and embedded senses remain individually addressable", () => {
  const direct = exact(ls,"motus");
  const standalone = direct.filter(e => e.sense === undefined);
  const embedded = direct.find(e => e.sense !== undefined);
  assert.deepEqual(standalone.map(e => e.homonym),["1","2"]);
  assert.equal(ls.records[embedded.ordinal].head,"mŏvĕo");
  assert.deepEqual(selection([ls],"la","motus").entries,direct);
  for (const entry of [...direct,...exact(ls,"moveo")]) {
    assert.deepEqual(selection([ls],"la","motus",undefined,entry.ref).entries,[entry]);
  }
  assert.ok(selection([ls],"la","motus",undefined,"ls:missing").unavailable);
  assert.deepEqual(selection([],"la","motus",undefined,embedded.ref).entries,[]);
});

test("Smith & Hall preserves homographs and lookup aliases", () => {
  assert.equal(sh.records.length,37316);
  assert.equal(sh.byKey.size,43429);
  assert.deepEqual(exact(sh,"cabal").map(r=>r.head),["cabal (subs.)","cabal (v.)"]);
  for (const head of ["doubt","grant"]) {
    assert.deepEqual(exact(sh,head).map(row=>row.head),[head+" (v.)",head+" (subs.)"]);
    assert.deepEqual(exact(sh,head+" (v.)"),[exact(sh,head)[0]]);
  }
  assert.deepEqual(exact(sh,"good-for-nothing").map(r=>r.head),["good-for-nothing","good-for-nothing"]);
  assert.deepEqual(exact(sh,"to grant"),exact(sh,"grant (v.)"));
  assert.equal(exact(sh,"captainship")[0].head,"captaincy");
  assert.equal(exact(sh,"abandoning")[0].head,"abandonment");
  assert.deepEqual(exact(sh,"THROW BACK").map(row => row.head),["throw back"]);
  assert.ok(exact(sh,"earthquake").length);
});

test("Smith & Hall indexes proper names and resolves source record IDs", () => {
  const names = sh.records.filter(r=>r.properName);
  assert.equal(names.length,8451);
  assert.equal(names[0].head,"Aaron");
  assert.equal(suggestions([sh],"aaron")[0],"Aaron");
  assert.deepEqual(exact(sh,"Alasan"),exact(sh,"Alazon, the"));
  assert.deepEqual(exact(sh,"zwickau").map(r=>r.ref),["sh:id-sh1871-proper-754-e257"]);
  const noun = selection([sh],"en","grant",null,"sh:id-sh1871-013315");
  assert.deepEqual(noun.entries,exact(sh,"grant (subs.)"));
  assert.ok(selection([ra],"en","grant",null,"sh:id-sh1871-013314").unavailable);
});

test("Smith & Hall searches both PULL UP entries and the printed alternative headings", () => {
  assert.ok(suggestions([sh],"pull u").includes("pull up"));
  const {alphabet,anchor}=require("../app/headwords");
  const browse=alphabet([sh],"en");
  assert.equal(browse.rows[anchor(browse,"pull up")].head,"pull up");
  for (const [query,heads] of [["pull up",["pull in","pull out"]],["pull out",["pull out"]],
       ["send into",["send in"]],["stone-quarry",["stone-pit"]],["follow up",["follow up"]]]) {
    assert.deepEqual(exact(sh,query).map(record => record.head),heads,query);
  }
});

test("Smith & Hall offers English headwords for numbers and keeps sense labels out of autocomplete", () => {
  for (const digit of "0123456789") {
    assert.deepEqual(exact(sh,digit),[],digit);
    assert.deepEqual(suggestions([sh],digit),[],digit);
  }
  assert.ok(suggestions([ra,sh,si],"6").includes("alarm: set the alarm for 6am"));
  assert.deepEqual(exact(sh,"six").map(row => row.head),["six"]);
  assert.ok(suggestions([sh],"six").includes("six"));
});

test("Roman sense numbers belong under the printed English heads", () => {
  for (const numeral of ["II","IV"]) {
    assert.deepEqual(exact(sh,numeral),[],numeral);
    assert.ok(suggestions([sh],numeral).every(word => !/^(ii|iv)\.?$/i.test(word)),numeral);
  }
  assert.ok(suggestions([sh],"iv").includes("ivy"));
  for (const head of ["ivy","mix"]) assert.deepEqual(exact(sh,head.toUpperCase()).map(row => row.head),[head]);
  for (const [head,count] of [["butcher",2],["butt",2],["case",3]]) {
    const articles = exact(sh,head);
    assert.equal(articles.length,count,head);
    assert.equal(new Set(articles.map(r=>r.ref)).size,count);
    assert.ok(articles.every(r=>r.aliases.includes(head)));
  }
});

test("separate Silva index headwords survive shared page URLs", () => {
  assert.equal(exact(si,"(bay)")[0].head,"(bay)");
  assert.equal(exact(si,"bay")[0].head,"bay");
  assert.ok(exact(si,"elliptic(al)").some(record=>record.head==="elliptic(al)"));
});

test("direct Latin entries retain quantities, homonyms and embedded heads", () => {
  assert.deepEqual(exact(ls,"malo").map(x=>x.head), ["mālo"]);
  for (const head of ["mălus","mālus"]) assert.ok(exact(ls,"malus").some(r=>r.head===head));
  assert.deepEqual(exact(ls,"mālus"),exact(ls,"mălus"));
  assert.ok(exact(ls,"ius").every(r=>["jūs","jus","ius","iūs"].includes(r.head)));
  const subentry = exact(ls,"Aetolius").find(r=>r.sense!==undefined);
  assert.ok(subentry);
  assert.equal(ls.byId.get(subentry.id).head,subentry.head);
  assert.equal(ls.records[subentry.ordinal].head,"Aetōlĭa");
});
