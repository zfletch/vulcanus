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
const {malumArticles,eimiArticles,expectScope,chooseScope} = require("./reading-scope.cjs");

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
    async function saved() {
      return page.locator(".offline-edition").evaluateAll(rows => rows.filter(r=>r.querySelector("small").textContent.includes("Ready offline")).map(r=>r.dataset.id).sort());
    }
    async function lookup(lang,q,id) {
      const response = await page.goto(url+"?"+new URLSearchParams({lang,q}));
      assert.equal(response.status(),200);
      await ready(page);
      assert.ok(await page.locator(".article-body."+id).count(),name+" "+lang+" "+q+" "+id);
      return response;
    }
    async function offlineMalum(allEditions) {
      assert.ok((await lookup("la","malum","elem")).fromServiceWorker());
      const exact = allEditions ? malumArticles : malumArticles.slice(2);
      const adjective = allEditions ? "mălus" : "malus";
      const ids = allEditions ? ["ls-27823","elem-9584"] : ["elem-9584"];
      await expectScope(page,"malum","Exact matches",exact);
      await chooseScope(page,adjective,"adjective");
      await expectScope(page,adjective,"adjective",ids);
      assert.ok((await page.reload()).fromServiceWorker()); await ready(page);
      await expectScope(page,adjective,"adjective",ids);
      await chooseScope(page,"malum","Exact matches");
      await expectScope(page,"malum","Exact matches",exact);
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
    assert.equal(await page.locator("#offline-editions button").count(),15);
    assert.equal(await page.getByRole("checkbox").count(),14);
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
    await offlineMalum(false);
    for (const [lang,word,edition,lemma] of [["la","malis","elem","mālō"],["grc","λύσεις","ubs","λύσις"]]) {
      const response = await lookup(lang,word,edition);
      assert.ok(response.fromServiceWorker());
      const getIds = () => page.locator(".reading .article").evaluateAll(els=>els.map(el=>el.id));
      const initial = await getIds();
      assert.equal(await page.locator(".selected strong").innerText(),lemma);
      assert.equal(initial.length,1);
      const choice = page.locator(".selected a").first();
      const original = await choice.getAttribute("href");
      await page.locator(".other-forms").click();
      await page.locator(".morph-group:not(.selected) a").first().click(); await ready(page);
      await page.locator(".other-forms").click();
      await page.locator(".form-choice").filter({has:page.getByText(lemma,{exact:true})}).first().click();
      await ready(page);
      assert.equal(await page.locator(".selected a").getAttribute("href"),original);
      assert.deepEqual(await getIds(),initial);
      await page.reload(); await ready(page); assert.deepEqual(await getIds(),initial);
    }
    for (const [lang,query,edition] of [["la","amabant","elem"],["grc","λόγου","ubs"],["en","river","ra"],["en-grc","oxygen","wiki"]]) {
      const response = await lookup(lang,query,edition);
      assert.ok(response.fromServiceWorker());
      if (lang === "grc" || lang === "la") {
        assert.ok(await page.locator(".morph-group.selected").count() > 0);
        await page.getByRole("button",{name:"Browse headwords",exact:true}).click();
      }
      const list = page.getByRole("listbox",{name:"Dictionary headwords"});
      await list.focus(); await list.press("ArrowDown"); await list.press("Enter"); await ready(page);
      assert.equal(new URL(page.url()).searchParams.get("headword"),"1");
      assert.ok(await page.locator(".reading .article").count() >= 1);
      const reload = await page.reload(); await ready(page);
      assert.ok(reload.fromServiceWorker());
    }
    await page.getByRole("link",{name:"Sources",exact:true}).click();
    assert.ok(await page.locator(".sources").isVisible());
    const fontLicenses = await page.locator("#font-licenses a").evaluateAll(links =>
      Promise.all(links.map(async link => (await (await fetch(link.href)).text()).includes("SIL OPEN FONT LICENSE"))));
    assert.deepEqual(fontLicenses,[true,true]);
    const localRights = await page.evaluate(async()=>{const r=await fetch("sources/smith-hall/RIGHTS.md");return [r.ok,(await r.text()).includes("CC0")];});
    assert.deepEqual(localRights,[true,true]);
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
    const updates=control.requests.slice(upgradeStart).filter(r=>/app\/data\/[^/]+\/[a-f0-9]{20}\.js$/.test(r.name));
    assert.equal(updates.length,0,"Unchanged article blocks are never redownloaded for this update");

    await page.locator('.offline-controls button[data-edition="*"]').click();
    await page.waitForFunction(()=>{const p=document.querySelector(".offline-progress");return p&&!p.hidden&&p.value>0&&p.value<p.max;},null,{timeout:90000});
    if (engine === chromium) await capture("Vulcanus-offline-progress.png");
    await page.waitForFunction(()=>document.querySelectorAll('.offline-edition button[data-action="remove"]').length===14 &&
      document.querySelector(".offline-progress").hidden,null,{timeout:240000});
    assert.deepEqual(await saved(),Object.keys(manifest.editions).sort());
    const usage=await page.evaluate(async()=>{const {usage,quota}=await navigator.storage.estimate();return {usage,quota};});
    t.diagnostic(name+" browser storage after Download all "+JSON.stringify(usage));
    assert.equal(await page.locator('input[data-dictionary][value="bailly"]').isChecked(),false);
    await launch(true);
    await offlineMalum(true);
    assert.ok((await lookup("grc","ειμι","lsj")).fromServiceWorker());
    await expectScope(page,"ειμι","Exact matches",eimiArticles);
    await chooseScope(page,"εἶμι","verb");
    await expectScope(page,"εἶμι","verb",["lsj-31373","middle-9720","aut-2761","cun-2731"]);
    await chooseScope(page,"ειμι","Exact matches");
    await expectScope(page,"ειμι","Exact matches",eimiArticles);
    await lookup("grc","μῆνιν","lsj"); await settings();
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
    for (const id of Object.keys(manifest.editions).filter(id=>id!=="ubs")) {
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
