// Build substring filters and compressed article text using the reader's exact normalization.
const fs = require("node:fs"), path = require("node:path"), readline = require("node:readline");
const {createHash} = require("node:crypto"), {gzipSync} = require("node:zlib");
const {key} = require("../app/orthography"), {shard,shardCount} = require("../app/text-search");
const [source,directory] = process.argv.slice(2);
const lang = ["ls","elem","gaff"].includes(source) ? "la" :
  ["lsj","middle","aut","cun","ubs","bailly"].includes(source) ? "grc" : "en";
function save(value) {
  const data = gzipSync(JSON.stringify(value),{level:6});
  const name = "text-"+createHash("sha256").update(data).digest("hex").slice(0,20);
  const target = path.join(directory,name+".js");
  if (!fs.existsSync(target)) fs.writeFileSync(target,'document.currentScript.lexiconData='+JSON.stringify(data.toString("base64"))+';\n');
  return name;
}
async function main() {
  const maps = Array.from({length:shardCount},()=>Object.create(null)), chunks = [];
  let batch=[],size=0,ordinal=0;
  function flush() {
    if (!batch.length) return;
    const id=chunks.length, grams=new Set();
    for (const text of batch) for (let i=0;i+4<=text.length;i++) grams.add(text.slice(i,i+4));
    for (const gram of grams) (maps[shard(gram)][gram] ||= []).push(id);
    chunks.push([ordinal-batch.length,save(batch)]);
    batch=[]; size=0;
  }
  for await (const line of readline.createInterface({input:process.stdin,crlfDelay:Infinity})) {
    const text=key(lang,JSON.parse(line));
    if (size+text.length>64000) flush();
    batch.push(text);size+=text.length;ordinal++;
  }
  flush();
  const filters=maps.map(save);
  process.stdout.write(JSON.stringify({filters,chunks,files:[...new Set([...filters,...chunks.map(row=>row[1])])]}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
