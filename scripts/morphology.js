(() => {
  "use strict";

  const spelling = typeof module === "object" && module.exports ? require("../app/orthography") : globalThis.VulcanusOrthography;

  function parts(raw) {
    return raw.split(/\s+/u).map(word => {
      const match = word.match(/^((?:<[^>]+>)*)([^<]+)<([^>]+)>(.*)$/u);
      if (!match) throw new Error("Invalid native LatMor analysis: " + raw);
      const tags = [...(match[1] + match[4]).matchAll(/<([^>]+)>/g)].map(m => m[1]);
      return {lemma:match[2],pos:match[3],tags};
    });
  }

  // LatMor's input tape is unmarked. Its output tape retains the native lemma
  // quantities. Neither the transducer nor this grouping consults a dictionary.
  function analyze(input, models) {
    const word = spelling.unmarked(spelling.joinHeadword(input.trim()))
      .replaceAll("æ","ae").replaceAll("Æ","Ae").replaceAll("œ","oe").replaceAll("Œ","Oe");
    if (!/^\p{Script=Latin}+$/u.test(word)) return [];
    const raw = models.quantity.analyze(word,{foldIJUV:true});
    return raw.map(value => ({raw:value,parts:parts(value)}));
  }

  function analyses(rows, citations) {
    const result = new Map();
    for (const row of rows) {
      // Enclitics and multiword parses contain separate native lexical parts.
      // Each can be selected in its own right; raw retains the original analysis.
      for (const part of row.parts) {
        const key = JSON.stringify([part.lemma,part.pos]);
        if (!result.has(key)) result.set(key,{lemma:part.lemma,pos:part.pos,
          citation:part.pos === "V" ? citations[part.lemma] || part.lemma : part.lemma,readings:[]});
        const readings = result.get(key).readings;
        if (!readings.some(tags => tags.join("/") === part.tags.join("/"))) readings.push(part.tags);
      }
    }
    return [...result.values()];
  }

  const api = {analyze,analyses};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.LatinMorphology = api;
})();
