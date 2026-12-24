// Run on a freshly staged Pages directory. The site is never deployed by these tests.
const {test} = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const http = require("node:http");
const {chromium,webkit,devices} = require("playwright-core");
const {serve} = require("./offline-fixture.cjs");
const {revision,checkWebfonts} = require("./webfonts.cjs");

const site = process.env.VULCANUS_OFFLINE_SITE;
const evidence = process.env.VULCANUS_OFFLINE_SCREENSHOTS;
const ready = p => p.waitForFunction(() => document.querySelector(".reading") &&
  !document.querySelector("#content").hasAttribute("aria-busy"));
const checksum = (p,url) => p.evaluate(async name => {
  const res = await fetch(name);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await res.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("");
},url);

for (const [name,engine,device] of [["Android Chromium",chromium,"Pixel 7"],["iPhone WebKit",webkit,"iPhone 13"]]) {
  test(name + " offline dictionaries",{skip:!site,timeout:480000},async t => {
    const host = await serve(site), {url,control,manifest} = host;
    const profile = await fs.mkdtemp(path.join(os.tmpdir(),"vulcanus-offline-profile-"));
    const deny = http.createServer((req,res) => res.destroy());
    deny.on("connect",(_req,socket) => socket.destroy());
    await new Promise(resolve => deny.listen(0,"127.0.0.1",resolve));
    let context, page;
    t.after(async () => {
      await context?.close(); await host.close();
      await new Promise(resolve=>{deny.close(resolve);deny.closeAllConnections();});
      await fs.rm(profile,{recursive:true,force:true});
    });
    async function launch(disconnected) {
      await context?.close();
      control.disconnected = disconnected;
      const options = {...devices[device],ignoreHTTPSErrors:true,
        colorScheme:engine === webkit ? "light" : "dark",serviceWorkers:"allow"};
      if (engine === chromium) options.args = ["--ignore-certificate-errors"];
      // The WebKit inspector's offline override rejects even local SW responses before fetch dispatch.
      // Deny every outbound origin in this process, and drop connections at the app's loopback origin.
      if (disconnected && engine === webkit) options.proxy = {
        server:"http://127.0.0.1:"+deny.address().port,bypass:"127.0.0.1,localhost"};
      context = await engine.launchPersistentContext(profile,options);
      if (disconnected && engine === chromium) await context.setOffline(true);
      page = context.pages()[0] || await context.newPage();
    }
    const row = id => page.locator('.offline-edition[data-id="'+id+'"]');
    const button = (id,op) => row(id).locator('button[data-action="'+op+'"]');
    async function settings(query = "lang=en-grc&q=oxygen") {
      const response = await page.goto(url+"?"+query+"&view=settings");
      await page.locator(".offline-list button").first().waitFor();
      return response;
    }
    async function download(id) {
      await button(id,"download").click();
      await button(id,"remove").waitFor({timeout:90000});
      await page.waitForFunction(key => document.querySelector('.offline-edition[data-id="'+key+'"] small')?.textContent.includes("Ready offline") &&
        !document.querySelector('.offline-edition[data-id="'+key+'"] button').disabled,id,{timeout:90000});
    }
    async function checkActions() {
      const result = await page.evaluate(()=>{
        const labels = new Map([...document.querySelectorAll("input[data-dictionary]")].map(box=>[box.value,box.labels[0].textContent]));
        return [...document.querySelectorAll(".offline-edition button")].every(btn=>
          btn.getAttribute("aria-label") === btn.textContent+" "+labels.get(btn.dataset.edition) &&
          btn.closest(".offline-edition").querySelector("span").textContent === labels.get(btn.dataset.edition) &&
          btn.getBoundingClientRect().height>=44) && document.documentElement.scrollWidth<=innerWidth;
      });
      assert.equal(result,true,"Offline controls use the visible dictionary names and fit the viewport");
    }
    async function saved() {
      return page.locator(".offline-edition").evaluateAll(rows => rows.filter(r=>r.querySelector("small").textContent.includes("Ready offline")).map(r=>r.dataset.id).sort());
    }
    async function lookup(lang,q,id,head) {
      const response = await page.goto(url+"?"+new URLSearchParams(head ? {lang,q,head} : {lang,q}));
      assert.equal(response.status(),200);
      await ready(page);
      if (id) assert.ok(await page.locator(".article-body."+id).count(),name+" "+lang+" "+q+" "+id);
      return response;
    }
    async function evict(hash) {
      await page.evaluate(async hash => {
      const db = await new Promise((ok,no)=>{const req=indexedDB.open("vulcanus-offline-v1:"+new URL("./",location.href).pathname);req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
      const tx=db.transaction("assets","readwrite");tx.objectStore("assets").delete(hash);
      await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error);});db.close();
    },hash);
    }
    async function capture(filename) {
      if (!evidence) return;
      await page.locator("#offline-editions").evaluate(el=>window.scrollTo(0,scrollY+el.getBoundingClientRect().top-document.querySelector(".masthead").offsetHeight-8));
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth === innerWidth),true);
      await page.screenshot({path:path.join(evidence,filename),scale:"css"});
    }

    await launch(false);
    await settings();
    assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller),null,"Saving dictionaries is opt-in");
    assert.equal(await page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration())),false);
    assert.equal(await row("wiki").count(),1);
    const editionCount=Object.keys(manifest.editions).length;
    assert.equal(await page.locator("#offline-editions button").count(),editionCount+1);
    assert.equal(await page.getByRole("checkbox").count(),editionCount);
    assert.match(await page.locator(".offline-controls").innerText(),/MB/);
    control.fail = manifest.editions.wiki[4][0];
    await button("wiki","download").click();
    const discard = page.getByRole("button",{name:"Discard partial download"});
    await discard.waitFor({timeout:90000});
    assert.deepEqual(await saved(),[]);
    await discard.click(); await discard.waitFor({state:"detached"});
    control.fail = null;
    await download("wiki");
    assert.deepEqual(await saved(),["wiki"]);
    // Stop partway through a second edition. Its index and successful blocks can be reused.
    control.fail = manifest.editions.ra[15][0];
    await button("ra","download").click();
    await page.waitForFunction(()=>/Could not download|interrupted/i.test(document.querySelector(".offline-status").textContent));
    assert.deepEqual(await saved(),["wiki"]);
    assert.equal(await button("ra","remove").count(),0);
    control.fail = null;
    const retryStart = control.requests.length;
    await download("ra");
    assert.ok(!control.requests.slice(retryStart).some(r=>r.name==="app/data/ra/index.js"),"Reuse the interrupted download's verified index");
    await download("elem"); await download("ubs");
    assert.deepEqual(await saved(),["elem","ra","ubs","wiki"]);
    // An offline download and a dictionary preference have independent lifetimes.
    await page.locator('input[data-dictionary][value="wiki"]').uncheck();
    await page.reload(); await button("wiki","remove").waitFor();
    assert.equal(await page.locator('input[data-dictionary][value="wiki"]').isChecked(),false);
    await page.locator('input[data-dictionary][value="wiki"]').check();
    await capture(engine === webkit ? "Vulcanus-offline-iPhone.png" : "Vulcanus-offline-Android.png");

    await lookup("en","river","ra");
    assert.ok(await page.locator(".article-body.sh").count(),"The open tab has also loaded an online-only index");
    control.disconnected=true;
    await page.getByRole("combobox").fill("earthquake");
    await page.getByRole("combobox").press("Enter");
    await ready(page);
    assert.ok(await page.locator(".article-body.ra").count());
    assert.equal(await page.locator(".article-body.sh").count(),0);
    await launch(true);
    const cold = await settings();
    assert.ok(cold.fromServiceWorker(),"Fresh process served its shell from the worker");
    assert.deepEqual(await saved(),["elem","ra","ubs","wiki"]);
    assert.equal(await page.locator(".build-version").innerText(),"Version "+revision);
    await checkWebfonts(page);
    const nav = page.getByRole("navigation",{name:"Main navigation"});
    const about = nav.getByRole("link",{name:"About",exact:true});
    await about.click();
    await page.locator(".about").waitFor();
    assert.ok((await page.reload()).fromServiceWorker());
    await page.locator(".about").waitFor();
    assert.equal(await nav.getByRole("link").count(),4);
    assert.equal(await about.getAttribute("aria-current"),"page");
    assert.equal(await page.locator(".build-version").innerText(),"Version "+revision);
    await nav.getByRole("link",{name:"Settings",exact:true}).click();
    await button("wiki","remove").waitFor();
    const previousShell = await checksum(page,"index.html");
    async function openRail() {
      const d=page.locator("#rail-disclosure");
      if (await d.getAttribute("aria-expanded")==="false") await d.click();
    }
    for (const [lang,word,edition,lemma] of [["la","malis","elem","mālle"],["grc","λύσεις","ubs","λύσις"]]) {
      const response=await lookup(lang,word);
      assert.ok(response.fromServiceWorker());
      assert.equal(await page.locator(".article").count(),0);
      assert.equal(await page.locator("#rail-disclosure").getAttribute("aria-expanded"),"true");
      await page.locator(".form-choice").filter({has:page.getByText(lemma,{exact:true})}).first().click();await ready(page);
      assert.ok(await page.locator(".article-body."+edition).count());
      const ids=()=>page.locator(".reading .article").evaluateAll(els=>els.map(el=>el.id));
      const selected=await ids();
      assert.equal(new URL(page.url()).searchParams.get("q"),word);
      await page.reload();await ready(page);assert.deepEqual(await ids(),selected);
      await page.locator(".query-return").click();await ready(page);assert.deepEqual(await ids(),[]);
    }
    await page.goto(url+"?lang=la&q=malis&entry=ls%3Aid-n27761");await ready(page);
    assert.ok(await page.getByText("Article unavailable.",{exact:true}).isVisible());
    await settings();await page.goto(url);await ready(page);
    assert.equal(new URL(page.url()).searchParams.get("entry"),"ls:id-n27761");
    assert.ok(await page.getByText("Article unavailable.",{exact:true}).isVisible());
    for (const [lang,query,edition,head] of [["la","amabant","elem","amo"],["grc","λόγου","ubs","λόγος"],["en","river","ra"],["en-grc","oxygen","wiki"]]) {
      const response=await lookup(lang,query,edition,head);
      assert.ok(response.fromServiceWorker());
      await openRail();
      if (head) {
        assert.ok(await page.locator(".morph-group.selected").count());
      }
      await page.getByRole("button",{name:"Entries",exact:true}).tap();
      const list=page.getByRole("listbox",{name:"Entries"});
      const option=list.locator('[aria-selected="true"]');
      await option.waitFor();const before=Number(await option.getAttribute("aria-posinset"));
      await list.focus();await list.press("ArrowDown");
      assert.equal(Number(await option.getAttribute("aria-posinset")),before+1,lang+" "+query);
      const target=await option.getAttribute("href");
      await list.press("Enter");await ready(page);
      assert.equal(new URL(page.url()).search,new URL(target,url).search,lang+" "+query);
      assert.equal(new URL(page.url()).searchParams.get("q"),query);
      assert.ok(await page.locator(".reading .article").count());
      assert.ok((await page.reload()).fromServiceWorker());await ready(page);
    }
    await lookup("en","that");
    await openRail();
    await page.getByRole("button",{name:"Matches",exact:true}).click();
    const textList=page.getByRole("listbox",{name:"Matches"});
    const textHit=textList.getByRole("option").first();
    await textHit.waitFor();const target=await textHit.getAttribute("href");
    assert.equal(await textList.locator('[aria-selected="true"]').count(),0);
    const loadedRows=()=>page.locator("#headword-panel .browse-space").evaluate(el=>Math.round(parseFloat(el.style.height)/parseFloat(getComputedStyle(el).lineHeight)));
    const firstCount=await loadedRows();
    await textList.evaluate(el=>el.scrollTop=el.scrollHeight);
    await page.waitForFunction(n=>{const space=document.querySelector("#headword-panel .browse-space");
      return Math.round(parseFloat(space.style.height)/parseFloat(getComputedStyle(space).lineHeight))>n;},firstCount);
    await textList.evaluate(el=>el.scrollTop=0);
    const loaded=await loadedRows();
    await page.getByRole("button",{name:"Related",exact:true}).tap();
    assert.ok(await page.getByRole("region",{name:"Related"}).isVisible());
    await page.getByRole("button",{name:"Entries",exact:true}).tap();
    assert.ok(await page.getByRole("listbox",{name:"Entries"}).isVisible());
    await page.getByRole("button",{name:"Matches",exact:true}).tap();
    assert.ok(await loadedRows()>=loaded);
    assert.equal(await textHit.getAttribute("href"),target);
    await textHit.click();await ready(page);
    assert.equal(new URL(page.url()).search,new URL(target,url).search);
    const expected=await page.locator(".reading .article").evaluateAll(els=>els.map(el=>el.id));
    assert.ok(expected.length && await page.locator(".article-body.ra").count());
    await settings();
    await launch(true);
    assert.ok((await page.goto(url)).fromServiceWorker());await ready(page);
    assert.equal(new URL(page.url()).search,new URL(target,url).search);
    assert.deepEqual(await page.locator(".reading .article").evaluateAll(els=>els.map(el=>el.id)),expected);
    await page.getByRole("link",{name:"Sources",exact:true}).click();
    assert.ok(await page.locator(".sources").isVisible());
    const fontLicenses = await page.locator("#font-licenses a").evaluateAll(links =>
      Promise.all(links.map(async link => (await (await fetch(link.href)).text()).includes("SIL OPEN FONT LICENSE"))));
    assert.deepEqual(fontLicenses,[true,true,true]);
    const localRights = await page.evaluate(async()=>{
      const read = async path=>(await fetch("sources/smith-hall/"+path)).text();
      return [(await read("RIGHTS.md")).includes("Creative Commons Attribution 4.0 International"),
        (await read("LICENSE")).includes("Attribution 4.0 International"),
        (await read("LICENSE.upstream")).includes("CC0"),(await read("emendations.jsonl")).trim().split("\n").length];
    });
    assert.deepEqual(localRights,[true,true,true,288]);
    const license = await page.evaluate(async()=>{const r=await fetch("LICENSE");return r.ok && (await r.text()).includes("Copyright (c) 2026 Zachary Fletcher");});
    assert.ok(license,"The offline copy includes the software license");
    await settings();
    await page.locator('input[data-dictionary][value="wiki"]').uncheck();
    await page.goto(url+"?lang=en-grc&q=hydrogen"); await ready(page);
    assert.equal(await page.locator(".article-body.wiki").count(),0);
    await settings(); await page.locator('input[data-dictionary][value="wiki"]').check();

    // Simulate selective eviction in the browser's real data store. A single absent block invalidates its edition.
    const lost = manifest.editions.wiki.at(-1);
    await evict(lost[2]);
    await settings();
    assert.match(await row("wiki").innerText(),/Incomplete/);
    assert.equal(await button("wiki","download").innerText(),"Repair");
    await checkActions();
    assert.ok(!(await saved()).includes("wiki"));
    await launch(false); await settings();
    const repairStart=control.requests.length;
    await download("wiki");
    assert.deepEqual(control.requests.slice(repairStart).filter(r=>r.name.startsWith("app/data/wiki/")).map(r=>r.name),[lost[0]]);

    if (engine === chromium) {
      // Chromium's DevTools origin override does not constrain this worker's storage partition.
      // Inject both quota outcomes into the isolated browser worker, without filling the user's disk.
      const worker=context.serviceWorkers().find(w=>w.url().endsWith("/offline-worker.js"));
      assert.ok(worker);
      for (const fault of ["estimate","write"]) {
        await worker.evaluate(mode=>{
          if (mode==="estimate") {
            const estimate=navigator.storage.estimate.bind(navigator.storage);
            navigator.storage.estimate=async()=>({usage:1,quota:2});
            self.restoreTestStorage=()=>{navigator.storage.estimate=estimate;};
          } else {
            const put=IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put=function(...args) {
              if (this.name==="assets") throw new DOMException("test storage limit","QuotaExceededError");
              return put.apply(this,args);
            };
            self.restoreTestStorage=()=>{IDBObjectStore.prototype.put=put;};
          }
        },fault);
        await button("lsj","download").click();
        await page.waitForFunction(()=>/Insufficient storage/.test(document.querySelector(".offline-status").textContent) &&
          !document.querySelector('[data-id="lsj"] button').disabled);
        assert.deepEqual(await saved(),["elem","ra","ubs","wiki"]);
        await worker.evaluate(()=>{self.restoreTestStorage();delete self.restoreTestStorage;});
      }
    }
    // A corrupt candidate cannot supersede the readable offline generation.
    control.upgraded=true; control.corrupt="app/style.css";
    await page.locator("#nav-sources").click();
    await page.getByRole("link",{name:"Settings",exact:true}).click();
    await page.waitForFunction(()=>/did not match/.test(document.querySelector(".offline-status").textContent));
    assert.equal(await checksum(page,"index.html"),previousShell);
    await launch(true); await lookup("en-grc","hydrogen","wiki");
    assert.equal(await page.locator('meta[name="vulcanus-release"]').getAttribute("content"),host.original);
    assert.equal(await page.locator(".build-version").innerText(),"Version "+revision);
    const upgradeStart=control.requests.length;
    control.corrupt=null; control.disconnected=false;
    const oldTab=page;
    page=await context.newPage();
    if (engine === chromium) await context.setOffline(false);
    await page.goto(url+"?lang=en-grc&q=hydrogen&view=settings");
    await page.waitForFunction(v=>document.querySelector('meta[name="vulcanus-release"]').content===v,host.next,{timeout:60000});
    await button("wiki","remove").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("q"),"hydrogen");
    assert.deepEqual(await saved(),["elem","ra","ubs","wiki"]);
    assert.notEqual(await checksum(page,"index.html"),previousShell);
    assert.equal(await page.locator(".build-version").innerText(),"Version "+host.nextRevision);
    const oldHtml = await page.evaluate(async version=>(await fetch("index.html?v="+version)).text(),host.original);
    assert.ok(oldHtml.includes(">Version "+revision+"</footer>"));
    const beforeFonts = control.requests.length;
    for (const url of host.fontPaths) assert.equal(await checksum(page,url),host.fontHash);
    assert.ok(!control.requests.slice(beforeFonts).some(req=>host.fontPaths.includes(req.name)),
      "Both an older open tab and the new release can use their verified font without a download");
    assert.equal(await checksum(page,"index.html?v="+host.original),previousShell,"An open old reader can request its exact shell");
    await oldTab.close();
    const updates=control.requests.slice(upgradeStart).filter(r=>/app\/data\/[^/]+\/(?:text-)?[a-f0-9]{20}\.js$/.test(r.name));
    assert.equal(updates.length,0,"Unchanged article blocks are never redownloaded for this update");

    await page.locator('.offline-controls button[data-edition="*"]').click();
    await page.waitForFunction(()=>{const p=document.querySelector(".offline-progress");return p&&!p.hidden&&p.value>0&&p.value<p.max;},null,{timeout:90000});
    if (engine === chromium) await capture("Vulcanus-offline-progress.png");
    await page.waitForFunction(count=>document.querySelectorAll('.offline-edition button[data-action="remove"]').length===count &&
      document.querySelector(".offline-progress").hidden,editionCount,{timeout:240000});
    assert.deepEqual(await saved(),Object.keys(manifest.editions).sort());
    const usage=await page.evaluate(async()=>{const {usage,quota}=await navigator.storage.estimate();return {usage,quota};});
    await checkActions();
    t.diagnostic(name+" browser storage after Download all "+JSON.stringify(usage));
    assert.equal(await page.locator('input[data-dictionary][value="bailly"]').isChecked(),false);
    const wikt = 'input[data-dictionary][value="wikt"]';
    assert.equal(await page.locator(wikt).isChecked(),false);
    await page.locator(wikt).check();
    await launch(true);
    assert.ok((await lookup("la","amo","wikt")).fromServiceWorker());
    const verb = page.locator(".wikt").filter({hasText:"to love"});
    assert.equal(await verb.locator("details[open]").count(),0);
    await verb.getByText("Etymology",{exact:true}).tap();
    assert.match(await verb.locator(".etym").innerText(),/Proto-Italic/);
    await verb.getByText("Conjugation",{exact:true}).tap();
    assert.match(await verb.locator(".paradigm").innerText(),/amābāmus/);
    assert.ok((await page.reload()).fromServiceWorker());await ready(page);
    assert.equal(await page.locator(".article-body.wikt").count(),2);
    assert.equal(await verb.locator("details[open]").count(),0);
    await lookup("la","canis","wikt");
    const dog = page.locator(".article-body.wikt").filter({hasText:"a dog, a hound"});
    await dog.getByText("Alternative forms",{exact:true}).tap();
    await dog.getByText("Pronunciation",{exact:true}).tap();
    assert.match(await dog.innerText(),/canēs/);
    assert.match(await dog.innerText(),/ˈka.nɪs/);
    await settings();
    await page.locator(wikt).uncheck();
    const companion=id=>page.locator('input[data-dictionary][value="'+id+'"]');
    for(const id of ["wiktgrc","wiktsa"]) {
      assert.equal(await companion(id).isChecked(),false);
      await companion(id).check();
    }
    await launch(true);
    assert.ok((await lookup("grc","λογος","wiktgrc")).fromServiceWorker());
    const greek=page.locator(".article-body.wiktgrc");
    assert.equal(await greek.locator("details[open]").count(),0);
    await greek.getByText("Declension",{exact:true}).tap();
    assert.match(await greek.innerText(),/λόγοι/);
    assert.ok((await lookup("grc","καλέω","wiktgrc")).fromServiceWorker());
    await greek.getByText("Conjugation",{exact:true}).tap();
    const paradigms=greek.locator("details details > summary");
    assert.equal(await paradigms.count(),35);
    assert.equal(await greek.locator(".paradigm:visible").count(),0);
    await paradigms.first().tap();
    assert.match(await greek.innerText(),/κᾰλέεις/);
    assert.equal(await greek.locator(".paradigm:visible").count(),1);
    assert.ok((await lookup("sa","agni","wiktsa")).fromServiceWorker());
    const fire=page.locator(".article-body.wiktsa").filter({hasText:"sacrificial fire"});
    await fire.getByText("Declension",{exact:true}).tap();
    assert.match(await fire.innerText(),/अ॒ग्निः/);
    await settings();
    for(const id of ["wiktgrc","wiktsa"]) await companion(id).uncheck();
    await lookup("la","amo","ls");
    assert.equal(await page.locator(".article-body.wikt").count(),0);
    assert.ok((await lookup("en","Zwickau","sh")).fromServiceWorker());
    const sh = page.locator(".article-body.sh");
    await sh.locator("summary").tap();
    assert.match(await sh.locator("details[open]").innerText(),/Cyguca → Cygnea/);
    await lookup("en","grant","sh");
    assert.equal(await sh.count(),2);
    await sh.getByRole("link",{name:"TO GRANT",exact:true}).tap();await ready(page);
    assert.equal(new URL(page.url()).searchParams.get("entry"),"sh:id-sh1871-013314");
    assert.equal(await page.locator(".article").count(),1);
    assert.ok((await page.reload()).fromServiceWorker());await ready(page);
    assert.equal(await sh.locator("i").filter({hasText:/^by nature$/}).count(),1);
    assert.ok((await lookup("sa","वृक्षस्य")).fromServiceWorker());
    assert.equal(await page.locator(".article").count(),0);
    await page.locator(".form-choice").filter({hasText:"वृक्ष"}).first().tap();
    await ready(page);
    assert.equal(await page.locator(".article-body.mw").count(),1);
    assert.equal(await page.locator(".article-body.md").count(),0);
    await openRail();
    await page.getByRole("button",{name:"Entries",exact:true}).tap();
    assert.equal(await page.locator('#rail-scroll [aria-selected="true"]').textContent(),"वृक्ष");
    await lookup("sa","kṛṣṇa","ap90");
    await lookup("en-sa","river","ae");
    assert.equal(await page.locator(".article-body.mwe span").first().textContent(),"नदी, सरित्");
    await settings();
    assert.ok(await page.getByRole("radio",{name:"Devanagari"}).isChecked());
    await page.getByRole("radio",{name:"IAST"}).tap();
    await page.locator('input[data-dictionary][value="md"]').check();
    await lookup("sa","धर्म","md");
    await settings();
    for(const id of ["bop","gra"]) {
      const box=page.locator('input[data-dictionary][value="'+id+'"]');
      assert.equal(await box.isChecked(),false);
      await box.check();
    }
    await launch(true);
    assert.ok((await lookup("sa","अग्नि","bop")).fromServiceWorker());
    assert.match(await page.locator(".article-body.bop").innerText(),/^agni.*deus ignis/);
    assert.equal(await page.locator(".article-body.mw span").first().textContent(),"agní");
    const mw = page.locator(".article:has(.article-body.mw)").first();
    assert.equal(await mw.locator(".entry-toggle").innerText(),"Monier-Williams 1899");
    assert.ok((await mw.locator(".category").innerText()).endsWith("p. 5,1"));
    assert.equal(await page.locator(".article-body.gra").count(),3);
    await lookup("sa","kṛṣṇá","gra");
    assert.equal(await page.locator(".article-body.gra").count(),3);
    await settings();
    assert.ok(await page.getByRole("radio",{name:"IAST"}).isChecked());
    await page.getByRole("radio",{name:"Both",exact:true}).tap();
    await lookup("en-sa","river","ae");
    assert.match(await page.locator(".article-body.mwe").innerText(),/नदी.*nadī/s);
    await settings();
    await button("bop","remove").click();
    await button("bop","remove").waitFor({state:"detached"});
    await lookup("sa","ṛtu","gra");
    assert.equal(await page.locator(".article-body.bop").count(),0);
    await settings();
    await button("mw","remove").click();
    await button("mw","remove").waitFor({state:"detached"});
    await lookup("sa","गच्छति");
    await page.locator(".form-choice").filter({hasText:"गम्"}).first().tap();
    await ready(page);
    assert.ok(await page.locator(".article-body.ap90").count());
    assert.equal(await page.locator(".article-body.gra").count(),4);
    assert.equal(await page.locator(".article-body.mw").count(),0);
    await lookup("grc","μῆνιν","lsj","μῆνις");
    for (const query of ["δενέμωρ","δενέμωρ·","δενέμωρ·"]) {
      assert.ok((await lookup("grc",query,"lsj")).fromServiceWorker());
      assert.equal(await page.locator(".reading h1").textContent(),"δενέμωρ");
      assert.equal(await page.locator(".article .category").innerText(),"p. 378");
      assert.deepEqual(await page.locator(".article").evaluateAll(nodes=>nodes.map(n=>n.id)),["article-lsj-24279"]);
    }
    await openRail();
    await page.getByRole("button",{name:"Entries",exact:true}).tap();
    assert.equal(await page.locator('#rail-scroll [aria-selected="true"]').textContent(),"δενέμωρ");
    await lookup("grc","Δένθις·");
    await openRail();
    await page.getByRole("button",{name:"Matches",exact:true}).tap();
    const denemor = page.getByRole("listbox",{name:"Matches"}).getByRole("option",{name:"δενέμωρ",exact:true});
    await denemor.tap();await ready(page);
    assert.equal(await page.locator(".article").getAttribute("id"),"article-lsj-24279");
    await settings();
    await page.locator('input[data-dictionary][value="bailly"]').check();
    await lookup("grc","λόγος","bailly");
    const scan=await page.evaluate(async()=>{
      const r=await fetch("sources/autenrieth/homericdictiona00aute.pdf",{headers:{Range:"bytes=0-4"}});
      return [r.status,await r.text()];
    });
    assert.deepEqual(scan,[206,"%PDF-"]);
    await settings();
    await button("ubs","remove").click();
    await button("ubs","remove").waitFor({state:"detached"});
    await lookup("grc","λόγος","lsj"); assert.equal(await page.locator(".article-body.ubs").count(),0);
    await settings();
    for (const id of Object.keys(manifest.editions).filter(id=>id!=="ubs" && id!=="mw" && id!=="bop")) {
      await button(id,"remove").click();
      await button(id,"remove").waitFor({state:"detached"});
    }
    assert.deepEqual(await saved(),[]);
    const count=await page.evaluate(async()=>{
      const db=await new Promise(ok=>{const req=indexedDB.open("vulcanus-offline-v1:"+new URL("./",location.href).pathname);req.onsuccess=()=>ok(req.result);});
      const result=await new Promise(ok=>{const req=db.transaction("assets").objectStore("assets").count();req.onsuccess=()=>ok(req.result);});db.close();return result;
    });
    assert.equal(count,0,"Removing the last edition frees shared and previous release data");
    // The app can repair itself even when eviction removed the executable entry point.
    control.upgraded=false;
    await launch(false); await settings(); await download("wiki");
    await evict(manifest.shared.find(row=>row[0]==="index.html")[2]);
    control.upgraded=true;
    const recovered=await settings();
    assert.ok(recovered.fromServiceWorker());
    assert.equal(await page.locator('meta[name="vulcanus-release"]').getAttribute("content"),host.next);
    assert.deepEqual(await saved(),["wiki"]);
  });
}
