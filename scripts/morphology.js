(() => {
  "use strict";

  const {joinHeadword} = typeof module === "object" && module.exports ? require("../app/orthography") : globalThis.VulcanusOrthography;
  const ligatures = s => s.replace(/æ/g, "ae").replace(/Æ/g, "Ae").replace(/œ/g, "oe").replace(/Œ/g, "Oe");
  const strip = s => s.normalize("NFD").replace(/\p{M}/gu, "");
  const key = s => strip(ligatures(s)).toLowerCase().replace(/j/g, "i").replace(/v/g, "u");
  const joinedKey = s => key(s).replace(/[\s-]/g, "");
  const unique = values => [...new Set(values)];

  // 0 = unspecified, 1 = breve, 2 = macron, 3 = both in the source.
  function letters(word) {
    const chars = ligatures(word).toLowerCase().normalize("NFD").match(/[a-z]\p{M}*/gu) || [];
    return chars.map(char => ({
      base: key(char[0]),
      length: (char.includes("\u0306") ? 1 : 0) | (char.includes("\u0304") ? 2 : 0)
    }));
  }

  // Unmarked vowels in a LatMor output are short. In the query or in L&S
  // unmarked vowels leave the quantity open.
  function quantityAgreement(partial, fullyMarked) {
    const wanted = letters(partial);
    const actual = letters(fullyMarked);
    return wanted.length === actual.length && wanted.every((v, i) =>
      v.base === actual[i].base && (!v.length || (v.length & (actual[i].length || 1))));
  }

  function splitParts(raw) {
    return raw.split(/\s+/).filter(Boolean).map(word => {
      const match = word.match(/^((?:<[^>]+>)*)([^<]+)<([^>]+)>(.*)$/u);
      if (!match) throw new Error("Invalid LatMor analysis: " + raw);
      const tags = [...(match[1] + match[4]).matchAll(/<([^>]+)>/g)].map(m => m[1]);
      return {lemma: match[2], pos: match[3], tags};
    });
  }

  // A pair can differ only in a stem vowel's quantity once the macrons
  // have been removed from one of the transducer tapes (malum / mālum).
  // Retain alternatives when the inflected stem supplies no evidence.
  function matchesSharedStem(form, lemma, alternatives) {
    if (alternatives.length < 2) return true;
    const left = letters(form), right = letters(lemma);
    const others = alternatives.map(letters);
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      if (left[i].base !== right[i].base) break;
      if (others.some(other => other[i]?.base === right[i].base &&
                              other[i].length !== right[i].length) &&
          left[i].length !== right[i].length) return false;
    }
    return true;
  }

  const withoutCaseTag = raw => raw.replace(/<(?:CAP|Cap|UC)>/g, "");

  function filterQuantity(input, spelling, variants, models, options) {
    const casings = unique([spelling, spelling.toLowerCase(),
      spelling[0].toUpperCase() + spelling.slice(1).toLowerCase()]);
    let surfaces = unique(casings.flatMap(v => models.macronizer.analyze(v, options)))
      .filter(v => quantityAgreement(input, v));
    // Prefer an attested, fully marked spelling. If e.g. mālo does not
    // itself exist, use the specified quantities to complete it to mālō.
    const written = letters(input);
    const exact = surfaces.filter(v =>
      letters(v).every((letter, i) => (letter.length || 1) === (written[i].length || 1)));
    if (exact.length) surfaces = exact;
    const analysesBySurface = new Map();
    for (const surface of surfaces) {
      for (const raw of models.surface.analyze(surface)) {
        const ascii = withoutCaseTag(raw);
        if (!analysesBySurface.has(ascii)) analysesBySurface.set(ascii, []);
        analysesBySurface.get(ascii).push(surface);
      }
    }
    const groups = new Map();
    for (const raw of variants) {
      const ascii = strip(withoutCaseTag(raw));
      if (!groups.has(ascii)) groups.set(ascii, new Set());
      groups.get(ascii).add(splitParts(raw)[0].lemma);
    }
    return variants.filter(raw => {
      const ascii = strip(withoutCaseTag(raw));
      const possible = analysesBySurface.get(ascii) || [];
      const peers = [...groups.get(ascii)];
      if (peers.length === 1) return possible.length > 0;
      const {lemma, pos, tags} = splitParts(raw)[0];
      // Perfect and participial stems can have a different vowel quantity
      // from the infinitive even when their first letters coincide.
      if (pos === "V" && ["perf","pqperf","futureII","supinI","supinII"].some(t => tags.includes(t))) {
        return possible.length > 0;
      }
      return possible.some(s => matchesSharedStem(s, lemma, peers));
    });
  }

  function surfaceAnalyses(input, models) {
    const plain = strip(ligatures(input));
    const lower = plain.toLowerCase();
    const spellings = unique([plain, lower, lower[0].toUpperCase() + lower.slice(1)]);
    const hasQuantity = /[\u0304\u0306]/u.test(input.normalize("NFD"));
    for (const spelling of spellings) {
      for (const foldIJUV of [false, true]) {
        const options = {foldIJUV};
        const results = models.quantity.analyze(spelling, options);
        if (!results.length) continue;
        const rows = hasQuantity ? filterQuantity(input, spelling, results, models, options) : results;
        if (rows.length) return rows;
      }
    }
    return [];
  }

  // Some homonyms and abbreviations cannot be distinguished by L&S's short
  // grammatical labels. These numbers are from the Chicago source entries.
  function explicitEntry({lemma, pos, tags}) {
    const plain = key(lemma);
    if (plain === "quis" && pos === "PRO")
      return ["quis", tags.includes("quest") ? "1" : "2"];
    if (plain === "qui" && (pos === "PRO" || pos === "ADV"))
      return ["qui", pos === "ADV" ? "2" : "1"];
    if (plain === "ne")
      return ["ne", pos === "PART" ? "2" : pos === "INTJ" ? "3" : "1"];
    if (plain === "ue" && (pos === "PART" || pos === "CONJ")) return ["ve","1"];
    if (plain === "cum" && (pos === "PREP" || pos === "CONJ")) return ["cum",pos === "PREP" ? "1" : "2"];
    if (plain === "hic" && (pos === "PRO" || pos === "ADV")) return ["hic",""];
    if (plain === "se" && pos === "PRO" && tags.includes("refl")) return ["sui",""];
    if (plain === "quod" && (pos === "CONJ" || pos === "ADV")) return ["quod","1"];
    if (plain === "uter" && pos === "PRO") return ["uter","3"];
    if (lemma === "Deus" && pos === "PN") return ["deus",""];
    if (plain === "siluester" && pos === "ADJ") return ["silvestris",""];
    if (["CONJ","ADV"].includes(pos) &&
        ["quippe","ut","quando","uel","neque","quoniam"].includes(plain)) return [lemma,""];
    if (["ADV","PREP"].includes(pos) &&
        ["ante","iuxta","circum","post","contra"].includes(plain)) return [lemma,""];
    if (pos === "V") {
      const exceptions = {
        esse:["sum","1"], uelle:["volo","1"], dare:["do","1"], ire:["eo","1"],
        fari:["for",""], aio:["aio",""], coepisse:["coepio",""], odisse:["odi",""],
        meminisse:["memini",""], inquit:["inquam",""], inquam:["inquam",""],
        sequere:["sequor",""], hortare:["hortor",""], uideri:["video",""], doleri:["doleo",""]
      };
      if (Object.hasOwn(exceptions, plain)) return exceptions[plain];
    }
    return undefined;
  }

  function records(byKey, word) {
    return unique([...(byKey.get(key(word)) || []), ...(byKey.get(joinedKey(word)) || [])]);
  }

  // Try regular spellings of a Latin preverb only at an independently
  // attested compound boundary in the dictionary headword, e.g. af-fĕro.
  function assimilatedVerbs(form, part, byKey, models) {
    const alternatives = [];
    const plain = strip(form).toLowerCase();
    const preverbs = [
      ["ad","a","cfglnprst"], ["in","i","lr"], ["con","co","lr"],
      ["ob","o","cfp"], ["sub","su","cfgpr"], ["in","im","bmp"], ["con","com","bmp"]
    ];
    for (const [full, short, triggers] of preverbs) {
      for (const consonant of triggers) {
        const alternate = short.endsWith("m") ? short : short + consonant;
        for (const [from, to] of [[full, alternate], [alternate, full]]) {
          if (!plain.startsWith(from + consonant)) continue;
          const spelling = to + form.slice(from.length);
          const matched = candidates(spelling, part, byKey, models);
          alternatives.push(...matched.filter(r => key(r.printedHead || r.head).startsWith(key(to) + "-")));
        }
      }
    }
    return unique(alternatives);
  }

  function compatiblePos(pos, part, record) {
    if (!pos || pos === part.pos || record.secondaryPos?.includes(part.pos)) return true;
    switch (part.pos) {
      case "PN": return pos === "N";
      case "V": return /(?:^|\D)[1-4](?:\D|$)/.test(record.inflections) ||
                       strip(record.inflections.toLowerCase()).split(/[^a-z]+/).includes(strip(part.lemma));
      case "PART": return ["CONJ","ADV"].includes(pos);
      case "NUM": return pos === "ADJ" || (pos === "ADV" && part.tags.includes("mult"));
      case "PRO":
        return ["ADJ","NUM"].includes(pos) ||
          (pos === "N" && (["is","nemo","quilibet"].includes(key(part.lemma)) ||
                           record.inflections.match(/\b(?:id|ud|quod)\b/)));
      default: return false;
    }
  }

  function candidates(form, part, byKey, models) {
    let pool = records(byKey, form).filter(r => {
      if (!compatiblePos(r.pos, part, r)) return false;
      if (["N","PN"].includes(part.pos)) {
        const gender = part.tags.find(t => ["masc","fem","neut"].includes(t));
        if (gender && r.gender && r.gender !== gender &&
            !(r.gender === "common" && gender !== "neut")) return false;
      }
      return true;
    });
    const uppercase = word => /^\p{Lu}/u.test(word);
    const sameCase = pool.filter(r => uppercase(r.head) === uppercase(form));
    if (sameCase.length) pool = sameCase;
    else if (uppercase(form) || part.pos === "PN") return [];
    const marked = pool.filter(r => {
      const variants = joinedKey(r.head) === joinedKey(form) ? [r.head] :
                       (r.aliases || []).filter(alias => joinedKey(alias) === joinedKey(form));
      return variants.some(s => quantityAgreement(s, form));
    });
    if (marked.length) pool = marked;
    // The two editions occasionally disagree on individual vowel lengths.
    // An otherwise unique article can be linked unless LatMor distinguishes
    // a second lemma on precisely that basis (e.g. amāre and āmāre).
    else {
      const independent = pool.filter(r => r.sense === undefined);
      if (independent.length) pool = independent;
      if (pool.length !== 1 || ![pool[0].pos, ...(pool[0].secondaryPos || [])].includes(part.pos)) return [];
      const rival = models.quantity.analyze(strip(part.lemma)).some(raw => {
        const other = splitParts(raw)[0];
        return other.pos === part.pos && other.lemma !== part.lemma &&
               strip(other.lemma) === strip(part.lemma);
      });
      if (rival && !sameGenitive(part, pool[0], models)) return [];
    }
    const primary = pool.filter(r => joinedKey(r.head) === joinedKey(form));
    if (primary.length) pool = primary;
    const independent = pool.filter(r => r.sense === undefined);
    if (independent.length) pool = independent;
    const typed = pool.filter(r => r.pos === part.pos || (part.pos === "PN" && r.pos === "N"));
    return typed.length ? typed : pool;
  }

  function sameGenitive(part, record, models) {
    if (!["N","PN"].includes(part.pos)) return false;
    const gender = part.tags.find(t => ["masc","fem","neut"].includes(t));
    if (!gender) return false;
    const ending = `<${part.pos}><${gender}><sg><gen>`;
    const [genitive, ...other] = models.generator.analyze(strip(part.lemma) + ending);
    // Only a full, independently printed genitive can identify a stem here.
    // For both bōs and bos the model supplies just bovis; L&S prints bŏvis.
    if (!genitive || other.length || genitive.length < 4 ||
        !models.quantity.generate(part.lemma + ending).includes(strip(genitive))) return false;
    return record.inflections.split(/[,;\s]+/).some(s => key(s) === key(genitive) &&
                                                         quantityAgreement(s, genitive));
  }

  function citationForms(lemma, ending, models) {
    const ascii = models.quantity.generate(lemma + ending);
    if (!ascii.length) return [];
    const marked = models.generator.analyze(strip(lemma) + ending);
    return ascii.flatMap(name => {
      const peers = marked.filter(s => strip(s) === name);
      if (!peers.length) return [name];
      return peers.filter(s => matchesSharedStem(lemma, s, peers));
    });
  }

  function conjugation(lemma) {
    for (const [ending, group] of [["āre",1],["ārī",1],["ēre",2],["ērī",2],["īre",4],["īrī",4],["ere",3],["ī",3]]) {
      if (lemma.endsWith(ending)) return group;
    }
    return 0;
  }

  function verbMatches(lemma, forms, part, byKey, models) {
    let entries = unique(forms.flatMap(form => candidates(form, part, byKey, models)));
    if (!entries.length) entries = unique(forms.flatMap(form => assimilatedVerbs(form, part, byKey, models)));
    if (entries.length < 2) return entries;
    const explicit = entries.filter(r => strip(r.inflections).toLowerCase()
      .split(/[^a-z]+/).some(w => key(w) === key(lemma)));
    if (explicit.length) return explicit;
    const group = conjugation(lemma);
    const numbered = entries.filter(r => r.inflections.match(/(?:^|\D)([1-4])(?:\D|$)/)?.[1] === String(group));
    return numbered.length ? numbered : entries;
  }

  function lookupVerb(part, models, byKey) {
    const {lemma} = part;
    // The inverse quantity-bearing analyzer selects the correct infinitive
    // even if two lemmata have the same ASCII spelling (venīre / vēnīre).
    const paradigms = [
      ["pres","1",["active","deponens"]],
      ["pres","3",["active","deponens","passive"]],
      ["perf","1",["active"]]
    ];
    for (const [tense, person, voices] of paradigms) {
      const forms = [];
      for (const voice of voices) {
        const ending = `<V><${tense}><ind><${voice}><sg><${person}>`;
        forms.push(...citationForms(lemma, ending, models));
      }
      const found = verbMatches(lemma, forms, part, byKey, models);
      if (found.length) return found;
    }
    return candidates(lemma, part, byKey, models);
  }

  // LatMor sometimes indexes a comparative or superlative under an
  // adverb (e.g. suprā). L&S also gives superior and summus their own
  // entries. Ask the transducers for the nominative of that same degree.
  function lookupDegree(part, word, models, byKey) {
    const degree = part.tags.find(t => t === "comparative" || t === "superlative");
    if (part.pos !== "ADJ" || !degree) return [];
    const ending = `<ADJ><${degree}><masc><sg><nom>`;
    const names = citationForms(part.lemma, ending, models);
    const surface = key(word);
    let best = -1, closest = [];
    for (const name of names) {
      const citation = key(name);
      let common = 0;
      while (common < citation.length && citation[common] === surface[common]) common++;
      if (common > best) {
        best = common;
        closest = [name];
      } else if (common === best) closest.push(name);
    }
    return unique(closest.flatMap(name => candidates(name, part, byKey, models)));
  }

  function grammaticalHead(part, models, byKey) {
    if (["N","PN"].includes(part.pos)) {
      const gender = part.tags.find(t => ["masc","fem","neut"].includes(t));
      if (!gender) return [];
      // L&S often lemmatizes a people or a collective in the plural.
      const ending = `<${part.pos}><${gender}><pl><nom>`;
      return citationForms(part.lemma, ending, models).flatMap(form =>
        candidates(form, part, byKey, models).filter(r =>
          /(?:arum|orum|ium|uum|^um)(?:\b|$)/.test(key(r.inflections.split(",")[0]))));
    }
    if (part.pos !== "V" || !part.tags.includes("part")) return [];
    const tense = part.tags.find(t => ["pres","perf","future"].includes(t));
    const voice = part.tags.find(t => ["active","passive","deponens"].includes(t));
    if (!tense || !voice) return [];
    // When L&S documents the participle as a headword, link the underlying
    // verb's participial parse to that article. The source must identify it
    // explicitly as a participle; an unrelated nominal homograph cannot qualify.
    const ending = `<V><part><${tense}><${voice}><masc><sg><nom>`;
    const adjectival = {...part, pos: "ADJ"};
    return citationForms(part.lemma, ending, models).flatMap(form =>
      candidates(form, adjectival, byKey, models).filter(r => r.secondaryPos?.includes("PTCP")));
  }

  function resolve(part, word, models, byKey, chicago) {
    const choice = explicitEntry(part);
    if (choice) {
      const [head, homonym] = choice;
      const rows = records(byKey, head).filter(r => r.sense === undefined && joinedKey(r.head) === joinedKey(head));
      if (chicago) return rows.filter(r => r.homonym === homonym).map(r => r.id);
      if (rows.length) return rows.map(r => r.id);
    }
    let rows = part.pos === "V" ? lookupVerb(part, models, byKey) : candidates(part.lemma, part, byKey, models);
    if (!rows.length) rows = lookupDegree(part, word, models, byKey);
    if (!rows.length) rows = grammaticalHead(part, models, byKey);
    // L&S prints postremus under posterus, alongside the other superlative.
    if (!rows.length && part.pos === "ADJ" && ["post","postremus"].includes(key(part.lemma)) &&
        key(word).startsWith("postrem")) rows = candidates("posterus", part, byKey, models);
    return unique(rows.map(r => r.id));
  }

  function analyze(input, models, byKey, otherIndexes = []) {
    const word = joinHeadword(String(input).trim().normalize("NFC"));
    if (!word || !/^[\p{Script=Latin}\p{M}]+$/u.test(word)) return [];
    const linked = new Map();
    return surfaceAnalyses(word, models).map(raw => ({
      raw,
      parts: splitParts(raw).map(part => {
        const significant = part.tags.filter(t => ["masc","fem","neut","quest","indef","refl","mult",
          "comparative","superlative","part","pres","perf","future","active","passive","deponens"].includes(t));
        const cacheKey = [part.lemma, part.pos, ...significant].join("/");
        if (!linked.has(cacheKey)) {
          const entries = byKey ? resolve(part, word, models, byKey, true) : [];
          for (const index of otherIndexes) entries.push(...resolve(part, word, models, index, false));
          linked.set(cacheKey, entries);
        }
        return {...part, entries: linked.get(cacheKey)};
      })
    }));
  }

  const api = {analyze};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.LatinMorphology = api;
})();
