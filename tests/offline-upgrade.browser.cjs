const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs/promises"),path=require("node:path");
const {chromium,webkit,devices}=require("playwright-core");
const {serve}=require("./offline-fixture.cjs");
const previous=process.env.VULCANUS_PREVIOUS_SITE, current=process.env.VULCANUS_OFFLINE_SITE;
for (const [engine,device] of [[chromium,"Pixel 7"],[webkit,"iPhone 13"]]) {
  test(device+" upgrades an offline profile and preserves numbered glossary and Smith & Hall links",
    {skip:!previous||!current,timeout:150000},async t=>{
      const host=await serve(current,0,previous);t.after(host.close);
      const browser=await engine.launch(engine===chromium?{args:["--ignore-certificate-errors"]}:{});
      t.after(()=>browser.close());
      const context=await browser.newContext({...devices[device],ignoreHTTPSErrors:true});
      const page=await context.newPage();
      await page.goto(host.url+"?lang=en-grc&q=Zitterbewegung&view=settings");
      const edition=page.locator('.offline-edition[data-id="wiki"]');
      await edition.locator('button[data-action="download"]').click();
      await edition.getByText(/Ready offline/).waitFor({timeout:90000});
      const smith=page.locator('.offline-edition[data-id="sh"]');
      await smith.locator('button[data-action="download"]').click();
      await smith.getByText(/Ready offline/).waitFor({timeout:90000});
      const meta=page.locator('meta[name="vulcanus-release"]');
      const oldRelease=await meta.getAttribute("content");
      const old=JSON.parse(await fs.readFile(path.join(previous,"app/data/offline.json")));
      assert.equal(oldRelease,old.release);assert.notEqual(old.release,host.original);
      // This position is the noun in the old edition and GRANTEE in the new one.
      const grant=host.url+"?lang=en&q=grant&entry=sh-11367";
      await page.goto(grant);await page.locator(".article-body.sh").waitFor();
      assert.match(await page.locator(".article-source").innerText(),/sh1871-013315/);
      const link=host.url+"?lang=en-grc&q=Zitterbewegung&entry=wiki-233";
      await page.goto(link);await page.locator(".article-body.wiki").waitFor();
      assert.ok((await page.locator(".article-body.wiki").innerText()).includes("Σκίρτημα"));
      host.control.previous=false;
      const start=host.control.requests.length;
      // Ordinary navigations trigger the browser's service-worker update and the
      // reader's update check. Do not register or activate a worker from the test.
      for(let visit=0;visit<12 && await meta.getAttribute("content")!==host.original;visit++){
        await page.goto(link);await page.locator(".article-body.wiki").waitFor();
        await page.waitForFunction(v=>document.querySelector('meta[name="vulcanus-release"]')?.content===v,
          host.original,{timeout:1800}).catch(()=>{});
      }
      assert.equal(await meta.getAttribute("content"),host.original);
      assert.equal(new URL(page.url()).searchParams.get("entry"),"wiki-233");
      assert.ok((await page.locator(".entry-identifier").innerText()).startsWith("Ζitterbewegung"));
      const oldBlocks=new Set(old.editions.wiki.filter(r=>/\/[a-f0-9]{20}\.js$/.test(r[0])).map(r=>r[0]));
      assert.ok(host.control.requests.slice(start).every(r=>!oldBlocks.has(r.name)),"Unchanged verified blocks are reused");
      await page.locator("#nav-settings").click();await edition.getByText(/Ready offline/).waitFor();
      await smith.getByText(/Ready offline/).waitFor();
      host.control.disconnected=true;
      assert.ok((await page.goto(link)).fromServiceWorker());await page.locator(".article-body.wiki").waitFor();
      assert.ok((await page.locator(".entry-identifier").innerText()).startsWith("Ζitterbewegung"));
      assert.ok((await page.goto(grant)).fromServiceWorker());await page.locator(".article-body.sh").waitFor();
      assert.equal(await page.locator(".entry-identifier").innerText(),"grant (subs.)");
      assert.match(await page.locator(".article-source").innerText(),/CC BY 4.0 .*sh1871-013315/);
      assert.ok((await page.goto(host.url+"?lang=en&q=Zwickau")).fromServiceWorker());
      await page.locator(".article-body.sh").waitFor();
      assert.match(await page.locator(".article-body.sh").innerText(),/Cygnea/);
    });
}
