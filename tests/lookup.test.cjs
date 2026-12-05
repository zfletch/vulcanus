const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {indexEdition, exact, related, suggestions, entriesForLookup} = require("../app/lookup");

function catalog(code) {
  const file = path.join(__dirname, "..", "app", "data", code, "index.js");
  const asset = fs.readFileSync(file,"utf8");
  const json = asset.slice("document.currentScript.lexiconData=".length, -2);
  return indexEdition(code, JSON.parse(json));
}
const ls = catalog("ls"), ra = catalog("ra"), sh = catalog("sh"), si = catalog("si");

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
    ["H","Hydrogen"],["atom","Atom(e)"],["Confederation","Union"]]) {
    assert.ok(exact(wiki,q).some(r=>r.head === head),q);
  }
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
  for (const query of ["earthq","earthq-","EARTHQUAKE"]) {
    assert.deepEqual(suggestions([ra,sh,si],query),["earthquake"]);
    assert.deepEqual(suggestions([si,sh,ra],query),["earthquake"]);
  }
  assert.equal(suggestions([ra],"abbrevia")[0],"abbreviate");
  assert.equal(suggestions([ra,sh,si],"aaron")[0],"Aaron");
  assert.equal(suggestions([ra],"Greek")[0],"Greek");
  assert.equal(suggestions([ra],"air-pump")[0],"air-pump");
  assert.equal(suggestions([sh],"cab")[0],"cab");
  assert.ok(suggestions([ra,si],"bay").includes("(bay)"));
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
  assert.deepEqual(suggestions(both,"ma\u0304lus"),["mālus"]);

  const prefixes = indexEdition("elem",{rows:[["rōsa"],["rŏsa"],["rosa"],["rōsārium"]],size:192});
  assert.deepEqual(suggestions([prefixes],"ros",2),["rosa","rosarium"]);
});

test("standalone headwords open together and embedded senses remain individually addressable", () => {
  const direct = exact(ls,"motus");
  const standalone = direct.filter(e => e.sense === undefined);
  const embedded = direct.find(e => e.sense !== undefined);
  assert.deepEqual(standalone.map(e => e.homonym),["1","2"]);
  assert.equal(ls.records[embedded.ordinal].head,"mŏvĕo");
  const linked = exact(ls,"moveo");
  assert.deepEqual(entriesForLookup(direct,linked),standalone);
  for (const entry of [...direct,...linked]) {
    assert.deepEqual(entriesForLookup(direct,linked,entry.id),[entry]);
  }
  const onlyEmbedded = exact(ls,"Aetolius");
  assert.ok(onlyEmbedded.length && onlyEmbedded.every(e => e.sense !== undefined));
  assert.deepEqual(entriesForLookup(onlyEmbedded,[]),onlyEmbedded);
  assert.deepEqual(entriesForLookup([],linked.concat(linked)),linked);
  assert.deepEqual(entriesForLookup(direct,linked,"stale-entry"),standalone);
  assert.deepEqual(entriesForLookup([],[]),[]);
});

test("Smith & Hall preserves homographs and lookup aliases", () => {
  assert.equal(sh.records.length,28867);
  assert.equal(sh.byKey.size,26867);
  for (const head of ["cabal","doubt","grant","good-for-nothing"]) {
    assert.deepEqual(exact(sh,head).map(row => row.head.toLowerCase()),[head,head],head);
  }
  assert.equal(exact(sh,"captainship")[0].head,"captaincy");
  assert.equal(exact(sh,"abandoning")[0].head,"abandonment");
  assert.deepEqual(exact(sh,"THROW BACK").map(row => row.head),["throw back"]);
  assert.ok(exact(sh,"earthquake").length);
});

test("Smith & Hall searches both PULL UP entries and the printed alternative headings", () => {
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
    assert.deepEqual(exact(sh,head).map(row => row.head.toLowerCase()),Array(count).fill(head),head);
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
  assert.ok(exact(ls,"mālus").every(r=>r.head!=="mălus"));
  assert.ok(exact(ls,"ius").every(r=>["jūs","jus","ius","iūs"].includes(r.head)));
  const subentry = exact(ls,"Aetolius").find(r=>r.sense!==undefined);
  assert.ok(subentry);
  assert.equal(ls.byId.get(subentry.id).head,subentry.head);
  assert.equal(ls.records[subentry.ordinal].head,"Aetōlĭa");
});
