(() => {
  "use strict";
  const spelling = typeof module === "object" && module.exports ? require("./orthography") : globalThis.VulcanusOrthography;
  const lookup = typeof module === "object" && module.exports ? require("./lookup") : globalThis.LexiconLookup;
  const shardCount = 128;
  function shard(gram) {
    let value = 0;
    for (let i=0;i<gram.length;i++) value = (Math.imul(value,31)+gram.charCodeAt(i))|0;
    return (value >>> 0) % shardCount;
  }
  async function unpack(encoded) {
    const bytes = Uint8Array.from(atob(encoded), c=>c.charCodeAt(0));
    const stream = new Response(bytes).body.pipeThrough(new DecompressionStream("gzip"));
    return JSON.parse(await new Response(stream).text());
  }
  function query(lang, term) {
    const text = spelling.key(lang,term);
    return (text.match(/[\p{L}\p{N}]/gu) || []).length >= 4 ? text : "";
  }

  // Source order, then source article order. Four-grams only rule chunks out;
  // every hit is confirmed against an actual normalized article body.
  async function* matches(catalogs, text, load, excluded, current = () => true) {
    const exactKeys = new Set(excluded), seen = new Set();
    const probes = [...new Set([text.slice(0,4),text.slice(-4),text.slice(Math.floor((text.length-4)/2),Math.floor((text.length-4)/2)+4)])];
    for (const c of catalogs) {
      const search = c.search;
      if (!search || !current()) continue;
      const lists = new Map();
      let candidates;
      for (const gram of probes) {
        const slot = shard(gram);
        if (!lists.has(slot)) {
          lists.set(slot,await unpack(await load(c.source+"/"+search.filters[slot])));
          yield null; // Charge each filter against the page’s transfer budget.
        }
        if (!current()) return;
        const ids = lists.get(slot)[gram] || [];
        if (!candidates) candidates = ids;
        else { const permitted = new Set(ids); candidates = candidates.filter(id=>permitted.has(id)); }
        if (!candidates.length) break;
      }
      for (const id of candidates || []) {
        if (!current()) return;
        const [first,name] = search.chunks[id];
        const bodies = await unpack(await load(c.source+"/"+name));
        if (!current()) return;
        for (let i=0;i<bodies.length;i++) {
          if (!bodies[i].includes(text)) continue;
          const record = c.searchRecords[first+i];
          if (exactKeys.has(c.keyOf(record.head))) continue;
          const word = lookup.navigationKey(c.lang,record.head);
          if (!seen.has(word)) { seen.add(word); yield record; }
        }
        yield null; // Budget one decoded chunk even when it contained no hits.
      }
    }
  }

  const api = {shardCount,shard,unpack,query,matches};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.VulcanusTextSearch = api;
})();
