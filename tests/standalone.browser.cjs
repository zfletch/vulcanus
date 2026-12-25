// Run against the staged production artifact, never against a deployed site.
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {chromium,webkit,devices} = require("playwright-core");
const fs = require("node:fs/promises");
const {createReadStream} = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");

const site = process.env.VULCANUS_OFFLINE_SITE;
const ready = page => page.waitForFunction(()=>document.querySelector(".reading") &&
  !document.querySelector("#content").hasAttribute("aria-busy"));
const types = {html:"text/html",js:"text/javascript",css:"text/css",json:"application/json",
  woff2:"font/woff2",svg:"image/svg+xml",png:"image/png",pdf:"application/pdf",webmanifest:"application/manifest+json"};
const listen = server => new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const close = server => new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});

for (const [name,engine,device] of [["Chromium",chromium,"Pixel 7"],["WebKit",webkit,"iPhone 13"]]) {
  for (const prefix of ["/","/vulcanus/"]) {
    test(name+" standalone at "+prefix,{skip:!site,timeout:240000},async t=>{
      let disconnected=false, context;
      const requests=[], external=[];
      const profile=await fs.mkdtemp(path.join(os.tmpdir(),"vulcanus-standalone-"));
      const deny=http.createServer((req,res)=>res.destroy());
      deny.on("connect",(_req,socket)=>socket.destroy());
      const host=http.createServer(async (req,res)=>{
        if (disconnected) return req.socket.destroy();
        try {
          const url=new URL(req.url,"http://127.0.0.1");
          if (!url.pathname.startsWith(prefix)) return res.writeHead(404).end();
          const file=decodeURIComponent(url.pathname.slice(prefix.length)) || "index.html";
          if (file.split("/").some(part=>part.startsWith("."))) return res.writeHead(404).end();
          requests.push(file);
          const filename=path.join(site,file), stat=await fs.stat(filename);
          res.writeHead(200,{"Content-Type":types[path.extname(filename).slice(1)]||"application/octet-stream",
            "Content-Length":stat.size,"Cache-Control":"no-store"});
          createReadStream(filename).on("error",()=>res.destroy()).pipe(res);
        } catch {res.writeHead(404).end();}
      });
      await listen(host);await listen(deny);
      const origin="http://127.0.0.1:"+host.address().port, url=origin+prefix;
      t.after(async()=>{await context?.close();await close(host);await close(deny);await fs.rm(profile,{recursive:true,force:true});});
      async function launch(offline) {
        await context?.close();
        disconnected=offline;
        context=await engine.launchPersistentContext(profile,{...devices[device],serviceWorkers:"allow",
          proxy:{server:"http://127.0.0.1:"+deny.address().port,bypass:"127.0.0.1,localhost"}});
        if (offline && engine===chromium) await context.setOffline(true);
        context.on("request",request=>{
          const u=new URL(request.url());
          if (/^https?:$/.test(u.protocol) && u.origin!==origin) external.push(u.href);
        });
        return context.pages()[0]||await context.newPage();
      }
      async function query(page,lang,q,lemma) {
        const response=await page.goto(url+"?"+new URLSearchParams({lang,q}));
        assert.equal(response.status(),200);
        await ready(page);
        const disclosure=page.locator("#rail-disclosure");
        if (await disclosure.isVisible() && await disclosure.getAttribute("aria-expanded")==="false") await disclosure.click();
        await page.locator(".morph-group").first().waitFor();
        assert.match((await page.locator(".morph-group").allInnerTexts()).join(" "),lemma);
        return response;
      }
      let page=await launch(false);
      await query(page,"grc","μῆνιν",/μῆνις/);
      assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller),null);
      assert.ok(requests.includes("app/data/morpheus/stems.js"),"Cold page fetched the local bundle");
      await page.locator(".form-choice").filter({has:page.getByText("μῆνις",{exact:true})}).click();
      await ready(page);
      assert.ok(await page.locator(".article-body.lsj").count());
      await query(page,"grc","ἔλυσα",/λύω/);
      await query(page,"la","amaverunt",/amō|amo/);
      await query(page,"sa","वृक्षस्य",/वृक्ष|vṛkṣ/);
      await page.goto(url+"?view=settings");
      const row=page.locator('.offline-edition[data-id="ubs"]');
      await row.locator('button[data-action="download"]').click();
      await row.locator('button[data-action="remove"]').waitFor({timeout:90000});
      await page.waitForFunction(()=>document.querySelector('.offline-edition[data-id="ubs"] small')?.textContent.includes("Ready offline"));
      page=await launch(true);
      assert.ok((await query(page,"grc","ἔλυσα",/λύω/)).fromServiceWorker(),"New offline browser process uses the saved parser");
      await query(page,"grc","λόγους",/λόγος/);
      assert.deepEqual(external,[],"No third-party requests during cold reads, download or offline restart");
    });
  }
}
