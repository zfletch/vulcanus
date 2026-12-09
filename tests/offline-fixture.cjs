// A static project subdirectory with controllable releases and network failures.
const http = require("node:http");
const https = require("node:https");
const fs = require("node:fs/promises");
const {createReadStream} = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const hash = data => createHash("sha256").update(data).digest("hex");
const prefix = "/vulcanus/";
const types = {".html":"text/html",".js":"text/javascript",".css":"text/css", ".woff2":"font/woff2",".json":"application/json",
  ".webmanifest":"application/manifest+json",".svg":"image/svg+xml",".png":"image/png",".pdf":"application/pdf"};

async function serve(directory, port = 0, previousDirectory) {
  const manifest = JSON.parse(await fs.readFile(path.join(directory,"app/data/offline-v2.json"),"utf8"));
  const original = manifest.release, next = hash(original+" update").slice(0,24);
  const candidate = structuredClone(manifest);
  candidate.release = next;
  const nextRevision = hash(original+" next commit").slice(0,7);
  const [oldFont,,fontHash] = manifest.shared.find(row => row[0].endsWith("/Tinos-Regular-stacked.woff2"));
  const newFont = oldFont.replace("Tinos-Regular-stacked.woff2","Tinos-Regular-next.woff2");
  candidate.shared.find(row => row[0] === oldFont)[0] = newFont;
  const replacements = new Map([[newFont,await fs.readFile(path.join(directory,oldFont))]]);
  for (const name of ["index.html","app/style.css","app/data/wiki/index.js"]) {
    let value = await fs.readFile(path.join(directory,name),"utf8");
    if (name === "index.html") {
      value = value.replaceAll(original,next).replace(/(<footer class="build-version"[^>]*>Version )[^<]+/,(_,tag)=>tag+nextRevision);
    } else if (name === "app/style.css") {
      value = value.replace(path.basename(oldFont),path.basename(newFont));
    } else value += "\n";
    const body = Buffer.from(value);
    replacements.set(name,body);
    const row = [...candidate.shared,...candidate.editions.wiki].find(r => r[0] === name);
    row[1] = body.length; row[2] = hash(body);
  }
  replacements.set("app/data/offline-v2.json",Buffer.from(JSON.stringify(candidate)));
  replacements.set("app/release.json",Buffer.from(JSON.stringify({version:next})));
  const control = {previous:!!previousDirectory,upgraded:false,disconnected:false,fail:null,corrupt:null,requests:[]};
  async function handler(req,res) {
    const url = new URL(req.url,"http://localhost");
    const name = decodeURIComponent(url.pathname.slice(prefix.length)) || "index.html";
    if (!url.pathname.startsWith(prefix) || name.split("/").some(x => x.startsWith("."))) return res.writeHead(404).end();
    control.requests.push({name,version:url.searchParams.get("v"),offline:control.disconnected});
    if (control.disconnected) return req.socket.destroy();
    if (name === control.fail) return res.writeHead(503).end();
    try {
      const body = control.upgraded && replacements.get(name);
      res.setHeader("Content-Type",types[path.extname(name)] || "text/plain");
      res.setHeader("Cache-Control","no-store");
      if (name === control.corrupt) return res.end("incomplete file");
      if (body) return res.end(body);
      const filename = path.join(control.previous ? previousDirectory : directory,name);
      const stat = await fs.stat(filename);
      res.setHeader("Content-Length",stat.size);
      createReadStream(filename).on("error",() => res.destroy()).pipe(res);
    } catch { res.writeHead(404).end(); }
  }
  const cert = process.env.VULCANUS_TEST_TLS_CERT, key = process.env.VULCANUS_TEST_TLS_KEY;
  const server = cert && key ? https.createServer({cert:await fs.readFile(cert),key:await fs.readFile(key)},handler) : http.createServer(handler);
  await new Promise(resolve => server.listen(port,"127.0.0.1",resolve));
  return {url:(cert && key ? "https" : "http")+"://127.0.0.1:"+server.address().port+prefix,
    control,manifest,original,next,nextRevision,fontPaths:[oldFont,newFont],fontHash,close:() => new Promise(resolve => {server.close(resolve);server.closeAllConnections();})};
}
module.exports = {serve};
if (require.main === module) serve(process.argv[2],Number(process.argv[3])).then(host => console.log(host.url));
