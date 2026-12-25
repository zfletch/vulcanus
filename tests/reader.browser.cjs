// Optional integration suite. Run with playwright-core and its Chromium and WebKit browsers installed.
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const {chromium, webkit, devices} = require("playwright-core");
const {revision,checkWebfonts} = require("./webfonts.cjs");

const root = path.resolve(__dirname,"..");
const prefix = "/vulcanus/";
const buildMeta = 'meta[name="vulcanus-release"]';
const types = {".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".woff2":"font/woff2", ".png":"image/png",
  ".svg":"image/svg+xml", ".json":"application/json", ".webmanifest":"application/manifest+json"};

async function fixture() {
  const shipped = JSON.parse(await fs.readFile(path.join(root,"app/release.json"),"utf8")).version;
  const release = {html:shipped, marker:shipped};
  const requested = [];
  const server = http.createServer(async (req,res) => {
    try {
      const url = new URL(req.url,"http://localhost");
      if (!url.pathname.startsWith(prefix)) { res.writeHead(404).end(); return; }
      const file = url.pathname.slice(prefix.length) || "index.html";
      if (file !== "index.html" && !/^(app|scripts)\/[\w./-]+$/.test(file)) { res.writeHead(404).end(); return; }
      requested.push(url);
      let body;
      if (file === "app/release.json") body = JSON.stringify({version:release.marker});
      else if (file === "index.html") body = (await fs.readFile(path.join(root,file),"utf8")).replaceAll(shipped,release.html);
      else if (file === "app/main.js") body = await fs.readFile(path.join(root,file),"utf8") +
        "\nwindow.readerBuildInTest = " + JSON.stringify(release.html) + ";";
      else body = await fs.readFile(path.join(root,file));
      res.writeHead(200,{"Content-Type":types[path.extname(file)],"Cache-Control":"max-age=3600"}).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  return {url:"http://127.0.0.1:" + server.address().port + prefix, release, requested,
    close:() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();})};
}

async function ready(page) {
  await page.locator(".reading").waitFor();
  await page.waitForFunction(() => !document.querySelector("#content").hasAttribute("aria-busy"));
}

async function expandAnalyses(page) {
  const disclosure = page.locator("#rail-disclosure");
  if (await disclosure.isVisible() && await disclosure.getAttribute("aria-expanded") === "false") await disclosure.click();
}

for (const [name,engine,device] of [["Chromium",chromium,"Pixel 7"],["WebKit",webkit,"iPhone 13"]]) {
  test(name + " mobile reader",async t => {
    const host = await fixture();
    t.after(host.close);
    const browser = await engine.launch();
    t.after(() => browser.close());
    const context = await browser.newContext(devices[device]);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror",error => errors.push(error.message));
    const app = process.env.VULCANUS_READER_URL || host.url;
    const gear = page.getByRole("link",{name:"Settings",exact:true});
    const lookup = page.locator("#nav-lookup");
    const box = label => page.getByRole("checkbox",{name:label,exact:true});

    await t.test("Latin Wiktionary has independent closed sections and tables stay inside the article",async () => {
      for (const mobile of [true,false]) {
        const reader = await browser.newPage(mobile ? {...devices[device],viewport:{width:320,height:740},colorScheme:"dark"} :
          {viewport:{width:1200,height:820},colorScheme:"light"});
        const files = [];
        reader.on("request",req=>{ if (req.url().includes("/data/wikt/")) files.push(req.url()); });
        const articles = reader.locator(".article-body.wikt");
        const box = reader.locator('[data-id="wikt"]').getByRole("checkbox",{name:"Wiktionary",exact:true});
        const configure = async on => {
          await reader.locator("#nav-settings").click();
          assert.equal(await box.isChecked(),!on);
          if (mobile) await box.tap(); else await box.press("Space");
          await reader.locator("#nav-lookup").click();
          await ready(reader);
        };
        try {
          await reader.goto(app+"?lang=la&q=amo");
          await ready(reader);
          assert.deepEqual(files,[]);
          const others = () => reader.locator(".article:not(:has(.wikt))").evaluateAll(rows=>rows.map(r=>r.id));
          const original = await others();
          await configure(true);
          assert.equal(await articles.count(),2);
          assert.deepEqual(await others(),original);
          const verb = articles.filter({hasText:"to love"});
          const toggle=async summary=>mobile ? summary.tap() : summary.press("Enter");
          assert.equal(await articles.locator("details[open]").count(),0);
          assert.equal(await verb.locator(".etym").isVisible(),false);
          assert.ok(await verb.locator("ol").isVisible());
          await toggle(verb.getByText("Etymology",{exact:true}));
          assert.match(await verb.locator(".etym").innerText(),/Proto-Italic/);
          const source = reader.locator(".article:has(.wikt)").first();
          assert.equal(await source.locator(".source-link").getAttribute("href"),"https://en.wiktionary.org/wiki/amo#Latin");
          assert.match(await source.locator(".article-source").innerText(),/Wiktionary contributors · CC BY-SA 4.0/);
          const summary = verb.getByText("Conjugation",{exact:true}), grid = verb.locator(".paradigm");
          assert.ok(!await grid.isVisible());
          await toggle(summary);
          assert.equal(await verb.locator("details[open]").count(),2);
          assert.match(await grid.innerText(),/amābāmus/);
          assert.equal(await grid.locator("caption").innerText(),"Conjugation of amō (first conjugation)");
          assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          if (mobile) assert.ok(await grid.evaluate(el=>{el.scrollLeft=200;return el.scrollLeft>0;}));
          await source.locator(".entry-toggle").click();
          assert.ok(!await grid.isVisible());
          await source.locator(".entry-toggle").click();
          assert.ok(await grid.isVisible());
          await summary.click();
          assert.ok(!await grid.isVisible());
          await reader.goto(app+"?lang=la&q=canis");
          await ready(reader);
          const dog=articles.filter({hasText:"a dog, a hound"});
          const dogCard=reader.locator(".article").filter({has:dog});
          const dogToggle=dogCard.getByRole("button",{name:"canis 1, Noun, Wiktionary",exact:true});
          await toggle(dogToggle);
          assert.equal(await dogCard.locator(".entry-identifier").innerText(),"canis");
          assert.equal(await dogCard.locator(".category").textContent(),"Homonym 1 · Noun");
          await toggle(dogToggle);
          assert.equal(await articles.locator("details[open]").count(),0);
          assert.deepEqual(await dog.locator("summary").allTextContents(),[
            "Alternative forms","Pronunciation","Etymology","Declension","Synonyms","Derived terms","Descendants"]);
          assert.deepEqual(await articles.filter({hasText:"a river in Arabia"}).locator("summary").allTextContents(),
            ["Pronunciation","Declension"]);
          for (const [label,sample] of [["Alternative forms","canēs"],["Pronunciation","[ˈka.nɪs]"],
            ["Etymology","Proto-Indo-European"],["Declension","canibus"],["Synonyms","lātrātor"],
            ["Derived terms","canārius"],["Descendants","Sardinian"]]) {
            const control=dog.getByText(label,{exact:true});
            assert.ok((await control.boundingBox()).height>=44);
            await toggle(control);
            assert.ok((await dog.innerText()).includes(sample),label);
            assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
            await toggle(control);
            assert.equal(await dog.locator("details[open]").count(),0);
          }
          await reader.goto(app+"?lang=la&q=audendum");
          await ready(reader);
          await toggle(articles.getByText("Declension",{exact:true}));
          const tables=articles.locator("details details summary");
          assert.deepEqual(await tables.allInnerTexts(),["Second declension (1)","Second declension (2)"]);
          await toggle(tables.last());
          assert.equal(await articles.locator(".paradigm:visible").count(),1);
          await reader.goto(app+"?lang=la&q=bonus");
          await ready(reader);
          const adjective=reader.locator(".article").filter({has:reader.locator("header .category",{hasText:"Adjective"})}).locator(".article-body.wikt");
          assert.equal(await adjective.locator("details[open]").count(),0);
          await toggle(adjective.getByText("Etymology",{exact:true}));
          assert.match(await adjective.innerText(),/Etymology tree/);
          assert.match(await adjective.innerText(),/Inherited from Old Latin duonus/);
          assert.equal(await articles.locator("details[open]").count(),1);
          assert.equal(await adjective.locator("details details").count(),0);
          await reader.goto(app+"?lang=la&q=amabamus");
          await ready(reader);
          assert.equal(await articles.count(),0);
          await expandAnalyses(reader);
          await reader.locator(".form-choice").first().click();
          await ready(reader);
          assert.equal(await articles.count(),2);
          await reader.reload();
          await ready(reader);
          assert.match(await verb.innerText(),/amō/);
          await configure(false);
          assert.equal(await articles.count(),0);
          assert.deepEqual(await others(),original);
        } finally { await reader.close(); }
      }
    });

    await t.test("Greek and Sanskrit Wiktionary share the Latin controls and opt in independently",async () => {
      for (const mobile of [true,false]) {
        const reader=await browser.newPage(mobile ? {...devices[device],viewport:{width:320,height:740},colorScheme:"dark"} :
          {viewport:{width:1200,height:820},colorScheme:"light"});
        const click=async el=>mobile ? el.tap() : el.press("Space");
        const box=id=>reader.locator('input[data-dictionary][value="'+id+'"]');
        const find=async(lang,q)=>{
          await reader.goto(app+"?"+new URLSearchParams({lang,q}));
          await ready(reader);
        };
        const fits=()=>reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
        const requests=[];
        reader.on("request",r=>{if(/\/data\/wikt(?:sa|grc)?\//.test(r.url())) requests.push(r.url());});
        const article=id=>reader.locator(".article-body."+id);
        try {
          await find("grc","λογος");await find("sa","agni");
          assert.deepEqual(requests,[]);
          await reader.locator("#nav-settings").click();
          for (const id of ["wikt","wiktgrc","wiktsa"]) assert.equal(await box(id).isChecked(),false);
          await click(box("wiktgrc"));
          await find("grc","·");
          assert.match(await article("wiktgrc").innerText(),/The high point/);
          await find("grc","lo/gos");
          const greek=article("wiktgrc");
          assert.equal(await greek.locator("details[open]").count(),0);
          assert.match(await greek.innerText(),/that which is said/);
          const source=reader.locator(".article:has(.wiktgrc)");
          assert.ok((await source.locator(".source-link").getAttribute("href")).endsWith("#Ancient_Greek"));
          assert.match(await source.locator(".article-source").innerText(),/Wiktionary contributors · CC BY-SA 4.0/);
          for (const [label,body] of [["Declension","λόγοι"],["Etymology","Proto-Hellenic"]]) {
            const control=greek.getByText(label,{exact:true});
            await click(control);assert.ok((await greek.innerText()).includes(body));
            await click(control);assert.equal(await greek.locator("details[open]").count(),0);
          }
          assert.equal(await greek.locator("details details").count(),0,"λόγος opens its only table directly");
          await find("grc","λύω");
          const conjugation=greek.getByText("Conjugation",{exact:true});
          const toggles=greek.locator("details details > summary");
          await click(conjugation);
          assert.equal(await toggles.count(),14);
          await find("grc","καλέω");
          assert.equal(await greek.locator("details[open]").count(),0);
          await click(conjugation);
          assert.equal(await toggles.count(),35);
          const titles=await toggles.allInnerTexts();
          assert.equal(new Set(titles).size,35);
          assert.equal(titles[0],"Present: κᾰλέω, κᾰλέομαι (Attic, uncontracted)");
          assert.equal(titles[34],"Future perfect: κεκλήσομαι (Ionic)");
          assert.equal(await greek.locator(".paradigm:visible, .table-notes:visible").count(),0);
          const parentBox=await conjugation.boundingBox(),childBox=await toggles.first().boundingBox();
          assert.ok(childBox.x>parentBox.x && childBox.x-parentBox.x<=24 && childBox.height>=44);
          await click(toggles.first());
          const grid=greek.locator(".paradigm").first();
          assert.ok(await grid.isVisible());
          assert.equal((await grid.boundingBox()).width,parentBox.width,"the indentation is only for the controls");
          assert.equal(await grid.locator("table").getAttribute("aria-labelledby"),await toggles.first().getAttribute("id"));
          assert.match(await grid.innerText(),/κᾰλέεις/);
          assert.equal(await greek.locator(".table-notes:visible").count(),1);
          if (mobile) assert.ok(await grid.evaluate(el=>{el.scrollLeft=100;return el.scrollLeft>0;}));
          await click(toggles.last());
          assert.equal(await greek.locator(".paradigm:visible").count(),2);
          await click(toggles.first());
          assert.ok(!await grid.isVisible());
          await click(conjugation);
          // WebKit can retain the last layout of an open inner table while
          // its outer disclosure is closed. Check the collapsed row itself.
          assert.ok(await conjugation.evaluate(el=>!el.parentElement.open &&
            el.parentElement.offsetHeight===el.offsetHeight));
          await click(conjugation);
          assert.ok(await conjugation.evaluate(el=>el.parentElement.open));
          assert.ok(await greek.locator(".paradigm").last().isVisible());
          assert.ok(await fits());
          await find("sa","अग्नि");
          assert.ok(requests.every(u=>u.includes("/wiktgrc/")));
          await reader.locator("#nav-settings").click();
          await click(box("wiktsa"));
          assert.equal(await box("wikt").isChecked(),false);
          const sanskrit=article("wiktsa");
          const fire=sanskrit.filter({hasText:"sacrificial fire"});
          for (const [script,expected] of [["Devanagari","अ॒ग्नि"],["IAST","agní"],["Both","अ॒ग्नि (agní)"]]) {
            await reader.getByRole("radio",{name:script,exact:true}).click();
            await find("sa",script==="Both" ? "अग्नि" : "agni");
            assert.equal(await sanskrit.count(),2);
            assert.equal(await fire.locator(".lemma").innerText(),expected);
            const fireCard=reader.locator(".article").filter({has:fire});
            const fireToggle=fireCard.getByRole("button",{name:expected+", Noun, Wiktionary",exact:true});
            await click(fireToggle);
            assert.equal(await fireCard.locator(".entry-identifier").innerText(),expected);
            assert.ok(await fits());
            await click(fireToggle);
            assert.equal(await fire.locator(".lemma").innerText(),expected);
            assert.equal(await sanskrit.locator("details[open]").count(),0);
            await click(fire.getByText("Declension",{exact:true}));
            const form=await fire.locator("td").first().innerText();
            assert.equal(form.includes("अ॒ग्निः"),script!=="IAST");
            assert.equal(form.includes("agníḥ"),script!=="Devanagari");
            assert.ok(await fits());
            await reader.locator("#nav-settings").click();
          }
          await find("sa","gacchati");
          await click(sanskrit.getByText("Conjugation",{exact:true}));
          const verbTables=sanskrit.locator("details details > summary");
          assert.equal(await verbTables.count(),2);
          assert.match(await verbTables.first().innerText(),/^Present: गच्छ॑ति \(gácchati\)/);
          assert.equal(await sanskrit.locator(".paradigm:visible").count(),0);
          await click(verbTables.first());
          assert.match(await sanskrit.innerText(),/gácchanti/);
          await reader.reload();await ready(reader);
          assert.equal(await sanskrit.locator("details[open]").count(),0);
          await reader.locator("#nav-settings").click();await click(box("wiktgrc"));
          await find("grc","λόγος");assert.equal(await greek.count(),0);
          await find("sa","अग्नि");assert.equal(await sanskrit.count(),2);
          assert.ok(await fits());
        } finally {await reader.close();}
      }
    });

    await t.test("Sanskrit directions, scripts, morphology and saved dictionary choices",async () => {
      for (const mobile of [true,false]) {
        const fresh = await browser.newContext(mobile ? {...devices[device],viewport:{width:320,height:740},colorScheme:"dark"} :
          {viewport:{width:1200,height:820},colorScheme:"light"});
        const reader = await fresh.newPage();
        const search = reader.getByRole("combobox");
        const choose = async label => {
          const element = reader.locator(".directions").getByText(label,{exact:true});
          if (mobile) await element.tap(); else await element.click();
          await ready(reader);
        };
        const submit = async word => {
          await search.fill(word);
          await search.press("Enter");
          await ready(reader);
        };
        const ids = ()=>reader.locator(".article").evaluateAll(items=>items.map(item=>item.id));
        const fits = ()=>reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
          [...document.querySelectorAll(".directions span")].every(el=>el.getBoundingClientRect().right<=innerWidth));
        const loads = [];
        reader.on("request",req=>loads.push(new URL(req.url()).pathname));
        try {
          await reader.goto(app);
          await ready(reader);
          assert.ok(!loads.some(url=>/data\/(heritage|mw|md|ap90|bop|gra)\//.test(url)));
          await choose("From Sanskrit");
          await search.fill("krsna");
          await reader.locator("#headwords").getByRole("option",{name:"kṛṣṇa",exact:true}).click();
          await ready(reader);
          assert.equal(await reader.locator(".article-body.mw").count(),3);
          assert.equal(await reader.locator(".article-body.ap90").count(),1);
          assert.equal(await reader.locator(".article-body.ap90 span").first().textContent(),"कृष्ण");
          assert.equal(await reader.locator(".read-title > span").textContent(),"कृष्ण");
          assert.ok(!loads.some(url=>/\/(md|bop|gra)\//.test(url)));
          const expected = await ids();
          await submit("कृष्ण");
          assert.deepEqual(await ids(),expected);
          assert.equal(await reader.locator(".read-title > span").textContent(),"kṛṣṇa");
          assert.ok(await fits());
          if (mobile) {
            assert.equal(await reader.locator("#rail-disclosure").getAttribute("aria-expanded"),"false");
            const lines = await reader.locator(".directions span").evaluateAll(items=>items.map(item=>{
              const range = document.createRange();
              range.selectNodeContents(item);
              return range.getClientRects().length;
            }));
            assert.deepEqual(lines,[1,1,1,1,1,1]);
          }
          await expandAnalyses(reader);
          await reader.getByRole("button",{name:"Entries",exact:true}).click();
          assert.equal(await reader.locator('#rail-scroll [aria-selected="true"]').textContent(),"कृष्ण");
          await reader.getByRole("button",{name:"Morphology",exact:true}).click();
          await submit("गच्छति");
          assert.deepEqual(await ids(),[]);
          const verb=reader.locator(".form-choice").filter({hasText:"गम्"});
          assert.ok(await verb.isVisible());
          if (mobile) await verb.tap(); else await verb.press("Enter");
          await ready(reader);
          assert.equal(await search.inputValue(),"गच्छति");
          assert.equal(await reader.locator(".read-title h1").textContent(),"गम्");
          assert.equal(await reader.locator(".article-body.mw").count(),2);
          assert.equal(await reader.locator(".article-body.ap90").count(),1);
          assert.ok(await fits());
          await reader.goBack(); await ready(reader);
          assert.deepEqual(await ids(),[]);
          await reader.goForward(); await ready(reader);
          await reader.reload(); await ready(reader);
          assert.equal(await reader.locator(".read-title h1").textContent(),"गम्");
          await reader.locator("#nav-settings").click();
          const mac = reader.getByRole("checkbox",{name:"Macdonell 1893",exact:true});
          assert.equal(await mac.isChecked(),false);
          await mac.check();await reader.reload();
          assert.ok(await mac.isChecked());
          await reader.locator("#nav-lookup").click();
          await ready(reader);
          assert.equal(await reader.locator(".article-body.md").count(),1);
          await reader.locator(".query-return").click();await ready(reader);
          assert.equal(await reader.locator(".read-title h1").textContent(),"गच्छति");
          await choose("To Sanskrit");
          await submit("river");
          for (const id of ["ae","mwe"]) {
            const river = await reader.locator(".article-body."+id).innerText();
            assert.match(river,/नदी/);
            assert.doesNotMatch(river,/nadī/);
          }
          assert.ok(await fits());
          await expandAnalyses(reader);
          assert.equal(await reader.getByRole("button",{name:"Related",exact:true}).getAttribute("aria-pressed"),"true");
          await submit("सरित्");
          await reader.getByRole("button",{name:"Matches",exact:true}).click();
          await reader.locator("#rail-scroll [role=option]").first().click();
          await ready(reader);
          assert.ok((await ids()).length);
          await choose("From Sanskrit");
          await submit("river");
          await reader.getByRole("button",{name:"Matches",exact:true}).click();
          await reader.locator("#rail-scroll [role=option]").first().click();
          await ready(reader);
          assert.ok((await ids()).length);
          assert.ok(await fits());
        } finally {await fresh.close();}
      }
    });

    await t.test("Sanskrit script belongs to marked passages in either direction and persists across tabs",async () => {
      for (const mobile of [true,false]) {
        const fresh = await browser.newContext(mobile ? {...devices[device],viewport:{width:320,height:740},colorScheme:"dark"} :
          {viewport:{width:1200,height:820},colorScheme:"light"});
        const reader = await fresh.newPage();
        const settings = async () => reader.locator("#nav-settings").click();
        const lookup = async () => { await reader.locator("#nav-lookup").click(); await ready(reader); };
        const script = name => reader.getByRole("radio",{name,exact:true});
        const choose = async name => {
          if (mobile) await script(name).tap(); else await script(name).press("Space");
          assert.ok(await script(name).isChecked());
        };
        const first = code => reader.locator(".article-body."+code+" span").first().textContent();
        const ids = () => reader.locator(".article").evaluateAll(nodes=>nodes.map(n=>n.id));
        try {
          await reader.goto(app+"?lang=sa&q=agni");
          await ready(reader);
          assert.equal(await first("mw"),"अग्नि॑");
          assert.match(await reader.locator(".article-body.mw").first().innerText(),/Gārhapatya/);
          await settings();
          assert.ok(await script("Devanagari").isChecked());
          assert.equal(await reader.getByRole("group",{name:"Sanskrit script"}).getByRole("radio").count(),3);
          assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          for (const id of ["md","gra","bop"]) await reader.locator('input[data-dictionary][value="'+id+'"]').check();
          await lookup();
          const original = await ids();
          const grassmann = await reader.locator(".article-body.gra").allTextContents();
          assert.match(grassmann[0],/^agní,/);
          assert.equal(await first("bop"),"अग्नि");
          assert.match(await reader.locator(".article-body.md").first().innerText(),/^अग्नि\s+ag-ní/);
          await settings();
          await choose("IAST");
          await reader.reload();
          assert.ok(await script("IAST").isChecked());
          await lookup();
          assert.deepEqual(await ids(),original);
          assert.equal(await reader.getByRole("combobox").inputValue(),"agni");
          assert.equal(await first("mw"),"agní");
          assert.equal(await first("bop"),"agni");
          assert.equal(await reader.locator('.article-body [lang="sa-Deva"]').count(),0);
          const other = await fresh.newPage();
          await other.goto(app+"?lang=en-sa&q=river");
          await ready(other);
          const river = other.locator(".article-body.mwe span").first();
          assert.equal(await river.textContent(),"nadī, sarit");
          await settings();
          await choose("Both");
          await other.locator(".article-body.mwe").getByText("नदी, सरित्",{exact:true}).waitFor();
          for (const code of ["ae","mwe"]) assert.match(await other.locator(".article-body."+code).innerText(),/नदी.*\(nadī/s);
          await lookup();
          await reader.reload();await ready(reader);
          assert.deepEqual(await ids(),original);
          assert.match(await reader.locator(".article-body.mw").first().innerText(),/^अग्नि॑ \(agní\)/);
          assert.deepEqual(await reader.locator(".article-body.gra").allTextContents(),grassmann);
          assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          await settings();
          await choose("Devanagari");
          await other.waitForFunction(()=>document.querySelector(".article-body.mwe")?.textContent.includes("नदी") &&
            !document.querySelector(".article-body.mwe")?.textContent.includes("nadī"));
          await other.close();
          await reader.goto(app+"?lang=sa&q=kalevara&entry=bop:id-1974");
          await ready(reader);
          const comparison = await reader.locator(".article-body.bop").innerText();
          assert.match(comparison,/^कलेवर/);
          assert.equal(comparison.split("codâver").length,2);
          assert.equal(await reader.locator(".article").count(),1);
        } finally { await fresh.close(); }
      }
    });

    await t.test("Sanskrit script ignores invalid saved values and works for the session without storage",async () => {
      const reader = await browser.newPage();
      try {
        await reader.goto(app+"?lang=sa&q=agni&view=settings");
        await reader.evaluate(()=>localStorage.setItem("vulcanus.sanskrit.script.v1","invalid"));
        await reader.reload();
        assert.ok(await reader.getByRole("radio",{name:"Devanagari"}).isChecked());
        await reader.addInitScript(()=>Object.defineProperty(window,"localStorage",{get(){throw new Error("unavailable");}}));
        await reader.reload();
        await reader.getByRole("radio",{name:"IAST"}).check();
        assert.match(await reader.locator(".storage-status").innerText(),/session/);
        await reader.locator("#nav-lookup").click();
        await ready(reader);
        assert.equal(await reader.locator(".article-body.mw span").first().textContent(),"agní");
        await reader.locator("#nav-settings").click();
        assert.ok(await reader.getByRole("radio",{name:"IAST"}).isChecked());
      } finally { await reader.close(); }
    });

    await t.test("Bopp and Grassmann opt in independently and keep citations in both scripts",async () => {
      for (const mobile of [true,false]) {
        const reader = await browser.newPage(mobile ? {...devices[device],viewport:{width:320,height:740},colorScheme:"dark"} :
          {viewport:{width:1200,height:820},colorScheme:"light"});
        const bop = reader.getByRole("checkbox",{name:"Bopp 1847 (Latin)",exact:true});
        const gra = reader.getByRole("checkbox",{name:"Grassmann 1873 (German)",exact:true});
        const find = async (q,entry) => {
          await reader.goto(app+"?"+new URLSearchParams({lang:"sa",q,...(entry && {entry})}));
          await ready(reader);
        };
        const articles = code => reader.locator(".article-body."+code);
        const ids = () => reader.locator(".article").evaluateAll(nodes=>nodes.map(n=>n.id));
        const toggle = async box => { if (mobile) await box.tap(); else await box.press("Space"); };
        try {
          await find("agni");
          const baseline = await ids();
          assert.ok(baseline.length);
          assert.equal(await reader.locator(".article-body.bop,.article-body.gra").count(),0);
          await reader.locator("#nav-settings").click();
          assert.equal(await bop.isChecked(),false);
          assert.equal(await gra.isChecked(),false);
          await toggle(bop);
          await reader.reload();
          assert.ok(await bop.isChecked());
          assert.equal(await gra.isChecked(),false);
          await reader.locator("#nav-lookup").click();await ready(reader);
          assert.equal(await articles("bop").getAttribute("lang"),"la");
          assert.match(await articles("bop").innerText(),/Agnis, deus ignis/);
          assert.equal(await articles("gra").count(),0);
          await reader.locator("#nav-settings").click();
          await toggle(gra);
          await find("अग्नि");
          const both = await ids();
          assert.deepEqual(both.slice(0,baseline.length),baseline);
          assert.equal(both.length,baseline.length+4);
          assert.equal(await articles("gra").first().getAttribute("lang"),"de");
          assert.match(await articles("gra").first().innerText(),/agní,.*Gott des Feuers/);
          assert.match(await articles("gra").first().innerText(),/517,22/);
          assert.match(await articles("gra").last().innerText(),/304,5/);
          assert.doesNotMatch(await articles("gra").first().innerText(),/[{}]/);
          assert.deepEqual(await reader.locator(".article:has(.article-body.gra) .category").allTextContents(),
            ["p. 8","Correction · p. 1741-a","Addition · p. 1749"]);
          assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          await find("agní");
          assert.deepEqual(await ids(),both);
          await find("कृष्ण");
          assert.equal(await articles("gra").count(),3);
          assert.deepEqual(await articles("gra").locator("b:first-child").evaluateAll(nodes=>nodes.slice(0,2).map(n=>n.textContent)),
            ["kṛṣṇá,","kṛ́ṣṇa,"]);
          await find("ardha","bop:id-586");
          assert.match(await articles("bop").innerText(),/अर्द्ध, अर्ध/);
          await reader.locator("#nav-settings").click();
          await toggle(reader.getByRole("radio",{name:"IAST",exact:true}));
          await reader.locator("#nav-lookup").click();await ready(reader);
          assert.match(await articles("bop").innerText(),/arddha, ardha/);
          assert.equal(await reader.locator(".article").count(),1);
          await find("agni","gra:id-11004");
          await reader.reload();await ready(reader);
          assert.match(await articles("gra").innerText(),/bhramā́s/);
          await reader.locator("#nav-settings").click();
          await toggle(gra);
          await reader.locator("#nav-lookup").click();await ready(reader);
          assert.equal(await reader.locator(".miss").textContent(),"Article unavailable.");
          await reader.locator("#nav-settings").click();
          await toggle(bop);
          await find("agni");
          assert.deepEqual(await ids(),baseline);
          await reader.locator("#nav-sources").click();
          for (const [name,code,title] of [["Bopp 1847","BOP","Glossarium Sanscritum"],
            ["Grassmann 1873","GRA","Wörterbuch zum Rig-Veda"]]) {
            const notice=reader.locator(".notice").filter({has:reader.getByRole("heading",{name,exact:true})});
            assert.ok((await notice.innerText()).includes(title));
            assert.equal(await notice.getByText("Source edition").getAttribute("href"),
              "https://www.sanskrit-lexicon.uni-koeln.de/scans/"+code+"Scan/2020/web/index.php");
            assert.equal(await notice.getByText("CC BY-NC-SA 3.0").getAttribute("href"),
              "https://creativecommons.org/licenses/by-nc-sa/3.0/");
          }
        } finally { await reader.close(); }
      }
    });

    await t.test("the home word, reference pages and theme follow direct links and browser history",async () => {
      const fresh = await browser.newContext({...devices[device],colorScheme:"dark"});
      try {
        const reader = await fresh.newPage();
        await reader.goto(app);
        await ready(reader);
        const home = new URL(reader.url());
        assert.deepEqual([home.searchParams.get("lang"),home.searchParams.get("q")],["grc","μῆνις"]);
        assert.ok(await reader.locator(".article-body.lsj").count());
        assert.equal(await reader.locator("#rail-disclosure").getAttribute("aria-expanded"),"false");
        assert.equal(await reader.locator("footer").innerText(),"Version "+revision);
        assert.equal(await reader.locator("footer a, .home, .example-list").count(),0);
        const root = reader.locator("html");
        assert.equal(await root.getAttribute("data-theme"),"dark");
        await reader.emulateMedia({colorScheme:"light"});
        await reader.waitForFunction(() => document.documentElement.dataset.theme === "light");
        await reader.getByRole("button",{name:"Dark theme"}).click();
        await reader.reload();
        await ready(reader);
        assert.equal(await root.getAttribute("data-theme"),"dark");
        await reader.getByRole("link",{name:"Sources",exact:true}).click();
        await reader.getByRole("heading",{name:"Sources and licenses"}).waitFor();
        await reader.getByRole("link",{name:"About",exact:true}).click();
        await reader.getByRole("heading",{name:"About Vulcanus"}).waitFor();
        const about = reader.locator(".about .page-sections > p");
        assert.equal(await about.count(),1);
        assert.equal(await about.textContent(),"Vulcanus is an application that provides a searchable set of lexica and morphological analyses for ancient Greek, Latin and Sanskrit. It is free and open source software released under the MIT license. The source is available at https://www.github.com/zfletch/vulcanus.");
        assert.equal(await about.locator("a").getAttribute("href"),"https://www.github.com/zfletch/vulcanus");
        const template = () => reader.locator(".reference-page").evaluate(el => {
          const box = tag => { const r = el.querySelector(tag).getBoundingClientRect(); return [r.x,r.y,r.width,r.height]; };
          return {children:[...el.children].map(child=>child.tagName),title:box("h1"),line:box("hr"),
            first:box(".page-sections > :first-child").slice(0,3),body:getComputedStyle(el.querySelector("p")).font};
        });
        const shape = await template();
        assert.deepEqual(shape.children,["H1","HR","DIV"]);
        for (const nav of ["#nav-sources","#nav-settings","#nav-about"]) {
          await reader.locator(nav).click();
          assert.deepEqual(await template(),shape);
        }
        await reader.reload();
        await reader.getByRole("heading",{name:"About Vulcanus"}).waitFor();
        await reader.getByRole("link",{name:"Settings",exact:true}).click();
        assert.equal(await reader.getByRole("checkbox").count(),24);
        await reader.locator("#nav-lookup").click();
        await ready(reader);
        assert.equal(new URL(reader.url()).searchParams.get("q"),"μῆνις");
        await reader.goBack();
        await reader.getByRole("heading",{name:"Settings",exact:true}).waitFor();
        await reader.goto(app + "?view=about");
        await reader.getByRole("heading",{name:"About Vulcanus"}).waitFor();
        assert.equal(new URL(reader.url()).searchParams.has("q"),false);
        await reader.getByRole("link",{name:"Vulcanus home"}).click();
        await ready(reader);
        assert.equal(new URL(reader.url()).searchParams.get("q"),"μῆνις");
      } finally { await fresh.close(); }
    });

    await t.test("a bare launch restores the last completed lookup and explicit links retain control",async () => {
      const fresh = await browser.newContext(devices[device]);
      try {
        const reader = await fresh.newPage();
        const open = async params => {
          await reader.goto(app+(params ? "?"+new URLSearchParams(params) : ""));
          await ready(reader);
        };
        const route = () => Object.fromEntries(new URL(reader.url()).searchParams);
        const ids = () => reader.locator(".reading .article").evaluateAll(els=>els.map(el=>el.id));
        const base = {lang:"la",q:"malum"};
        await open(base);
        await expandAnalyses(reader);
        await reader.locator(".form-choice").filter({has:reader.getByText("malus",{exact:true})}).first().click();
        await ready(reader);
        const chosen = route(), articles = await ids();
        assert.deepEqual(chosen,{...base,head:"malus"});
        assert.ok(articles.length);
        await reader.goto(app+"?lang=la&q=malum&head=malus&head=malum&entry=");await ready(reader);
        assert.deepEqual(await ids(),articles);
        await open();assert.deepEqual(route(),chosen);assert.deepEqual(await ids(),articles);
        for (const view of ["settings","sources","about"]) {
          await reader.goto(app+"?lang=en&q=river&view="+view);
          await reader.locator(".reference-page").waitFor();
        }
        await reader.locator(".brand").click(); await ready(reader);
        assert.deepEqual(route(),chosen);
        assert.deepEqual(await ids(),articles);
        const greek = {lang:"grc",q:"ἄν"};
        await reader.goto(app+"?"+new URLSearchParams(greek)); await ready(reader);
        assert.deepEqual(route(),greek);
        await reader.goBack(); await ready(reader);
        assert.deepEqual(route(),chosen);
        await reader.goForward(); await ready(reader);
        assert.deepEqual(route(),greek);
        await reader.goBack(); await ready(reader);
        await open(); assert.deepEqual(route(),chosen);
        for (const lang of ["en","en-grc"]) {
          const english={lang,q:"river"};
          await open(english);
          await open(); assert.deepEqual(route(),english);
        }
        await open({lang:"la",q:"motus",entry:"ls:id-n29778"});
        await ready(reader);
        const direct=route(), single=await ids();
        assert.ok(direct.entry);assert.equal(single.length,1);
        await open();assert.deepEqual(route(),direct);assert.deepEqual(await ids(),single);
        await reader.goto(app+"?lang=la");await ready(reader);
        assert.deepEqual(route(),{lang:"la"});
        await open();assert.deepEqual(route(),direct);
        const other=await fresh.newPage();
        const recent={lang:"en-grc",q:"oxygen"};
        await other.goto(app+"?"+new URLSearchParams(recent));await ready(other);
        await other.locator("#nav-settings").click();
        await reader.evaluate(()=>{
          const target=document.querySelector("#content");
          const observer=new MutationObserver(()=>{
            if (!target.hasAttribute("aria-busy")) {observer.disconnect();target.dataset.testRefreshed="true";}
          });
          observer.observe(target,{attributes:true,attributeFilter:["aria-busy"]});
        });
        await other.locator('input[data-dictionary][value="gaff"]').check();
        await reader.waitForFunction(()=>document.querySelector("#content").dataset.testRefreshed==="true");
        await open();assert.deepEqual(route(),recent);
        await other.close();
        const key="vulcanus.lookup.v1";
        for (const invalid of ["{",JSON.stringify({lang:"it",q:"x"}),JSON.stringify({lang:"la",q:" "}),JSON.stringify({...base,head:{}})]) {
          await reader.evaluate(([k,v])=>localStorage.setItem(k,v),[key,invalid]);
          await open();assert.deepEqual(route(),{lang:"grc",q:"μῆνις"});
        }
        await reader.addInitScript(k=>{
          for (const name of ["getItem","setItem"]) {
            const original=Storage.prototype[name];
            Storage.prototype[name]=function(key,...args){
              if(key===k) throw new DOMException("Storage unavailable","SecurityError");
              return original.call(this,key,...args);
            };
          }
        },key);
        await open(base);assert.deepEqual(route(),base);
        await open();assert.deepEqual(route(),{lang:"grc",q:"μῆνις"});
      } finally { await fresh.close(); }
    });

    await t.test("shared navigation stays visible, named and keyboard-operable in every view and theme",async () => {
      const labels = ["Lookup","Sources","About","Settings"];
      const ids = labels.map(label => "nav-"+label.toLowerCase());
      for (const mobile of [true,false]) {
        const fresh = await browser.newContext(mobile ? devices[device] : {viewport:{width:1200,height:820}});
        try {
          const reader = await fresh.newPage();
          const nav = reader.getByRole("navigation",{name:"Main navigation"});
          await reader.goto(app+"?lang=la&q=motus");
          await ready(reader);
          for (const width of mobile ? [320,390,700] : [701,1200]) {
            await reader.setViewportSize({width,height:740});
            for (const theme of ["light","dark"]) {
              await reader.emulateMedia({colorScheme:theme});
              await reader.waitForFunction(value => document.documentElement.dataset.theme === value,theme);
              const accent = theme === "dark" ? "rgb(240, 168, 175)" : "rgb(132, 60, 67)";
              const muted = theme === "dark" ? "rgb(183, 181, 178)" : "rgb(92, 91, 96)";
              for (const name of labels) {
                const link = nav.getByRole("link",{name,exact:true});
                await link.click();
                assert.equal(await link.getAttribute("aria-current"),"page");
                assert.equal(new URL(reader.url()).searchParams.get("q"),"motus");
                const rows = await nav.getByRole("link").evaluateAll(links => links.map(a => {
                  const svg = a.querySelector("svg"), label = a.querySelector(".nav-label");
                  const paint = getComputedStyle(svg.firstElementChild);
                  return {id:a.id,current:a.getAttribute("aria-current"),title:label.textContent,
                    label:label.getBoundingClientRect().width > 1 && getComputedStyle(label).clipPath === "none",
                    icon:svg.getBoundingClientRect().width > 0,fill:paint.fill,stroke:paint.stroke,color:getComputedStyle(a).color};
                }));
                assert.deepEqual(rows.map(r=>r.id),ids);
                assert.deepEqual(rows.map(r=>r.title),labels);
                for (const row of rows) {
                  const selected = row.title === name;
                  assert.equal(row.current,selected ? "page" : null);
                  assert.equal(row.label,!mobile);
                  assert.equal(row.icon,mobile);
                  assert.equal(row.color,selected ? accent : muted);
                  if (mobile) {
                    assert.equal(row.fill,selected ? accent : "none");
                    assert.equal(row.stroke,row.color);
                  }
                }
                const fits = await nav.evaluate(el => {
                  const controls = [document.querySelector(".brand"),...el.querySelectorAll("a,button")];
                  let previous = 0;
                  return document.documentElement.scrollWidth === innerWidth && controls.every(control => {
                    const r = control.getBoundingClientRect();
                    const hit = document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
                    const inBounds = r.left >= previous-0.5 && r.right <= innerWidth && r.width >= 44 && r.height >= 44;
                    previous = r.right;
                    return inBounds && control.contains(hit);
                  });
                });
                assert.ok(fits,name+" at "+width+"px in "+theme);
              }
            }
          }
          await reader.setViewportSize({width:mobile ? 320 : 1200,height:740});
          // With macOS WebKit's default keyboard preference, Option-Tab includes links.
          const tab = engine === webkit && process.platform === "darwin" ? "Alt+Tab" : "Tab";
          await reader.locator(".brand").focus();
          for (const id of [...ids,"theme-switch"]) {
            await reader.keyboard.press(tab);
            assert.equal(await reader.evaluate(()=>document.activeElement.id),id);
            assert.ok(await reader.locator("#"+id).evaluate(el => el.matches(":focus-visible") &&
              parseFloat(getComputedStyle(el).outlineWidth) >= 2));
          }
          await nav.getByRole("link",{name:"Lookup",exact:true}).press("Enter");
          await ready(reader);
          await reader.reload();
          await ready(reader);
          assert.equal(await nav.getByRole("link",{name:"Lookup",exact:true}).getAttribute("aria-current"),"page");
          assert.equal(await reader.locator(".build-version").innerText(),"Version "+revision);
        } finally { await fresh.close(); }
      }
    });

    await t.test("the actual UI uses the bundled serif and sans faces and places the Git revision in page flow",async () => {
      const fresh = await browser.newContext(devices[device]);
      try {
        const reader = await fresh.newPage();
        const external = [];
        reader.on("request",r => {
          if (r.resourceType() === "font" && new URL(r.url()).origin !== new URL(app).origin) external.push(r.url());
        });
        const family = loc => loc.first().evaluate(el=>getComputedStyle(el).fontFamily.split(",")[0].replace(/["']/g,"").trim());
        await reader.goto(app+"?"+new URLSearchParams({lang:"grc",q:"μῆνιν",head:"μῆνις"}));
        await ready(reader);
        await expandAnalyses(reader);
        await checkWebfonts(reader);
        for (const selector of [".read-title h1",".article-body.lsj",".morph-name strong"]) assert.equal(await family(reader.locator(selector)),"Tinos");
        for (const selector of ["#query",".submit","#nav-about",'[data-rail-mode="browse"]',".part-name",".entry-toggle"]) assert.equal(await family(reader.locator(selector)),"Arimo");
        assert.equal(await reader.locator(".build-version").innerText(),"Version "+revision);
        await reader.locator("#nav-settings").click();
        await reader.getByRole("checkbox",{name:/Bailly/}).check();
        await reader.goto(app+"?lang=grc&q="+encodeURIComponent("κόππα"));
        await ready(reader);
        const koppa = reader.locator(".article-body.bailly font[face]");
        assert.equal(await koppa.innerText(),"ϟ");
        assert.equal(await family(koppa),"Tinos");
        if (engine === chromium) {
          const session = await reader.context().newCDPSession(reader);
          await session.send("DOM.enable"); await session.send("CSS.enable");
          const {root} = await session.send("DOM.getDocument");
          for (const [selector,face] of [[".article-body.bailly font[face]","Tinos"],[".submit","Arimo"]]) {
            const {nodeId} = await session.send("DOM.querySelector",{nodeId:root.nodeId,selector});
            const {fonts} = await session.send("CSS.getPlatformFontsForNode",{nodeId});
            assert.ok(fonts.length && fonts.every(f=>f.isCustomFont && f.familyName === face && f.glyphCount > 0));
          }
          await session.detach();
        }
        for (const width of [1200,390,320]) {
          await reader.setViewportSize({width,height:820});
          for (const view of ["sources","settings","about"]) {
            await reader.goto(app+"?view="+view);
            const title = reader.locator(".reference-page h1");
            await title.waitFor();
            assert.equal(await family(title),"Tinos");
            assert.equal(await family(reader.locator(".reference-page p")),"Arimo");
            const footer = reader.locator(".build-version");
            assert.equal(await footer.innerText(),"Version "+revision);
            const bounds = await footer.evaluate(el => {
              const r = el.getBoundingClientRect(), content = document.querySelector("#content").getBoundingClientRect();
              const range = document.createRange(); range.selectNodeContents(el);
              return {after:r.top >= content.bottom-1, right:innerWidth-range.getBoundingClientRect().right,
                bottom:r.bottom, view:innerHeight, width:document.documentElement.scrollWidth};
            });
            assert.ok(bounds.after && bounds.right >= 8 && bounds.right < 64);
            assert.equal(bounds.width,width);
            if (view === "about") assert.ok(Math.abs(bounds.bottom-bounds.view)<2);
          }
        }
        assert.deepEqual(external,[]);
      } finally { await fresh.close(); }
    });

    await t.test("crā̆bātus retains its printed marks and uses one sidebar label for either Unicode spelling",async () => {
      const fresh = await browser.newContext(devices[device]);
      try {
        const reader = await fresh.newPage();
        const word = "crā̆bātus";
        const samples = [];
        for (const form of ["NFC","NFD"]) {
          const typed = word.normalize(form);
          await reader.goto(app+"?"+new URLSearchParams({lang:"la",q:typed}));
          await ready(reader);
          await reader.evaluate(()=>document.fonts.ready.then(()=>true));
          assert.equal(await reader.locator("#query").inputValue(),typed);
          const printed = reader.locator(".article-body.ls .lemma").first();
          assert.equal(await printed.textContent(),word);
          const articleInk = await printed.screenshot();
          await expandAnalyses(reader);
          await reader.getByRole("button",{name:"Entries",exact:true}).click();
          const row = reader.locator('#rail-scroll [aria-selected="true"] span');
          assert.equal(await row.textContent(),"crabatus");
          samples.push([articleInk,await row.screenshot()]);
          const link = new URL(await row.locator("..").getAttribute("href"),app);
          assert.equal(link.searchParams.get("q"),typed);
          assert.equal(link.searchParams.get("head"),"crabatus");
        }
        assert.deepEqual(samples[0],samples[1]);
      } finally { await fresh.close(); }
    });

    await t.test("sidebar alternatives follow the direction and numbered homonyms retain accessible names",async () => {
      const fresh = await browser.newContext(devices[device]);
      try {
        const reader = await fresh.newPage();
        for (const [lang,q,engineName] of [["la","praecip","LatMor"],["grc","λογοζζζ","Morpheus"]]) {
          await reader.goto(app+"?"+new URLSearchParams({lang,q}));
          await ready(reader);
          const analyses = reader.getByRole("region",{name:"Morphology"});
          await analyses.getByRole("heading",{name:engineName}).waitFor();
          assert.equal(await analyses.getByRole("heading",{name:"Related headwords"}).count(),0);
          await reader.getByRole("button",{name:"Entries",exact:true}).click();
          await reader.getByRole("button",{name:"Morphology",exact:true}).click();
          await analyses.getByText("No analysis for this form.").waitFor();
        }
        for (const lang of ["en","en-grc"]) {
          await reader.goto(app+"?"+new URLSearchParams({lang,q:"earth"}));
          await ready(reader);
          await expandAnalyses(reader);
          await reader.getByRole("button",{name:"Related",exact:true}).click();
          const region = reader.getByRole("region",{name:"Related"});
          await region.getByRole("link").first().waitFor();
          const first = region.getByRole("link").first(), href = new URL(await first.getAttribute("href"),app);
          assert.equal(href.searchParams.get("lang"),lang);
          await first.click();
          await ready(reader);
          assert.equal(new URL(reader.url()).search,href.search);
          assert.ok(await reader.locator(".article").count());
        }
        for (const [lang,q] of [["la","motus"],["grc","εἶμι"]]) {
          await reader.goto(app+"?"+new URLSearchParams({lang,q,headword:"1"}));
          await ready(reader);
          const labels = await reader.locator(".category:has(.sr-only)").evaluateAll(nodes => nodes.map(el => {
            const prefix = el.querySelector(".sr-only"), bounds = prefix.getBoundingClientRect();
            return {prefix:prefix.textContent,clipped:getComputedStyle(prefix).clipPath === "inset(50%)" &&
              bounds.width <= 1 && bounds.height <= 1,visible:prefix.nextSibling.textContent.trim()};
          }));
          assert.ok(labels.length > 0);
          for (const label of labels) {
            assert.equal(label.prefix,"Homonym ");
            assert.ok(label.clipped);
            assert.match(label.visible,/^\d+(?: · p\. \d+)?$/);
          }
        }
      } finally { await fresh.close(); }
    });

    await t.test("all four directions browse exact and missing words and open grouped dictionary articles",async () => {
      const fresh = await browser.newContext(devices[device]);
      try {
        const reader = await fresh.newPage();
        const viewport = reader.getByRole("listbox",{name:"Entries"});
        const current = viewport.locator('[aria-selected="true"]');
        async function browse(lang,term) {
          await reader.goto(app + "?" + new URLSearchParams({lang,q:term}));
          await ready(reader);
          await expandAnalyses(reader);
          const button = reader.getByRole("button",{name:"Entries",exact:true});
          if (await button.count()) await button.click();
          await current.waitFor();
          // Read both rectangles in a single layout after the mobile disclosure opens.
          await reader.waitForFunction(() => {
            const list=document.querySelector('#rail-scroll[aria-label="Entries"]');
            const row=list?.querySelector('[aria-selected="true"]');
            if (!row) return false;
            const frame=list.getBoundingClientRect(),slot=row.getBoundingClientRect();
            return slot.height>0 && Math.abs(slot.y+slot.height/2-frame.y-frame.height/2)<2;
          },null,{timeout:5000});
          assert.ok(await viewport.getByRole("option").count() < 65);
        }
        for (const [lang,word,miss] of [["grc","εἶμι","λογοζζζ"],["la","mandatus","malopqz"],
            ["en","earthquake","grantqzx"],["en-grc","river","riverqzx"]]) {
          await browse(lang,word);
          const href = await current.getAttribute("href");
          const selectedURL = new URL(href,app);
          assert.equal(selectedURL.searchParams.get("q"),word);
          assert.equal(selectedURL.searchParams.get("head") || word,await current.textContent());
          assert.equal(selectedURL.searchParams.has("entry"),false);
          assert.equal(await viewport.locator("small").count(),0);
          const before = Number(await current.getAttribute("aria-posinset"));
          await viewport.focus();
          await viewport.press("PageUp");
          assert.ok(Number(await current.getAttribute("aria-posinset")) < before);
          await viewport.press("PageDown");
          await viewport.press("ArrowDown");
          assert.equal(Number(await current.getAttribute("aria-posinset")),before+1);
          await viewport.press("ArrowUp");
          await viewport.press("Enter");
          await ready(reader);
          assert.equal(new URL(reader.url()).search,selectedURL.search);
          const articles = await reader.locator(".reading .article").evaluateAll(list => list.map(el => el.id));
          assert.ok(articles.length,lang);
          await reader.goto(app+"?"+new URLSearchParams({lang,q:word})); await ready(reader);
          assert.deepEqual(await reader.locator(".reading .article").evaluateAll(list=>list.map(el=>el.id)),articles);
          await browse(lang,miss);
          assert.ok(await reader.getByText("No matches",{exact:true}).first().isVisible());
          const neighbors = await current.evaluate(el => [el.previousElementSibling,el].map(row => row.textContent));
          const inOrder = await reader.evaluate(({lang,miss,neighbors}) => {
            const key = lang === "grc" ? VulcanusGreek.key : lang === "la" ? LexiconLookup.latinKey : LexiconLookup.englishKey;
            const cmp = new Intl.Collator(lang === "grc" ? "el" : lang === "la" ? "la" : "en",{sensitivity:"base"}).compare;
            return cmp(key(neighbors[0]),key(miss)) < 0 && cmp(key(miss),key(neighbors[1])) <= 0;
          },{lang,miss,neighbors});
          assert.ok(inOrder,lang + " insertion point for " + miss);
          const position = Number(await current.getAttribute("aria-posinset"));
          await viewport.evaluate(el => { el.scrollTop += el.clientHeight*3; });
          await reader.waitForFunction(n => Number(document.querySelector(".browse-window a").getAttribute("aria-posinset")) > n,position);
          await viewport.evaluate(el => { el.scrollTop -= el.clientHeight*6; });
          await reader.waitForFunction(n => Number(document.querySelector(".browse-window a:last-child").getAttribute("aria-posinset")) < n,position);
          await reader.getByRole("button",{name:lang.startsWith("en") ? "Related" : "Morphology",exact:true}).click();
          assert.equal(await viewport.count(),0);
          await reader.getByRole("button",{name:"Entries",exact:true}).click();
          assert.equal(Number(await current.getAttribute("aria-posinset")),position);
        }
      } finally { await fresh.close(); }
    });

    await t.test("desktop and narrow phones keep every analysis selectable and the controls inside the viewport",async () => {
      const fresh = await browser.newContext({viewport:{width:1200,height:820}});
      try {
        const reader = await fresh.newPage();
        await reader.goto(app + "?lang=la&q=malo");
        await ready(reader);
        const side = reader.locator(".side");
        assert.equal(Math.round((await side.boundingBox()).width),294);
        assert.ok(await side.locator(".morph-group:visible").count() >= 4);
        assert.equal(await reader.getByRole("heading",{name:"Direct headwords",exact:true}).count(),0);
        for (const width of [390,375,320]) {
          await reader.setViewportSize({width,height:730});
          const disclosure=reader.locator("#rail-disclosure");
          assert.equal(await disclosure.getAttribute("aria-expanded"),"false");
          await disclosure.click();
          assert.ok(await side.locator(".morph-group:visible").count()>=4);
          for (const selector of ["#nav-about","#nav-settings","#theme-switch",".submit",'[data-rail-mode="browse"]','[data-rail-mode="text"]']) {
            const box=await reader.locator(selector).boundingBox();
            assert.ok(box && box.x>=0 && box.x+box.width<=width+1,selector);
          }
          assert.equal(await reader.evaluate(()=>document.documentElement.scrollWidth),width);
          await disclosure.click();
        }
        await reader.getByRole("link",{name:"Settings",exact:true}).click();
        for (const width of [320,390]) {
          await reader.setViewportSize({width,height:730});
          const theme = await reader.locator("#theme-switch").boundingBox();
          assert.ok(theme && theme.x + theme.width <= width + 1);
          assert.equal(await reader.evaluate(() => document.documentElement.scrollWidth),width);
        }
        await reader.getByRole("checkbox",{name:"Lewis & Short",exact:true}).uncheck();
        await reader.locator("#nav-lookup").click();
        await ready(reader);
        await expandAnalyses(reader);
        await reader.getByRole("button",{name:"Entries",exact:true}).click();
        await reader.locator('.browse-window [aria-selected="true"]').click();
        await ready(reader);
        assert.equal(await reader.locator(".reading .article-body.ls").count(),0);
        assert.ok(await reader.locator(".reading .article-body.elem").count() > 0);
      } finally { await fresh.close(); }
    });

    await t.test("one viewport reaches the bottom in either sidebar mode and clamps at both ends",async () => {
      const fresh = await browser.newContext({viewport:{width:1320,height:1080}});
      try {
        const reader = await fresh.newPage();
        await reader.goto(app+"?lang=la&q=malis"); await ready(reader);
        const scroller = reader.locator("#rail-scroll");
        const button = reader.getByRole("button",{name:"Entries",exact:true});
        const geometry = () => scroller.evaluate(el => {
          const frame = el.getBoundingClientRect(), toggle = document.querySelector("[data-rail-mode]:not([hidden])").getBoundingClientRect();
          const css = getComputedStyle(el);
          return {top:frame.top,bottom:frame.bottom,left:frame.left,width:frame.width,height:el.clientHeight,
            toggle:toggle.top,gutter:css.scrollbarGutter,padding:parseFloat(css.paddingRight),overflow:css.overflowY};
        });
        const initial = await geometry();
        assert.equal(initial.bottom,1080);
        assert.ok(initial.height > 850);
        assert.equal(initial.overflow,"auto");
        assert.match(initial.gutter,/stable/);
        assert.ok(initial.padding >= 12);
        await reader.locator(".raw summary").click();
        await scroller.evaluate(el=>el.scrollTop=el.scrollHeight);
        assert.ok(await scroller.evaluate(el=>el.scrollTop > 0));
        assert.deepEqual(await geometry(),initial);
        await button.click();
        assert.deepEqual(await geometry(),initial);
        assert.equal(await scroller.getAttribute("role"),"listbox");
        await scroller.focus();
        const selected = scroller.locator('[aria-selected="true"]');
        for (const [key,edge] of [["Home","top"],["End","bottom"]]) {
          await scroller.press(key);
          const metrics = await selected.evaluate((el,edge) => {
            const viewport = document.querySelector("#rail-scroll"), r = el.getBoundingClientRect(), v = viewport.getBoundingClientRect();
            return {gap:Math.abs(r[edge]-v[edge]),position:Number(el.getAttribute("aria-posinset")),
              size:Number(el.getAttribute("aria-setsize")),space:v.left+viewport.clientWidth-r.right};
          },edge);
          assert.ok(metrics.gap < 2,key+" gap "+metrics.gap);
          assert.ok(metrics.space >= initial.padding-1);
          assert.equal(metrics.position,key === "Home" ? 1 : metrics.size);
          assert.deepEqual(await geometry(),initial);
        }
        await reader.getByRole("button",{name:"Morphology",exact:true}).click();
        assert.equal(await scroller.getAttribute("role"),"region");
        assert.deepEqual(await geometry(),initial);
        await reader.getByRole("button",{name:"Matches",exact:true}).click();
        await reader.waitForFunction(()=>document.querySelector("#rail-scroll").getAttribute("aria-busy")==="false");
        assert.equal(await scroller.getAttribute("aria-label"),"Matches");
        assert.deepEqual(await geometry(),initial);
      } finally { await fresh.close(); }
    });

    await t.test("the query, explicit citation, article and source switches have one meaning on desktop and mobile",async () => {
      for (const options of [{viewport:{width:1200,height:820}},devices[device]]) {
        const fresh=await browser.newContext(options);
        try {
          const reader=await fresh.newPage(), disclosure=reader.locator("#rail-disclosure");
          const ids=()=>reader.locator(".reading .article").evaluateAll(els=>els.map(el=>el.id.replace("article-","")));
          const search=async(lang,q)=>{await reader.goto(app+"?"+new URLSearchParams({lang,q}));await ready(reader);};
          const choose=async lemma=>{
            await expandAnalyses(reader);
            await reader.locator(".form-choice").filter({has:reader.getByText(lemma,{exact:true})}).first().click();
            await ready(reader);
          };
          const pref=async(id,on)=>{
            await reader.locator("#nav-settings").click(); await reader.locator('input[value="'+id+'"]').setChecked(on);
            await reader.locator("#nav-lookup").click(); await ready(reader);
          };
          const selected=()=>reader.locator(".form-choice[aria-current] strong").allTextContents();
          const base=["ls-27820","ls-27821","ls-27823-s1","elem-9581","elem-9582","elem-9583"];
          await search("la","feles"); assert.deepEqual(await ids(),["ls-17917","elem-6109"]);
          assert.deepEqual(await selected(),["fēlēs"]); assert.equal(await disclosure.getAttribute("aria-expanded"),"false");
          await search("la","malum"); assert.deepEqual(await ids(),base);
          assert.deepEqual(new Set(await selected()),new Set(["malum","mālum"]));
          await choose("malus"); const alternate=await ids(); assert.ok(alternate.length && alternate.every(id=>!base.includes(id)));
          assert.equal(new URL(reader.url()).searchParams.get("q"),"malum");
          await reader.locator(".query-return").click(); await ready(reader); assert.deepEqual(await ids(),base);
          await reader.goBack();await ready(reader);assert.deepEqual(await ids(),alternate);
          await reader.goForward();await ready(reader);await reader.reload();await ready(reader);assert.deepEqual(await ids(),base);
          await search("la","malis"); assert.deepEqual(await ids(),[]);assert.deepEqual(await selected(),[]);
          assert.equal(await disclosure.getAttribute("aria-expanded"),"true");
          await choose("mālle");assert.deepEqual(await ids(),["ls-27808","elem-9579"]);
          await reader.locator(".query-return").click();await ready(reader);
          await pref("gaff",true); assert.deepEqual(await ids(),["gaff-39472"]);
          assert.equal(await disclosure.getAttribute("aria-expanded"),"false");
          for (const q of ["catto","cattorum","Cattorum"]) {
            await search("la",q);assert.deepEqual(await ids(),[]);
            assert.equal(await reader.locator(".form-choice strong").filter({hasText:"Cattī"}).count(),q==="Cattorum"?1:0);
            await choose("cattus");assert.deepEqual(await ids(),["gaff-11069"]);
          }
          await pref("gaff",false);assert.deepEqual(await ids(),[]);assert.deepEqual(await selected(),["cattus"]);
          await search("la","scordisco");assert.deepEqual(await ids(),[]);await choose("scordiscus");assert.deepEqual(await ids(),[]);
          await pref("gaff",true);assert.deepEqual(await ids(),["gaff-59475"]);
          await search("la","Abanteus");assert.ok((await ids()).includes("ls-26-s2"));
          await pref("elem",false);await pref("gaff",false);assert.deepEqual(await ids(),["ls-26-s2"]);
          await reader.goto(app+"?"+new URLSearchParams({lang:"la",q:"Abanteus",entry:"ls:id-n26:s-64564e92cfec11d7985d2895"}));await ready(reader);
          assert.match(new URL(reader.url()).searchParams.get("entry"),/^ls:id-/);
          await pref("ls",false);assert.deepEqual(await ids(),[]);assert.ok(await reader.getByText("Article unavailable.",{exact:true}).isVisible());
          await pref("ls",true);assert.deepEqual(await ids(),["ls-26-s2"]);
          await search("grc","ἄν");const greek=await ids();assert.equal(greek.length,11);
          // Perseids explicitly distinguishes a)/n1 and a)/n2. Both select the same literal headword.
          assert.deepEqual(new Set(await selected()),new Set(["ἄν 1","ἄν 2"]));
          await search("grc","αν");assert.deepEqual(await ids(),greek);
          await search("grc","λύσεις");assert.deepEqual(await ids(),[]);await choose("λύσις");
          const chosen=await ids();assert.ok(chosen.includes("ubs-3097") && chosen.includes("lsj-64737"));
          await reader.reload();await ready(reader);assert.deepEqual(await ids(),chosen);
        } finally {await fresh.close();}
      }
    });

    await t.test("all eligible sidebar views stay visible and one is active on desktop and mobile",async () => {
      for (const mobile of [false,true]) {
        const fresh=await browser.newContext(mobile ? {...devices[device],colorScheme:"dark"} : {viewport:{width:1200,height:820}});
        try {
          const reader=await fresh.newPage(), rail=reader.locator("#rail-scroll"), controls=reader.locator("#rail-controls");
          const button=name=>controls.getByRole("button",{name,exact:true}), icons=new Map();
          const snapshot=async()=>[reader.url(),await reader.locator("#query").inputValue(),
            await reader.locator(".reading h1").innerText(),await reader.locator(".reading .article").evaluateAll(cards=>cards.map(c=>c.id))];
          async function check(forms,active,eligible) {
            const buttons=await controls.getByRole("button").evaluateAll(els=>els.map(b=>({
              name:b.textContent.trim(),pressed:b.getAttribute("aria-pressed"),target:b.getAttribute("aria-controls"),
              icon:b.querySelector("svg")?.innerHTML,color:getComputedStyle(b).backgroundColor,top:b.offsetTop,left:b.offsetLeft
            })));
            assert.deepEqual(buttons.map(b=>b.name),[forms,"Entries",...(eligible?["Matches"]:[])]);
            assert.deepEqual(buttons.filter(b=>b.pressed==="true").map(b=>b.name),[active]);
            assert.equal(new Set(buttons.map(b=>b.color)).size,2);
            for(const b of buttons) {
              assert.equal(b.pressed,String(b.name===active));assert.equal(b.target,"rail-scroll");assert.ok(b.icon);
              const key=b.name===forms?"forms":b.name;
              if(icons.has(key)) assert.equal(icons.get(key),b.icon);icons.set(key,b.icon);
            }
            assert.equal(await rail.getAttribute("aria-label"),active);
            assert.equal(await rail.getAttribute("role"),active===forms?"region":"listbox");
            assert.equal(await controls.getByRole("button",{name:/more/i}).count(),0);
            if(mobile) assert.equal(new Set(buttons.map(b=>b.top)).size,1);
            else assert.equal(new Set(buttons.map(b=>b.left)).size,1);
          }
          async function choose(name) { if(mobile) await button(name).tap();else await button(name).press("Enter"); }
          for(const params of [{lang:"la",q:"malis",head:"malo"},{lang:"grc",q:"μῆνις"},{lang:"en",q:"that"},{lang:"en-grc",q:"river"}]) {
            const forms=params.lang.startsWith("en")?"Related":"Morphology";
            await reader.goto(app+"?"+new URLSearchParams(params));await ready(reader);await expandAnalyses(reader);
            const before=await snapshot();await check(forms,forms,true);
            assert.equal(await rail.locator("summary").filter({hasText:"Dictionary entries"}).count(),0);
            for(const dest of ["Entries","Matches",forms,"Matches","Entries",forms]) {
              await choose(dest);await check(forms,dest,true);
              assert.ok(await rail.evaluate(el=>el===document.activeElement));assert.deepEqual(await snapshot(),before);
            }
            const disclosureLabel = forms === "Related" ? "Related words and other entries" : "Morphology and other entries";
            assert.equal(await reader.locator("#rail-disclosure span").textContent(),disclosureLabel);
            if(params.lang==="la" || params.lang==="en") {
              await choose("Matches");
              const input=reader.getByRole("combobox");await input.fill(forms==="Related"?"ox":"cum");await input.press("Enter");
              await ready(reader);await expandAnalyses(reader);await check(forms,forms,false);
              await choose("Entries");await check(forms,"Entries",false);await choose(forms);await check(forms,forms,false);
            }
          }
          assert.equal(new Set(icons.values()).size,3);
          if(mobile) {
            await reader.setViewportSize({width:320,height:740});
            await reader.evaluate(()=>document.documentElement.style.fontSize="26px");
            await reader.waitForFunction(()=>{
              const group=document.querySelector("#rail-controls"),bs=[...group.querySelectorAll("button:not([hidden])")];
              return document.documentElement.scrollWidth===320 && bs.length===3 && new Set(bs.map(b=>b.offsetTop)).size===3 &&
                bs.every(b=>b.getBoundingClientRect().right<=320);
            });
            const greek=reader.locator(".directions").getByText("From Greek",{exact:true});
            await greek.tap();await ready(reader);await expandAnalyses(reader);
            assert.ok(await button("Morphology").getAttribute("aria-pressed")==="true");
            await reader.evaluate(()=>document.documentElement.style.fontSize="");
            await reader.setViewportSize({width:390,height:844});
            await reader.waitForFunction(()=>new Set([...document.querySelectorAll("#rail-controls button:not([hidden])")].map(b=>b.offsetTop)).size===1);
          }
          // Switching away and back, browser history and a full reload take the direction's default.
          for(const [label,forms] of [["From Latin","Morphology"],["To Latin","Related"],["From Greek","Morphology"],["To Greek","Related"],["From Latin","Morphology"]]) {
            await choose("Entries");
            const direction=reader.locator(".directions").getByText(label,{exact:true});
            if(mobile) await direction.tap();else await direction.click();
            await ready(reader);await expandAnalyses(reader);await check(forms,forms,true);
          }
          await choose("Entries");await reader.goBack();await ready(reader);await expandAnalyses(reader);await check("Related","Related",true);
          await choose("Matches");await reader.goForward();await ready(reader);await expandAnalyses(reader);await check("Morphology","Morphology",true);
          await choose("Entries");await reader.reload();await ready(reader);await expandAnalyses(reader);await check("Morphology","Morphology",true);
        } finally {await fresh.close();}
      }
    });

    await t.test("both Greek sidebar lists join compounds, omit quantities and retain the printed exact articles",async () => {
      const fresh=await browser.newContext(devices[device]);
      try {
        const reader=await fresh.newPage(),rail=reader.locator("#rail-scroll");
        for(const [q,head,printed,exact] of [
          ["εὐλάβεια","ἀβλάβεια","ἀβλάβ-εια",["article-lsj-101","article-middle-25"]],
          ["soft-sandalled","ἁβροπέδιλος","ἁβρο-πέδῑλος",["article-lsj-184","article-middle-50"]]]) {
          await reader.goto(app+"?"+new URLSearchParams({lang:"grc",q}));await ready(reader);await expandAnalyses(reader);
          await reader.getByRole("button",{name:"Matches",exact:true}).click();
          const hit=rail.getByRole("option",{name:head,exact:true});await hit.waitFor();
          assert.equal(await hit.getAttribute("aria-selected"),"false");
          const url=new URL(await hit.getAttribute("href"),app);assert.equal(url.searchParams.get("head"),head);
          await hit.click();await ready(reader);assert.equal(reader.url(),url.href);
          const ids=()=>reader.locator(".reading .article").evaluateAll(els=>els.map(el=>el.id));
          assert.deepEqual(await ids(),exact);assert.ok((await reader.locator(".article-body.lsj").innerText()).includes(printed));
          await expandAnalyses(reader);assert.equal(await hit.getAttribute("aria-selected"),"true");
          await reader.getByRole("button",{name:"Entries",exact:true}).click();await hit.waitFor();
          assert.equal(await hit.getAttribute("aria-selected"),"true");assert.equal(new URL(await hit.getAttribute("href"),app).href,url.href);
          assert.equal(await rail.getByRole("option",{name:printed,exact:true}).count(),0);
          await hit.click();await ready(reader);assert.deepEqual(await ids(),exact);
        }
      } finally {await fresh.close();}
    });

    await t.test("Matches loads through the last real result on scroll, retaining its place and exact links",async () => {
      for(const options of [{viewport:{width:1200,height:820}},devices[device]]) {
        const fresh=await browser.newContext(options);
        try {
          const reader=await fresh.newPage(),reads=[];
          reader.on("request",r=>{if(/\/data\/[^/]+\/text-/.test(new URL(r.url()).pathname)) reads.push(r.url());});
          const query=async(lang,q)=>{await reader.goto(app+"?"+new URLSearchParams({lang,q}));await ready(reader);};
          const rail=reader.locator("#rail-scroll"),matches=reader.getByRole("button",{name:"Matches",exact:true});
          const open=async()=>{await expandAnalyses(reader);await matches.click();};
          const ids=()=>reader.locator(".reading .article").evaluateAll(cards=>cards.map(c=>c.id));
          const count=()=>rail.locator(".browse-space").evaluate(el=>Math.round(parseFloat(el.style.height)/parseFloat(getComputedStyle(el).lineHeight)));
          await query("en","that");const original=await ids();assert.equal(reads.length,0);
          await open();await rail.getByRole("option").first().waitFor();
          await reader.waitForFunction(()=>document.querySelector("#rail-scroll").getAttribute("aria-busy")==="false");
          const first=await count();assert.ok(first>0 && first<130);assert.ok(reads.length<20);
          assert.equal(await rail.getByRole("option").first().getAttribute("aria-setsize"),"-1");
          assert.equal(await rail.locator('[aria-selected="true"]').count(),0);
          await rail.focus();await rail.press("Enter");assert.deepEqual(await ids(),original);
          await rail.evaluate(el=>el.scrollTop=el.scrollHeight);
          await reader.waitForFunction(n=>{
            const space=document.querySelector("#rail-scroll .browse-space");
            return parseFloat(space.style.height)/parseFloat(getComputedStyle(space).lineHeight)>n;
          },first);
          const pos=await rail.evaluate(el=>{el.scrollTop=100;return el.scrollTop;});assert.ok(pos>0);
          await reader.getByRole("button",{name:"Entries",exact:true}).click();await matches.click();
          assert.ok(Math.abs(await rail.evaluate(el=>el.scrollTop)-pos)<2);
          // Scroll the actual virtual viewport until the generator reports its known final size.
          // Independent count of visible hits for “that”, grouped by navigation key
          // and excluding exact heads, in the three enabled editions in source order.
          const expectedRows = 1836 + 1912 + 5; // Riddle & Arnold, Smith & Hall, Silva
          await reader.waitForFunction(expected=>{
            const list=document.querySelector("#rail-scroll");list.scrollTop=list.scrollHeight;
            return !!list.querySelector('[aria-posinset="'+expected+'"][aria-setsize="'+expected+'"]');
          },expectedRows,{timeout:120000,polling:"raf"});
          assert.equal(await count(),expectedRows);assert.ok(await rail.getByRole("option").count()<65);
          assert.equal(await reader.locator("#match-status").isVisible(),false);
          await rail.focus();await rail.press("Home");
          const hit=rail.getByRole("option").first(),url=new URL(await hit.getAttribute("href"),app);
          await hit.click();await ready(reader);assert.equal(reader.url(),url.href);
          assert.ok((await reader.locator(".article-body").allInnerTexts()).some(body=>body.toLowerCase().includes("that")));
          await reader.locator(".query-return").click();await ready(reader);assert.deepEqual(await ids(),original);
          await query("la","abalieno");await open();
          const only=rail.getByRole("option");await reader.waitForFunction(()=>!!document.querySelector('#rail-scroll [aria-setsize="1"]'));
          assert.equal(await only.count(),1);
          await query("la","zzzzzzzzzz");await open();await reader.locator("#match-status").getByText("No matches",{exact:true}).waitFor();
          assert.equal(await rail.getByRole("option").count(),0);assert.equal(await rail.getAttribute("aria-busy"),"false");
        } finally {await fresh.close();}
      }
    });

    await t.test("delayed Matches requests cancel on another lookup and failed searches retain partial results",async()=>{
      const fresh=await browser.newContext(devices[device]);
      try {
        const reader=await fresh.newPage(),pattern=/\/data\/[^/]+\/text-[^/]+\.js/;
        let held,release;const requested=new Promise(resolve=>held=resolve),gate=new Promise(resolve=>release=resolve);

        await reader.route(pattern,async route=>{held();await gate;await route.continue().catch(()=>{});});
        await reader.goto(app+"?lang=la&q=abalieno");await ready(reader);await expandAnalyses(reader);
        await reader.getByRole("button",{name:"Matches",exact:true}).click();await requested;
        assert.equal(await reader.locator("#match-status").innerText(),"Loading matches…");
        const aborted=reader.waitForEvent("requestfailed",{predicate:r=>pattern.test(r.url())});
        const input=reader.getByRole("combobox");await input.fill("cum");await input.press("Enter");await ready(reader);
        assert.equal(await reader.locator(".reading h1").innerText(),"cum");assert.ok(await reader.locator(".article").count()>0);
        release();await reader.unrouteAll({behavior:"wait"});await expandAnalyses(reader);
        assert.equal(await reader.getByRole("button",{name:"Matches",exact:true}).count(),0);
        await aborted;
        let files=0;
        await reader.route(pattern,route=>++files<4?route.continue():route.fulfill({status:503,body:"unavailable"}));
        await reader.goto(app+"?lang=en&q=that");await ready(reader);await expandAnalyses(reader);
        await reader.getByRole("button",{name:"Matches",exact:true}).click();
        await reader.waitForFunction(()=>{const list=document.querySelector("#rail-scroll");list.scrollTop=list.scrollHeight;
          return document.querySelector("#match-status").textContent==="Could not finish loading matches.";});
        assert.ok(await reader.locator("#rail-scroll").getByRole("option").count()>0);
        assert.equal(await reader.locator('#rail-scroll [aria-setsize="-1"]').first().getAttribute("aria-selected"),"false");
        await reader.unrouteAll();await reader.reload();await ready(reader);await expandAnalyses(reader);
        await reader.getByRole("button",{name:"Matches",exact:true}).click();await reader.locator("#rail-scroll").getByRole("option").first().waitFor();
        assert.ok(!(await reader.locator("#match-status").innerText()).includes("Could not finish"));
      } finally {await fresh.close();}
    });

    await t.test("entries collapse independently by touch and keyboard",async () => {
      await page.goto(app + "?lang=la&q=motus");
      await ready(page);
      const toggles = page.locator(".entry-toggle");
      assert.equal(await toggles.count(),5);
      assert.equal(await page.locator(".article-body.ls").count(),3);
      assert.equal(await page.locator(".article-body.elem").count(),2);
      const first = toggles.first();
      const panel = page.locator("#" + await first.getAttribute("aria-controls"));
      await first.tap();
      assert.equal(await first.getAttribute("aria-expanded"),"false");
      assert.equal(await panel.isVisible(),false);
      assert.equal(await page.locator(".article-body:visible").count(),4);
      assert.ok(await page.locator(".is-collapsed .entry-identifier").isVisible());
      await first.focus();
      await first.press("Space");
      assert.ok(await panel.isVisible());
      assert.equal(await toggles.last().getAttribute("aria-expanded"),"true");
    });

    await t.test("a Latin or Greek suggestion opens the same articles as submitting the word",async () => {
      const search = page.getByRole("combobox");
      const articleIds = () => page.locator(".reading .article").evaluateAll(cards => cards.map(c => c.id));
      for (const [lang,typed,label,keyboard] of [
        ["la","precor","precor",false], ["grc","eimi","ειμι",true], ["grc","ei)mi/","εἰμί",false]
      ]) {
        const start = app + "?lang=" + lang;
        await page.goto(start);
        await search.fill(typed);
        await search.press("Enter");
        await ready(page);
        const submitted = await articleIds();
        assert.ok(submitted.length,typed);
        if (lang === "la") {
          assert.deepEqual(await page.locator(".entry-identifier").allTextContents(),["prĕcor","precor"]);
        }
        await page.goto(start);
        await search.fill(typed);
        const option = page.locator("#headwords").getByRole("option",{name:label,exact:true});
        await option.waitFor();
        assert.deepEqual(await page.locator("#headwords").getByRole("option").allTextContents(),[label]);
        if (keyboard) {
          await search.press("ArrowDown");
          await search.press("Enter");
        } else {
          await option.click();
        }
        await ready(page);
        assert.equal(new URL(page.url()).searchParams.get("q"),label);
        assert.deepEqual(await articleIds(),submitted,typed);
      }
    });

    await t.test("Greek punctuation has one navigation row and preserves printed articles and literal text matches",async () => {
      for (const options of [{viewport:{width:1200,height:820}},devices[device]]) {
        const reader = await browser.newPage(options);
        try {
          const input = reader.getByRole("combobox"), rail = reader.locator("#rail-scroll");
          const ids = () => reader.locator(".reading .article").evaluateAll(nodes=>nodes.map(node=>node.id));
          const word = "δενέμωρ", expected = ["article-lsj-24279"];
          await reader.goto(app);
          await ready(reader);
          for (const typed of [word,word+"·",word+"·"]) {
            await input.fill(typed);
            await reader.locator("#headwords").getByRole("option",{name:word,exact:true}).waitFor();
            assert.deepEqual(await reader.locator("#headwords [role=option]").allTextContents(),[word]);
            await input.press("Enter");
            await ready(reader);
            assert.equal(await input.inputValue(),typed);
            assert.equal(new URL(reader.url()).searchParams.get("q"),typed);
            assert.equal(await reader.locator(".reading h1").textContent(),word);
            assert.deepEqual(await ids(),expected);
            assert.equal(await reader.locator(".article-body.lsj .lemma").first().textContent(),word+"·");
          }
          await expandAnalyses(reader);
          await reader.getByRole("button",{name:"Entries",exact:true}).click();
          const hit = rail.getByRole("option",{name:word,exact:true});
          assert.equal(await hit.getAttribute("aria-selected"),"true");
          assert.equal(await rail.getByRole("option",{name:/δενέμωρ[··]/u}).count(),0);
          await hit.click();
          await ready(reader);
          assert.deepEqual(await ids(),expected);
          for (const entry of ["lsj:id-n24067","lsj-24279"]) {
            await reader.goto(app+"?"+new URLSearchParams({lang:"grc",q:word+"·",entry}));
            await ready(reader);
            assert.deepEqual(await ids(),expected);
            assert.equal(await reader.locator(".reading h1").textContent(),word);
            assert.equal(await reader.locator(".query-return").textContent(),"Back to "+word+"·");
          }
          await input.fill("Δένθις·");await input.press("Enter");await ready(reader);
          await expandAnalyses(reader);
          await reader.getByRole("button",{name:"Matches",exact:true}).click();
          await reader.waitForFunction(()=>!!document.querySelector('#rail-scroll [aria-setsize="1"]'));
          assert.deepEqual(await rail.getByRole("option").allTextContents(),[word]);
          assert.equal(await hit.getAttribute("aria-selected"),"false");
          await hit.click();await ready(reader);assert.deepEqual(await ids(),expected);
          assert.equal(new URL(reader.url()).searchParams.get("head"),word);
          await input.fill("αἰωρ-έω·");await input.press("Enter");await ready(reader);
          assert.deepEqual(await ids(),["article-lsj-2869","article-middle-970"]);
          await reader.locator("#nav-settings").click();
          await reader.locator('input[data-dictionary][value="lsj"]').uncheck();
          await reader.locator("#nav-lookup").click();await ready(reader);
          assert.deepEqual(await ids(),["article-middle-970"]);
        } finally { await reader.close(); }
      }
    });

    await t.test("Back to restores the literal query after choosing a Greek analysis or an article-text match",async () => {
      const reader = await browser.newPage(devices[device]);
      try {
        await reader.goto(app+"?lang=grc");
        await ready(reader);
        const input = reader.getByRole("combobox");
        const articles = () => reader.locator(".reading .article").evaluateAll(nodes => nodes.map(node => node.id));
        for (const query of ["soft-sandalled","mh=nin","μῆνιν","μῆνιν".normalize("NFD")]) {
          await input.fill(query);
          await input.press("Enter");
          await ready(reader);
          const submitted = reader.url();
          assert.deepEqual(Object.fromEntries(new URL(submitted).searchParams),{lang:"grc",q:query});
          const originalArticles = await articles();
          await expandAnalyses(reader);
          if (query === "soft-sandalled") {
            await reader.getByRole("button",{name:"Matches",exact:true}).click();
            await reader.locator("#rail-scroll").getByRole("option",{name:"ἁβροπέδιλος",exact:true}).click();
            await ready(reader);
            assert.deepEqual(await articles(),["article-lsj-184","article-middle-50"]);
          } else {
            await reader.getByRole("button",{name:"Morphology",exact:true}).click();
            await reader.locator(".form-choice").filter({has:reader.getByText("μῆνις",{exact:true})}).click();
            await ready(reader);
            assert.deepEqual(await articles(),["article-lsj-68015","article-middle-21156","article-aut-6214","article-cun-6442"]);
          }
          const link = reader.locator(".query-return");
          assert.equal(await link.textContent(),"Back to "+query);
          assert.equal(await input.inputValue(),query);
          assert.equal(new URL(await link.getAttribute("href"),reader.url()).href,submitted);
          await link.click();
          await ready(reader);
          assert.equal(reader.url(),submitted);
          assert.equal(await input.inputValue(),query);
          assert.deepEqual(await articles(),originalArticles);
          assert.equal(await link.count(),0);
        }
      } finally { await reader.close(); }
    });

    await t.test("Greek morphology works with a fresh browser and no third-party network access",async () => {
      const fresh = await browser.newContext(devices[device]);
      try {
        const reader = await fresh.newPage();
        const external = [], stemLoads = [], origin = new URL(app).origin;
        await fresh.route("**/*", route => {
          const url = new URL(route.request().url());
          if (url.origin !== origin) {
            external.push(url.href);
            return route.abort();
          }
          if (url.pathname.endsWith("/app/data/morpheus/stems.js")) stemLoads.push(url.href);
          return route.continue();
        });
        async function parse(word, expected) {
          await reader.goto(app + "?" + new URLSearchParams({lang:"grc", q:word}));
          await ready(reader);
          assert.match(await reader.locator(".morph-group").allInnerTexts().then(rows=>rows.join(" ")),expected);
        }
        await parse("μῆνιν",/μῆνις/);
        await parse("ἔλυσα",/λύω/);
        assert.ok(stemLoads.length,"The fresh reader loads the bundled same-origin stem data.");
        assert.deepEqual(external,[]);
      } finally {
        await fresh.close();
      }
    });

    await t.test("seven new editions honor defaults, saved choices and lookup directions",async () => {
      const fresh = await browser.newContext(devices[device]);
      const reader = await fresh.newPage();
      const paths = [];
      reader.on("request",r => paths.push(new URL(r.url()).pathname));
      const dictionary = id => reader.locator('input[data-dictionary][value="' + id + '"]');
      async function search(lang, word) {
        const response = await reader.goto(app + "?" + new URLSearchParams({lang,q:word}));
        assert.equal(response.status(),200);
        await ready(reader);
      }
      try {
        await reader.goto(app + "?view=settings");
        assert.deepEqual(await reader.locator(".dictionary-groups legend").allTextContents(),
          ["From Latin","To Latin","From Greek","To Greek","From Sanskrit","To Sanskrit"]);
        assert.equal(await reader.locator("input[data-dictionary]:checked").count(),16);
        for (const id of ["elem","middle","cun","ubs","wiki","mw","ap90","ae","mwe"]) assert.ok(await dictionary(id).isChecked(),id);
        for (const id of ["gaff","wikt","bailly","md","bop","gra","wiktgrc","wiktsa"]) assert.equal(await dictionary(id).isChecked(),false,id);
        await search("la","motus");
        for (const label of ["From Latin","To Latin","From Greek","To Greek","From Sanskrit","To Sanskrit"]) {
          assert.equal(await reader.getByRole("radio",{name:label,exact:true}).count(),1);
        }
        assert.equal(await reader.locator(".article-body.elem").count(),2);
        assert.equal(await reader.locator(".article-body.gaff").count(),0);
        await search("grc","λογος");
        assert.match(await reader.locator(".article-body.middle").innerText(),/word|speech/i);
        assert.match(await reader.locator(".article-body.ubs").innerText(),/word, saying, message/);
        await reader.locator(".ubs details summary").first().click();
        assert.match(await reader.locator(".ubs details[open] p").innerText(),/[A-Za-z]+ \d+:\d+/);
        await search("grc","μῆνις");
        assert.match(await reader.locator(".article-body.cun").innerText(),/wrath|anger/i);
        assert.ok((await reader.locator(".article:has(.article-body.cun)").getByRole("link",{name:"Facsimile"}).getAttribute("href")).startsWith("https://archive.org/"));
        await search("en-grc","computer");
        assert.match(await reader.locator(".article-body.wiki").innerText(),/Ὑπολογιστικὴ μηχανή/);
        await search("en-grc","integration");
        assert.match(await reader.getByText("Atticist Greek",{exact:true}).evaluate(dt => dt.nextElementSibling.textContent),/Ὁλοκλήρωσις/);
        assert.ok(!paths.some(p => /\/(bailly|gaff|wikt|wiktgrc|wiktsa)\//.test(p)),"opt-in indexes should load only after enabling them");

        await reader.goto(app + "?view=settings");
        await dictionary("ls").uncheck();
        await dictionary("bailly").check();
        await dictionary("gaff").check();
        await reader.reload();
        assert.ok(await dictionary("bailly").isChecked());
        assert.ok(await dictionary("gaff").isChecked());
        assert.equal(await dictionary("ls").isChecked(),false);
        await search("la","amo");
        assert.match(await reader.locator(".article-body.gaff").first().innerText(),/aimer/);
        assert.equal(await reader.locator(".article-body.gaff").first().getAttribute("lang"),"fr");
        assert.ok(await reader.locator(".article-body.elem").count());
        assert.equal(await reader.locator(".article-body.ls").count(),0);
        await search("grc","logos");
        assert.match(await reader.locator(".article-body.bailly").first().innerText(),/parole/);
        assert.equal(await reader.locator(".article-body.bailly").first().getAttribute("lang"),"fr");
        await reader.goto(app + "?view=settings");
        for (const id of ["lsj","aut","middle","cun","ubs"]) await dictionary(id).uncheck();
        await reader.goto(app + "?lang=grc");
        await reader.getByRole("combobox").fill("λογο");
        await reader.locator("#headwords").getByRole("option").first().waitFor();
        assert.ok((await reader.locator("#headwords").getByRole("option").allTextContents()).some(t => t.normalize("NFD").replace(/\p{M}/gu,"").startsWith("λογο")));
        await reader.goto(app + "?view=sources");
        for (const title of ["Gaffiot 2016","Bailly 2020","Middle Liddell","Cunliffe","UBS Dictionary",
          "Lewis’s Elementary Latin Dictionary","Ancient Greek Wikimedia glossary"]) {
          assert.ok(await reader.getByRole("heading",{name:title,exact:true}).isVisible(),title);
        }
      } finally { await fresh.close(); }
    });

    await t.test("Smith & Hall displays the restored print entries and excludes digit suggestions",async () => {
      const reader = await browser.newPage(devices[device]);
      try {
        await reader.goto(app + "?view=settings");
        for (const label of ["Riddle & Arnold","Morgan–Owens Silva"]) {
          await reader.getByRole("checkbox",{name:label,exact:true}).uncheck();
        }
        const bodies = reader.locator(".article-body.sh");
        const query = reader.getByRole("combobox");
        const receiptDir = process.env.VULCANUS_RECEIPT_DIR;
        const receipt = {browser:name, version:browser.version(), device, url:app, searches:{}, digitSuggestions:{}};
        if (receiptDir) await fs.mkdir(receiptDir,{recursive:true});
        async function search(term) {
          const response = await reader.goto(app + "?lang=en&q=" + encodeURIComponent(term));
          assert.equal(response.status(),200,term);
          await ready(reader);
          const articles = await reader.locator(".article:has(.article-body.sh)").evaluateAll(cards => cards.map(card => ({
            head:card.querySelector(".entry-identifier").innerText,
            id:card.querySelector(".article-source").textContent.match(/\bsh1871-[\w-]+/)[0],
            facsimile:card.querySelector(".source-link").href
          })));
          receipt.searches[term] = {url:reader.url(), status:response.status(), articles};
        }

        await search("grant");
        assert.equal(await bodies.count(),2);
        const verb = bodies.filter({hasText:"To bestow"});
        const headings = verb.locator('.level-2:has(i:text-is("by nature")) > .sense-label, .level-3:has(i:text-is("by nature")) > .sense-label');
        assert.deepEqual((await headings.allTextContents()).slice(0,2),["I.","6."]);
        const byNature = verb.locator("i").filter({hasText:/^by nature$/});
        assert.ok(await byNature.isVisible());
        receipt.release = await reader.locator(buildMeta).getAttribute("content");
        receipt.searches.grant.verb = {sectionAndSense:(await headings.allTextContents()).slice(0,2),
          phrase:await byNature.innerText(), style:await byNature.evaluate(el => getComputedStyle(el).fontStyle)};
        assert.equal(receipt.searches.grant.verb.style,"italic");
        const noun = bodies.filter({hasText:"(subs.)"});
        assert.ok(await noun.isVisible());
        assert.deepEqual(receipt.searches.grant.articles.map(a=>a.head),["grant (v.)","grant (subs.)"]);
        assert.ok(receipt.searches.grant.articles.every(a=>a.facsimile.endsWith("/page/n368/mode/1up")));
        await noun.getByRole("link",{name:"TO GRANT",exact:true}).tap();await ready(reader);
        assert.equal(new URL(reader.url()).searchParams.get("entry"),"sh:id-sh1871-013314");
        assert.equal(await bodies.count(),1);
        assert.ok(await byNature.isVisible());
        await reader.goBack();await ready(reader);
        assert.equal(await bodies.count(),2);

        await query.fill("six");
        await reader.locator("#headwords").getByRole("option",{name:"six",exact:true}).waitFor();
        for (const digit of "0123456789") {
          await query.fill(digit);
          await query.press("ArrowDown");
          receipt.digitSuggestions[digit] = await reader.locator("#headwords").getByRole("option").allTextContents();
          assert.deepEqual(receipt.digitSuggestions[digit],[],digit);
          assert.equal(await query.getAttribute("aria-expanded"),"false",digit);
        }

        await search("good-for-nothing");
        assert.equal(await bodies.count(),2);
        const definition = bodies.filter({hasText:"nēquam"});
        assert.match(await definition.innerText(),/nihil hominis esse[\s\S]*amicos habet meras nugas/);
        const reference = bodies.filter({hasText:"v. supr."});
        const good = reference.getByRole("link",{name:"GOOD",exact:true});
        await good.click();
        await ready(reader);
        assert.equal(new URL(reader.url()).searchParams.get("q"),"good (adj.)");
        assert.equal(new URL(reader.url()).searchParams.get("entry"),"sh:id-sh1871-013204");
        assert.equal(await bodies.count(),1);
        await reader.goBack();await ready(reader);
        await reference.getByRole("link",{name:"supr.",exact:true}).tap();await ready(reader);
        assert.equal(new URL(reader.url()).searchParams.get("entry"),"sh:id-sh1871-001610-d001");
        assert.equal(await bodies.count(),1);
        assert.ok(await definition.isVisible());

        await query.fill("throw back");
        await reader.locator("#headwords").getByRole("option",{name:"throw back",exact:true}).click();
        await ready(reader);
        assert.equal(await bodies.count(),1);
        assert.equal(await reader.locator(".entry-identifier").innerText(),"throw back");
        assert.match(await bodies.innerText(),/rejĭcio[\s\S]*supinum caput/);

        await reader.locator(".article .category a").tap();await ready(reader);
        assert.equal(new URL(reader.url()).searchParams.get("entry"),"sh:id-sh1871-027341");
        assert.equal(await reader.locator(".entry-identifier").innerText(),"throw (v.)");

        await search("yield");
        assert.ok((await bodies.innerText()).includes("părio, pĕpĕri, partum, 3"));

        for (const [term, expectedHeads, printedLines, definition] of [
          ["pull up",["pull in","pull out"],["— out","— up"],"vello, i, vulsum"],
          ["send into",["send in"],["— in","or into"],"immitto"],
          ["stone-quarry",["stone-pit"],["— -pit:","— -quarry:"],"lăpĭdĭcīna"]
        ]) {
          await search(term);
          assert.deepEqual(receipt.searches[term].articles.map(a => a.head),expectedHeads,term);
          if (term === "pull up") {
            assert.match(await bodies.first().innerText(),/stop or draw back/);
          }
          const shared = bodies.filter({has:reader.locator(".sh-braced-heads")});
          assert.ok((await shared.innerText()).includes(definition),term);
          const layout = await shared.locator(".sh-braced-heads").evaluate(heads => {
            const bounds = el => {
              const {left,right,top,bottom} = el.getBoundingClientRect();
              return {left,right,top,bottom};
            };
            const brace = heads.nextElementSibling;
            const definition = heads.parentElement.nextElementSibling;
            return {lines:heads.innerText.trim().split(/\s*\n\s*/), glyph:brace.textContent.trim(),
              headings:[...heads.querySelectorAll("b")].map(bounds), brace:bounds(brace),
              definition:bounds(definition)};
          });
          assert.deepEqual(layout.lines,printedLines,term);
          assert.equal(layout.glyph,"}",term);
          const [first,second] = layout.headings;
          assert.ok(first.bottom <= second.top + 1,term);
          assert.ok(layout.brace.left >= Math.max(first.right,second.right) - 1,term);
          const middle = (layout.brace.top + layout.brace.bottom) / 2;
          assert.ok(middle > (first.top + first.bottom) / 2 && middle < (second.top + second.bottom) / 2,term);
          assert.ok(layout.definition.top >= second.bottom - 1,term);
          receipt.searches[term].printedBrace = layout;
          if (receiptDir && term === "stone-quarry") {
            const imageName = name.toLowerCase() + "-stone-quarry.png";
            await reader.locator(".article").filter({has:shared}).screenshot({path:path.join(receiptDir,imageName),scale:"css"});
            receipt.searches[term].screenshot = imageName;
          }
        }

        await search("follow up");
        assert.deepEqual(receipt.searches["follow up"].articles.map(a => a.head),["follow up"]);
        const followSenses = await bodies.locator(".sense-label").allTextContents();
        assert.deepEqual(followSenses,["1.","2.","3.","4.","5.","6."]);
        receipt.searches["follow up"].senseLabels = followSenses;

        await search("spit");
        const spitVerb = bodies.filter({has:reader.getByText("v.",{exact:true})});
        const labels = await spitVerb.locator(".sense-label").evaluateAll(elements => elements.map(el => ({
          text:el.textContent, style:getComputedStyle(el).fontStyle, weight:getComputedStyle(el).fontWeight
        })));
        const compounds = labels.filter(l => l.text.startsWith("("));
        const firstCompound = labels.indexOf(compounds[0]);
        assert.deepEqual(labels.slice(firstCompound-2,firstCompound).map(l => l.text),["II.","1."]);
        assert.deepEqual(compounds.map(l => l.text),["(1.)","(2.)","(3.)","(4.)","(5.)"]);
        assert.ok(compounds.every(l => l.style === "normal" && l.weight === "400"));
        receipt.searches.spit.verbSenseLabels = labels;

        if (receiptDir) {
          receipt.checkedAt = new Date().toISOString();
          await fs.writeFile(path.join(receiptDir,name.toLowerCase()+".json"),JSON.stringify(receipt,null,2)+"\n");
        }
      } finally { await reader.close(); }
    });

    await t.test("Smith & Hall credits, proper names, corrections and direct links",async () => {
      for (const mobile of [true,false]) {
        const reader = await browser.newPage(mobile ? {...devices[device],viewport:{width:320,height:740},colorScheme:"dark"} :
          {viewport:{width:1200,height:800},colorScheme:"light"});
        const sh = reader.locator(".article:has(.article-body.sh)");
        async function open(q,entry) {
          await reader.goto(app+"?"+new URLSearchParams({lang:"en",q,...(entry && {entry})}));
          await ready(reader);
        }
        try {
          await reader.goto(app+"?view=sources");
          const notice = reader.locator(".notice").filter({has:reader.getByRole("heading",{name:"Smith & Hall",exact:true})});
          assert.match(await notice.innerText(),/8,451 entries in the Index of Proper Names/);
          assert.equal(await notice.getByText("Smith–Hall Transcription project").getAttribute("href"),
            "https://github.com/zfletch/smith-hall-transcription");
          assert.equal(await notice.getByText("CC BY 4.0",{exact:true}).getAttribute("href"),"https://creativecommons.org/licenses/by/4.0/");
          await open("Aaron");
          assert.equal(await sh.count(),1);
          assert.equal(await sh.locator(".category").textContent(),"Index of Proper Names · p. 709");
          assert.match(await sh.locator(".source-link").getAttribute("href"),/page\/n986\/mode\/1up$/);
          assert.equal(await sh.locator(".article-source a").first().getAttribute("href"),"https://github.com/zfletch/smith-hall-transcription");
          assert.match(await sh.locator(".article-source").innerText(),/CC BY 4.0 .*sh1871-proper-709-e003/);
          await open("Alasan");
          assert.equal(await sh.locator(".index-pair i").count(),2);
          assert.equal(await sh.locator(".index-brace").textContent(),"}");
          await open("Zwickau");
          assert.equal(await sh.locator(".category").textContent(),"Index of Proper Names · p. 754");
          const summary=sh.locator(".sh-editorial-apparatus summary");
          if (mobile) await summary.tap(); else await summary.press("Enter");
          assert.match(await sh.locator("details[open]").innerText(),/Cyguca → Cygnea/);
          assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          await open("grant","sh:id-sh1871-013315");
          assert.equal(await sh.locator(".entry-identifier").textContent(),"grant (subs.)");
          await reader.reload();await ready(reader);
          assert.equal(await sh.locator(".entry-identifier").textContent(),"grant (subs.)");
        } finally {await reader.close();}
      }
    });

    await t.test("Settings shares every dictionary label, direction and row layout with offline controls",async () => {
      // Use the loopback fixture so offline controls are available even during LAN review.
      for (const mobile of [false,true]) {
        const reader = await browser.newPage(mobile ? {...devices[device],viewport:{width:320,height:740},colorScheme:"dark"} :
          {viewport:{width:1180,height:840},colorScheme:"light"});
        try {
          await reader.goto(host.url+"?view=settings");
          await reader.locator(".offline-list button").first().waitFor();
          await reader.evaluate(()=>document.fonts.ready);
          const lists = await reader.locator(".settings-grid").evaluateAll(grids=>grids.map(grid=>
            [...grid.querySelectorAll("fieldset")].map(group=>{
              const legend = group.querySelector("legend");
              const title = getComputedStyle(legend);
              const {x,width} = group.getBoundingClientRect();
              return {direction:legend.textContent,x,width,font:title.font,color:title.color,
                rows:[...group.querySelectorAll(".dictionary-row")].map(row=>{
                  const style = getComputedStyle(row);
                  const label = row.querySelector("span") || row;
                  return [row.dataset.id,label.textContent,style.font,style.padding,style.borderTop,style.minHeight];
                })};
            })));
          assert.equal(lists.length,2);
          assert.deepEqual(lists[0],lists[1]);
          assert.equal(new Set(lists[0].map(group=>group.x)).size,mobile ? 1 : 2);
          const labels = Object.fromEntries(lists[0].flatMap(group=>group.rows));
          assert.equal(Object.keys(labels).length,24);
          for (const [id,name] of Object.entries({
            gaff:"Gaffiot 2016 (French)",wikt:"Wiktionary",wiktgrc:"Wiktionary",wiktsa:"Wiktionary",bailly:"Bailly 2020 (French)",lsj:"Liddell–Scott–Jones (LSJ)",
            mw:"Monier-Williams 1899",ap90:"Apte 1890",md:"Macdonell 1893",mwe:"Monier-Williams 1851",
            bop:"Bopp 1847 (Latin)",gra:"Grassmann 1873 (German)"
          })) assert.equal(labels[id],name);
          for (const [id,name] of Object.entries(labels)) {
            const row=reader.locator('[data-id="'+id+'"]');
            assert.equal(await row.getByRole("checkbox",{name,exact:true}).getAttribute("value"),id);
            assert.equal(await row.getByRole("button",{name:"Download "+name,exact:true}).getAttribute("data-edition"),id);
          }
          for (const id of ["gaff","wikt","bailly","bop","gra","wiktgrc","wiktsa"]) {
            const row=reader.locator('[data-id="'+id+'"]');
            const box = row.getByRole("checkbox",{name:labels[id],exact:true});
            assert.equal(await box.isChecked(),false);
            if (mobile) await box.tap(); else await box.press("Space");
            assert.ok(await box.isChecked());
            assert.ok(await row.getByRole("button",{name:"Download "+labels[id],exact:true}).isEnabled());
          }
          assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll(".settings label,.settings button:not([hidden])")].every(el=>el.getBoundingClientRect().height>=44)));
        } finally { await reader.close(); }
      }
    });

    await t.test("every dictionary shares its title across lists, Sources and lookup headers",async () => {
      for (const mobile of [true,false]) {
        const reader=await browser.newPage(mobile ? {...devices[device],viewport:{width:320,height:740},colorScheme:"dark"} :
          {viewport:{width:1180,height:840},colorScheme:"light"});
        try {
          await reader.goto(host.url+"?view=settings");
          const inputs=reader.locator("input[data-dictionary]");
          const labels=await inputs.evaluateAll(nodes=>Object.fromEntries(nodes.map(el=>[el.value,el.labels[0].textContent])));
          for (const box of await inputs.all()) await box.check();
          await reader.locator("#nav-sources").click();
          const titles=await reader.locator(".notice h2[data-dictionary-name]").evaluateAll(nodes=>
            Object.fromEntries(nodes.map(el=>[el.dataset.dictionaryName,el.textContent])));
          const languages={gaff:"French",bailly:"French",gra:"German",bop:"Latin"};
          for (const [id,label] of Object.entries(labels)) {
            assert.ok(titles[id],id);
            assert.doesNotMatch(titles[id],/\(\d{4}\)/);
            assert.equal(label,titles[id]+(languages[id] ? " ("+languages[id]+")" : ""),id);
          }
          const seen=new Set();
          const search=async(lang,q)=>{
            await reader.goto(host.url+"?"+new URLSearchParams({lang,q}));
            await ready(reader);
            const rows=await reader.locator(".article").evaluateAll(articles=>articles.map(article=>{
              const button=article.querySelector(".entry-toggle");
              return [article.id.split("-")[1],button.textContent,button.getAttribute("aria-label")];
            }));
            for (const [id,title,label] of rows) {
              assert.equal(title,titles[id],id);
              assert.ok(label.endsWith(", "+title),label);
              seen.add(id);
            }
            assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),q);
          };
          const citation=code=>reader.locator(".article:has(.article-body."+code+") header .category").first().innerText();
          await search("la","amo");
          for (const code of ["ls","elem","gaff"]) assert.doesNotMatch(await citation(code),/p\. /);
          await search("en","grant");
          assert.match(await citation("sh"),/p\. \d+$/);
          await search("en","computer");
          await search("grc","μῆνις");
          for (const [code,number] of [["lsj",1128],["aut",191],["cun",269]]) {
            assert.ok((await citation(code)).endsWith("p. "+number),code);
          }
          await search("grc","λόγος");
          assert.doesNotMatch(await citation("lsj"),/p\. /,"the next printed page marker is missing");
          await search("en-grc","fire");
          await search("sa","agni");
          for (const [code,locator] of [["mw","5,1"],["md","3-1"],["bop","2-b"],["gra","8"]]) {
            assert.ok((await citation(code)).endsWith("p. "+locator),code);
          }
          const toggle=reader.locator(".article:has(.article-body.mw) .entry-toggle").first();
          for (const expanded of ["false","true"]) {
            if (mobile) await toggle.tap(); else await toggle.press("Enter");
            assert.equal(await toggle.getAttribute("aria-expanded"),expanded);
            assert.equal(await toggle.innerText(),"Monier-Williams 1899");
            assert.ok((await citation("mw")).endsWith("p. 5,1"));
          }
          await search("sa","agniḥ");
          assert.ok((await citation("ap90")).endsWith("p. 10-c"));
          await search("en-sa","fire");
          assert.ok((await citation("mwe")).endsWith("p. 271-b"));
          await search("en-sa","ruffian");
          assert.equal(await citation("ae"),"","empty Cologne pc");
          assert.deepEqual(seen,new Set(Object.keys(labels)));
        } finally { await reader.close(); }
      }
    });

    await t.test("settings filter indexes, suggestions, articles and sidebar links",async () => {
      await page.goto(app + "?lang=en&q=grant");
      await ready(page);
      await expandAnalyses(page);
      await page.getByRole("button",{name:"Entries",exact:true}).click();
      const grant = page.getByRole("listbox",{name:"Entries"}).getByRole("option",{name:"grant",exact:true});
      await grant.waitFor();
      assert.equal(await grant.count(),1);
      const linkedGrant = await grant.getAttribute("href");
      assert.equal(new URL(linkedGrant,app).searchParams.get("q"),"grant");
      assert.equal(await page.locator(".article").count(),4);
      const grantLabels = await page.locator(".article:has(.article-body.ra) .entry-toggle").evaluateAll(
        buttons => buttons.map(button => button.getAttribute("aria-label")));
      assert.equal(new Set(grantLabels).size,2);
      await page.goto(app + "?lang=la&q=motus");
      await gear.click();
      assert.equal(await page.getByRole("checkbox").count(),24);
      await box("Lewis & Short").uncheck();
      await box("Lewis’s Elementary Latin Dictionary").uncheck();
      await box("Riddle & Arnold").uncheck();
      await box("Morgan–Owens Silva").uncheck();
      await box("Liddell–Scott–Jones (LSJ)").uncheck();
      await box("Woodhouse").uncheck();
      await box("Ancient Greek Wikimedia glossary").uncheck();
      await page.reload();
      assert.equal(await box("Lewis & Short").isChecked(),false);
      await lookup.click();
      await ready(page);
      assert.equal(new URL(page.url()).searchParams.get("q"),"motus");
      assert.equal(await page.locator(".article").count(),0);
      assert.ok(await page.getByRole("heading",{name:/LatMor/}).isVisible());
      await expandAnalyses(page);
      assert.equal(await page.locator("#forms-panel summary").filter({hasText:"Dictionary entries"}).count(),0);
      await page.getByRole("button",{name:"Matches",exact:true}).tap();
      await page.locator("#match-status").getByText("No dictionaries selected.",{exact:true}).waitFor();
      assert.ok(await page.getByRole("link",{name:"Choose dictionaries in Settings"}).isVisible());

      await page.goto(app + linkedGrant);
      await ready(page);
      assert.equal(await page.locator(".article-body.sh").count(),2);
      assert.equal(await page.locator(".article").count(),2);
      assert.equal(await page.locator('.side a[href*="entry=ra-"]').count(),0);
      const query = page.getByRole("combobox");
      await query.fill("earthq");
      await page.locator("#headwords").getByRole("option",{name:"earthquake",exact:true}).waitFor();
      await query.fill("computer");
      await query.press("ArrowDown");
      assert.equal(await page.locator("#headwords").getByRole("option").count(),0);
      await query.press("Enter");
      await ready(page);
      assert.ok(await page.getByText("No matches",{exact:true}).isVisible());

      await page.goto(app + "?lang=grc&q=μῆνις");
      await ready(page);
      assert.ok(await page.locator(".article-body.aut").count() > 0);
      assert.equal(await page.locator('.side a[href*="entry=lsj-"], .article-body.lsj').count(),0);
      await page.goto(app + "?lang=en-grc&q=river");
      await ready(page);
      assert.equal(await page.locator(".article").count(),0);
      await gear.click();
      await box("Smith & Hall").uncheck();
      await page.goto(app + "?lang=en&q=grant");
      await ready(page);
      assert.ok(await page.getByRole("link",{name:"Choose dictionaries in Settings"}).isVisible());

      const second = await context.newPage();
      try {
        await second.goto(app + "?view=settings");
        await second.getByRole("checkbox",{name:"Morgan–Owens Silva",exact:true}).check();
        await page.locator(".reading .miss").filter({hasText:"No matches"}).waitFor();
        await query.fill("computer");
        await page.locator("#headwords").getByRole("option",{name:"computer",exact:true}).waitFor();
      } finally { await second.close(); }
    });

    await t.test("Home Screen metadata, install button, and two automatic updates under a static subpath",async () => {
      await page.goto(host.url + "?view=settings");
      await page.waitForLoadState("networkidle");
      const manifestURL = await page.locator('link[rel="manifest"]').getAttribute("href");
      const manifest = await (await context.request.get(new URL(manifestURL,page.url()).href)).json();
      assert.equal(new URL(manifest.start_url,new URL(manifestURL,page.url())).href,host.url);
      assert.equal(manifest.display,"standalone");
      if (name === "Chromium") {
        const cdp = await context.newCDPSession(page);
        const result = await cdp.send("Page.getAppManifest");
        assert.deepEqual(result.errors,[]);
        assert.deepEqual((await cdp.send("Page.getInstallabilityErrors")).installabilityErrors,[]);
        await cdp.detach();
      }
      await page.evaluate(() => {
        const event = new Event("beforeinstallprompt",{cancelable:true});
        event.prompt = async () => {window.installInvoked = true;};
        window.dispatchEvent(event);
      });
      await page.getByRole("button",{name:"Install Vulcanus"}).click();
      assert.ok(await page.evaluate(() => window.installInvoked));
      await box("Riddle & Arnold").uncheck();
      await box("Smith & Hall").check();
      await box("Morgan–Owens Silva").check();
      await page.goto(host.url + "?lang=en&q=grant");
      await ready(page);
      await page.waitForLoadState("networkidle");
      const original = host.release.html;
      const next = "a".repeat(24);
      const query = page.getByRole("combobox");
      await query.fill("computer");
      host.release.marker = next;
      async function resume() {
        const check = page.waitForResponse(r => r.url().includes("index.html?_v=" + next));
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        await check;
        await page.waitForLoadState("networkidle");
      }
      await resume(); // Marker is new, HTML is still old.
      assert.equal(await page.locator(buildMeta).getAttribute("content"),original);
      host.release.html = next;
      await resume(); // A pending search draft survives the update check.
      assert.equal(await query.inputValue(),"computer");
      assert.equal(await page.locator(buildMeta).getAttribute("content"),original);
      await query.press("Enter");
      await page.waitForFunction(v => window.readerBuildInTest === v,next);
      await ready(page);
      assert.equal(new URL(page.url()).searchParams.get("q"),"computer");
      assert.equal(new URL(page.url()).searchParams.has("_v"),false);
      assert.ok(await page.locator(".article-body.silva").count() > 0);
      assert.ok(host.requested.some(url => url.pathname.endsWith("/si/index.js") && url.searchParams.get("v") === next));
      const final = "b".repeat(24);
      await page.waitForLoadState("networkidle");
      host.release.html = host.release.marker = final;
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await page.waitForFunction(v => window.readerBuildInTest === v,final);
      await ready(page);
      assert.equal(new URL(page.url()).searchParams.get("q"),"computer");
      await gear.click();
      assert.equal(await box("Riddle & Arnold").isChecked(),false);
    });

    await t.test("direct-file reading works without making update requests",async () => {
      const requests = [];
      page.on("request",req => requests.push(req.url()));
      await page.goto(pathToFileURL(path.join(root,"index.html")).href + "?lang=en&q=grant");
      await ready(page);
      assert.ok(await page.locator(".entry-toggle").count() > 0);
      await expandAnalyses(page);await page.getByRole("button",{name:"Matches",exact:true}).click();
      await page.getByRole("listbox",{name:"Matches"}).getByRole("option").first().waitFor();
      await gear.click();
      assert.equal(await page.getByRole("checkbox").count(),24);
      assert.equal(requests.some(url => url.includes("release.json") || /^https?:/.test(url)),false);
      assert.deepEqual(errors,[]);
    });
  });
}
