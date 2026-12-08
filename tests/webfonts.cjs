const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const {existsSync} = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname,"..");
const revision = existsSync(path.join(root,".git")) ?
  execFileSync("git",["-C",root,"rev-parse","--short=7","HEAD"],{encoding:"utf8"}).trim() : "unversioned";

async function checkWebfonts(page) {
  const report = await page.evaluate(async () => {
    const text = "μῆνιν ᾠδῇ Ἄϊδι ῥᾴδιος ϟ mālō prĕcor āēīōūȳ crā̆bātus";
    const canvas = document.createElement("canvas");
    canvas.width = 1100;
    canvas.height = 72;
    const ctx = canvas.getContext("2d",{willReadFrequently:true});
    function bitmap(font) {
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.font = font;
      ctx.fillText(text,8,48);
      return canvas.toDataURL();
    }
    function metrics(font) {
      ctx.font = font;
      return JSON.stringify([text,...new Set(text)].map(run => {
        const m = ctx.measureText(run);
        return [m.width,m.actualBoundingBoxLeft,m.actualBoundingBoxRight,m.actualBoundingBoxAscent,m.actualBoundingBoxDescent];
      }));
    }
    // The breve, macron and vowel each occupy a distinct band of ink. A
    // misplaced mark can have exactly the same advance width as a correct one.
    const probe = document.createElement("canvas");
    probe.width = 160;
    probe.height = 150;
    const ink = probe.getContext("2d",{willReadFrequently:true});
    function bands(font,word) {
      ink.clearRect(0,0,probe.width,probe.height);
      ink.font = font;
      ink.fillText(word,40,130);
      const rgba = ink.getImageData(0,0,probe.width,probe.height).data;
      const spans = [];
      for (let y=0; y<probe.height; y++) {
        let left = probe.width, right = -1;
        for (let x=0; x<probe.width; x++) {
          if (rgba[4*(y*probe.width+x)+3] > 64) {
            left = Math.min(left,x);
            right = x;
          }
        }
        if (right < left) continue;
        const last = spans.at(-1);
        if (last && last.bottom === y-1) {
          last.left = Math.min(last.left,left);
          last.right = Math.max(last.right,right);
          last.bottom = y;
        } else {
          spans.push({left,right,top:y,bottom:y});
        }
      }
      return spans;
    }
    const faces = [];
    for (const family of ["Tinos","Arimo"]) {
      const rendered = new Set();
      for (const style of ["normal","italic"]) {
        for (const weight of [400,700]) {
          const desc = style+" "+weight+" ";
          const font = desc+"28px ";
          const loaded = await document.fonts.load(font+family,text);
          const pixels = bitmap(font+family+", monospace");
          rendered.add(pixels);
          const large = desc+"96px "+family;
          const stacked = bands(large,"ā̆");
          const [breve,macron] = stacked;
          const centered = stacked.length === 3 && Math.abs(breve.left+breve.right-macron.left-macron.right) <= 16;
          faces.push({family,style,weight,loaded:loaded.length === 1 && loaded[0].status === "loaded" &&
            loaded[0].family === family && loaded[0].style === style,
            covered:metrics(font+family+", monospace") === metrics(font+family+", serif") && pixels !== bitmap(font+"monospace"),
            stack:centered && JSON.stringify(stacked.slice(1)) === JSON.stringify(bands(large,"ā")) &&
              JSON.stringify(stacked) === JSON.stringify(bands(large,"a\u0304\u0306"))});
        }
      }
      if (rendered.size !== 4) throw new Error("Indistinguishable styles for "+family);
    }
    const urls = performance.getEntriesByType("resource").map(entry=>new URL(entry.name)).filter(url=>url.pathname.endsWith(".woff2"));
    return {faces,local:urls.length > 0 && urls.every(url=>url.origin === location.origin),files:new Set(urls.map(u=>u.pathname)).size};
  });
  assert.equal(report.local,true,"Use only same-origin WOFF2 requests");
  assert.equal(report.files,6);
  for (const face of report.faces) assert.ok(face.loaded && face.covered && face.stack,JSON.stringify(face));
}

module.exports = {revision,checkWebfonts};
