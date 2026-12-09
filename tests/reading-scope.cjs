const assert = require("node:assert/strict");

const malumArticles = ["ls-27820","ls-27821","elem-9581","elem-9582","elem-9583"];
const eimiArticles = ["lsj-31372","lsj-31373","middle-9720","middle-9721","aut-2760","aut-2761","cun-2730","cun-2731","ubs-1524"];
const articleIds = page => page.locator(".reading > .article").evaluateAll(rows=>rows.map(row=>row.id.slice("article-".length)));

async function expectScope(page, lemma, label, ids) {
  const selected = page.locator('.morph-group.selected .form-choice[aria-current="true"]');
  assert.equal(await selected.count(),1);
  assert.ok(await selected.isVisible());
  assert.equal(await selected.locator("strong").innerText(),lemma);
  assert.equal(await selected.locator(".part-name").innerText(),label);
  assert.equal(await page.locator(".read-title h1").innerText(),lemma);
  assert.equal(await page.locator(".read-title > span").innerText(),label);
  assert.deepEqual(await articleIds(page),ids);
}

async function chooseScope(page, lemma, label) {
  const row = page.locator(".form-choice").filter({has:page.getByText(lemma,{exact:true})})
    .filter({has:page.getByText(label,{exact:true})});
  assert.equal(await row.count(),1,lemma+" "+label);
  if (!await row.isVisible()) await page.getByRole("button",{name:/Other analyses/}).click();
  await row.click();
  await page.waitForFunction(()=>document.querySelector(".reading") && !document.querySelector("#content").hasAttribute("aria-busy"));
}

module.exports = {malumArticles,eimiArticles,articleIds,expectScope,chooseScope};
