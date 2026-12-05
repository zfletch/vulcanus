// Optional integration suite. Run with playwright-core and its Chromium and WebKit browsers installed.
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const {chromium, webkit, devices} = require("playwright-core");

const root = path.resolve(__dirname,"..");
const prefix = "/vulcanus/";
const buildMeta = 'meta[name="vulcanus-release"]';
const types = {".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".png":"image/png",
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

    await t.test("entries collapse independently by touch and keyboard",async () => {
      await page.goto(app + "?lang=la&q=motus");
      await ready(page);
      const toggles = page.locator(".entry-toggle");
      assert.equal(await toggles.count(),4);
      assert.equal(await page.locator(".article-body.ls").count(),2);
      assert.equal(await page.locator(".article-body.elem").count(),2);
      const first = toggles.first();
      const panel = page.locator("#" + await first.getAttribute("aria-controls"));
      await first.tap();
      assert.equal(await first.getAttribute("aria-expanded"),"false");
      assert.equal(await panel.isVisible(),false);
      assert.equal(await page.locator(".article-body:visible").count(),3);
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
        const option = page.getByRole("option",{name:label,exact:true});
        await option.waitFor();
        assert.deepEqual(await page.getByRole("option").allTextContents(),[label]);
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

    await t.test("Greek parsing reuses downloaded stem data across page loads",async () => {
      const fresh = await browser.newContext(devices[device]);
      try {
        const reader = await fresh.newPage();
        const downloads = [];
        reader.on("request",request => {
          const url = new URL(request.url());
          if (url.hostname === "raw.githubusercontent.com") downloads.push(url.pathname);
        });
        async function parse(word, expected) {
          await reader.goto(app + "?" + new URLSearchParams({lang:"grc", q:word}));
          await ready(reader);
          assert.match(await reader.locator(".morph-group").first().innerText(),expected);
        }
        await parse("μῆνιν",/μῆνις/);
        const firstLookup = downloads.length;
        await parse("ἔλυσα",/λύω/);
        assert.equal(downloads.length,firstLookup,"the second document should reuse the Greek stem data");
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
          ["From Latin","To Latin","From Greek","To Greek"]);
        assert.equal(await reader.locator("input[data-dictionary]:checked").count(),12);
        for (const id of ["elem","middle","cun","ubs","wiki"]) assert.ok(await dictionary(id).isChecked(),id);
        for (const id of ["gaff","bailly"]) assert.equal(await dictionary(id).isChecked(),false,id);
        await search("la","motus");
        for (const label of ["From Latin","To Latin","From Greek","To Greek"]) {
          assert.equal(await reader.getByRole("radio",{name:label,exact:true}).count(),1);
        }
        assert.equal(await reader.locator(".article-body.elem").count(),2);
        assert.equal(await reader.locator(".article-body.gaff").count(),0);
        await search("grc","λογος");
        assert.match(await reader.locator(".article-body.middle").innerText(),/word|speech/i);
        assert.match(await reader.locator(".article-body.ubs").innerText(),/word, saying, message/);
        await reader.locator(".ubs details summary").first().click();
        assert.match(await reader.locator(".ubs details[open] p").innerText(),/[A-Za-z]+ \d+:\d+/);
        await search("grc","μῆνιν");
        assert.match(await reader.locator(".article-body.cun").innerText(),/wrath|anger/i);
        assert.ok((await reader.locator(".article:has(.article-body.cun)").getByRole("link",{name:"Facsimile"}).getAttribute("href")).startsWith("https://archive.org/"));
        await search("en-grc","computer");
        assert.match(await reader.locator(".article-body.wiki").innerText(),/Ὑπολογιστικὴ μηχανή/);
        await search("en-grc","integration");
        assert.match(await reader.getByText("Atticist Greek",{exact:true}).evaluate(dt => dt.nextElementSibling.textContent),/Ὁλοκλήρωσις/);
        assert.ok(!paths.some(p => /\/(bailly|gaff)\//.test(p)),"opt-in indexes should load only after enabling them");

        await reader.goto(app + "?view=settings");
        await dictionary("ls").uncheck();
        await dictionary("bailly").check();
        await dictionary("gaff").check();
        await reader.reload();
        assert.ok(await dictionary("bailly").isChecked());
        assert.ok(await dictionary("gaff").isChecked());
        assert.equal(await dictionary("ls").isChecked(),false);
        await search("la","amamus");
        assert.match(await reader.locator(".article-body.gaff").first().innerText(),/aimer/);
        assert.ok(await reader.locator(".article-body.elem").count());
        assert.equal(await reader.locator(".article-body.ls").count(),0);
        await search("grc","logos");
        assert.match(await reader.locator(".article-body.bailly").first().innerText(),/parole/);
        await reader.goto(app + "?view=settings");
        for (const id of ["lsj","aut","middle","cun","ubs"]) await dictionary(id).uncheck();
        await reader.goto(app + "?lang=grc");
        await reader.getByRole("combobox").fill("λογο");
        await reader.getByRole("option").first().waitFor();
        assert.ok((await reader.getByRole("option").allTextContents()).some(t => t.normalize("NFD").replace(/\p{M}/gu,"").startsWith("λογο")));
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
            facsimile:card.querySelector(".article-source a").href
          })));
          receipt.searches[term] = {url:reader.url(), status:response.status(), articles};
        }

        await search("grant");
        assert.equal(await bodies.count(),2);
        const verb = bodies.filter({hasText:"To bestow"});
        const headings = verb.locator('.level-2, .level-3:has(i:text-is("by nature"))');
        assert.deepEqual((await headings.locator(".sense-label").allTextContents()).slice(0,2),["I.","6."]);
        const byNature = verb.locator("i").filter({hasText:/^by nature$/});
        assert.ok(await byNature.isVisible());
        receipt.release = await reader.locator(buildMeta).getAttribute("content");
        receipt.searches.grant.verb = {sectionAndSense:(await headings.locator(".sense-label").allTextContents()).slice(0,2),
          phrase:await byNature.innerText(), style:await byNature.evaluate(el => getComputedStyle(el).fontStyle)};
        assert.equal(receipt.searches.grant.verb.style,"italic");
        assert.ok(await bodies.filter({hasText:"(subs.)"}).isVisible());

        await query.fill("six");
        await reader.getByRole("option",{name:"six",exact:true}).waitFor();
        for (const digit of "0123456789") {
          await query.fill(digit);
          await query.press("ArrowDown");
          receipt.digitSuggestions[digit] = await reader.getByRole("option").allTextContents();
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
        assert.equal(new URL(reader.url()).searchParams.get("q"),"good");

        await query.fill("throw back");
        await reader.getByRole("option",{name:"throw back",exact:true}).click();
        await ready(reader);
        assert.equal(await bodies.count(),1);
        assert.equal(await reader.locator(".entry-identifier").innerText(),"throw back");
        assert.match(await bodies.innerText(),/rejĭcio[\s\S]*supinum caput/);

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
            let start = brace.nextSibling;
            while (start && !start.textContent.trim()) start = start.nextSibling;
            const range = document.createRange();
            if (start.nodeType === Node.TEXT_NODE) {
              const offset = start.textContent.search(/\S/);
              range.setStart(start,offset);
              range.setEnd(start,offset + 1);
            } else {
              range.selectNodeContents(start);
            }
            return {lines:heads.innerText.trim().split(/\s*\n\s*/), glyph:brace.textContent.trim(),
              headings:[...heads.querySelectorAll("b")].map(bounds), brace:bounds(brace),
              definitionLeft:range.getClientRects()[0].left};
          });
          assert.deepEqual(layout.lines,printedLines,term);
          assert.equal(layout.glyph,"}",term);
          const [first,second] = layout.headings;
          assert.ok(first.bottom <= second.top + 1,term);
          assert.ok(layout.brace.left >= Math.max(first.right,second.right) - 1,term);
          const middle = (layout.brace.top + layout.brace.bottom) / 2;
          assert.ok(middle > (first.top + first.bottom) / 2 && middle < (second.top + second.bottom) / 2,term);
          assert.ok(layout.definitionLeft >= layout.brace.right - 1,term);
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

    await t.test("settings filter indexes, suggestions, articles and sidebar links",async () => {
      await page.goto(app + "?lang=en&q=grant");
      await ready(page);
      const raEntries = page.locator('.side a[href*="entry=ra-"]');
      const linkedGrant = await raEntries.first().getAttribute("href");
      const grantLabels = await page.locator(".article:has(.article-body.ra) .entry-toggle").evaluateAll(
        buttons => buttons.map(button => button.getAttribute("aria-label")));
      assert.equal(new Set(grantLabels).size,2);
      await page.goto(app + "?lang=la&q=motus");
      await gear.click();
      assert.equal(await page.getByRole("checkbox").count(),14);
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
      assert.equal(await page.locator(".morph-entries a").count(),0);
      assert.ok(await page.getByRole("link",{name:"Choose dictionaries in Settings"}).isVisible());

      await page.goto(app + linkedGrant);
      await ready(page);
      assert.equal(await page.locator(".article-body.sh").count(),2);
      assert.equal(await page.locator(".article").count(),2);
      assert.equal(await page.locator('.side a[href*="entry=ra-"]').count(),0);
      const query = page.getByRole("combobox");
      await query.fill("earthq");
      await page.getByRole("option",{name:"earthquake",exact:true}).waitFor();
      await query.fill("computer");
      await query.press("ArrowDown");
      assert.equal(await page.getByRole("option").count(),0);
      await query.press("Enter");
      await ready(page);
      assert.ok(await page.getByText("No matching entry.",{exact:true}).isVisible());

      await page.goto(app + "?lang=grc&q=μῆνιν");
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
        await page.locator(".reading .miss").filter({hasText:"No matching entry."}).waitFor();
        await query.fill("computer");
        await page.getByRole("option",{name:"computer",exact:true}).waitFor();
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
      await gear.click();
      assert.equal(await page.getByRole("checkbox").count(),14);
      assert.equal(requests.some(url => url.includes("release.json") || /^https?:/.test(url)),false);
      assert.deepEqual(errors,[]);
    });
  });
}
