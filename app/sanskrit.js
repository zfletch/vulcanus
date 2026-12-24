(() => {
  "use strict";

  const vowels = {
    a:"अ", ā:"आा", i:"इि", ī:"ईी", u:"उु", ū:"ऊू", ṛ:"ऋृ", ṝ:"ॠॄ",
    ḷ:"ऌॢ", ḹ:"ॡॣ", e:"एे", ai:"ऐै", o:"ओो", au:"औौ"
  };
  const consonants = {
    k:"क", kh:"ख", g:"ग", gh:"घ", ṅ:"ङ", c:"च", ch:"छ", j:"ज", jh:"झ", ñ:"ञ",
    ṭ:"ट", ṭh:"ठ", ḍ:"ड", ḍh:"ढ", ṇ:"ण", t:"त", th:"थ", d:"द", dh:"ध", n:"न",
    p:"प", ph:"फ", b:"ब", bh:"भ", m:"म", y:"य", r:"र", l:"ल", v:"व",
    ś:"श", ṣ:"ष", s:"स", h:"ह", ḻ:"ळ"
  };
  const marks = {"ṃ":"ं", "m̐":"ँ", "ḥ":"ः", "'":"ऽ", "ẖ":"ᳲ", "ḫ":"ᳳ"};
  const letters = new Map([["ॐ","oṃ"]]), signs = new Map([["्",""]]);
  for (const [roman, glyphs] of Object.entries(vowels)) {
    letters.set(glyphs[0],roman);
    if (glyphs[1]) signs.set(glyphs[1],roman);
  }
  const stops = new Map(Object.entries(consonants).map(([roman,glyph])=>[glyph,roman]));
  for (const [roman,glyph] of Object.entries(marks)) letters.set(glyph,roman);

  const isDevanagari = text => /[\u0900-\u097f]/u.test(text);

  function romanize(text) {
    let result = "";
    for (let i=0; i<text.length; i++) {
      const ch = text[i], next = text[i+1];
      if (stops.has(ch)) {
        const consonant = stops.get(ch);
        const vowel = signs.get(next) ?? "a";
        result += consonant + vowel;
        if (signs.has(next)) i++;
        // As in the source transcription, distinguish a conjunct from
        // a single aspirate, and consecutive vowels from a diphthong.
        if (!vowel && text[i+1] === "ह" && Object.hasOwn(consonants,consonant+"h")) result += "·";
      } else if ((ch === "इ" || ch === "उ") && result.endsWith("a")) {
        result += ch === "इ" ? "ï" : "ü";
      } else {
        result += letters.get(ch) ?? ch;
      }
    }
    return result;
  }

  function key(text) {
    const lower = text.toLowerCase().normalize("NFC");
    const word = isDevanagari(lower) ? romanize(lower.replace(/[\u200c\u200d\u0951\u0952\u1ce0]/gu,"")) : lower;
    // Pitch on vowels is editorial. Length, retroflexion and the three
    // sibilants are lexical. In particular, never strip the acute from ś.
    return word.normalize("NFD").replace(/([aiurleo]\p{M}*?)[\u0300\u0301]/gu,"$1")
      .normalize("NFC").replaceAll("ṁ","ṃ").replace(/[’ʼ]/gu,"'").replace(/\s+/gu," ").trim();
  }

  const phonemes = /[kgcjṭḍtdpb]h|a[iu]|m̐|./gsu;
  const order = new Map([...Object.keys(vowels),"m̐","ṃ","ḥ",...Object.keys(consonants)]
    .map((letter,i)=>[letter,String.fromCharCode(65+i)]));

  function sortKey(word) {
    return word.replace(phonemes,letter=>order.get(letter) ?? letter);
  }

  function devanagari(word) {
    let result = "", pending = false;
    for (const [sound] of word.normalize("NFC").matchAll(phonemes)) {
      if (sound === "·" && pending) continue;
      if (Object.hasOwn(vowels,sound)) {
        result += pending ? vowels[sound].slice(1) : vowels[sound][0];
        pending = false;
        continue;
      }
      if (pending) result += "्";
      pending = Object.hasOwn(consonants,sound);
      if (pending) result += consonants[sound];
      else if (sound === "ï" || sound === "ü") result += sound === "ï" ? "इ" : "उ";
      else result += marks[sound] ?? sound;
    }
    return result + (pending ? "्" : "");
  }

  // Only for <s> passages imported from Cologne. The search key would
  // discard the pitch, change punctuation and collapse the source spacing.
  const pitchSigns = {"\u0301":"\u0951", "\u0331":"\u0952", "\u0300":"\u1ce0"};
  function articleDevanagari(text) {
    // Match accents on vowels only. The marks in ś and ḻ belong to the consonants.
    const roman = text.normalize("NFD").replace(/((?:[aeiou]|[rl]\u0323)[\u0304\u0308]?)([\u0301\u0331\u0300])/gu,
      (_,vowel,pitch) => vowel + pitchSigns[pitch]).normalize("NFC");
    // Keep the entire passage as supplied if any part is outside the transcription.
    if (isDevanagari(text.replaceAll("॰",""))) return null;
    const result = devanagari(roman);
    const unsupported = /[^\u0900-\u097f\u1ce0\u1cf2\u1cf3\s0-9,.:;!?&()+="“”‘’\[\]…°˚—√-]/u;
    if (result === text || unsupported.test(result)) return null;
    // A tone sign follows the nasal or visarga sign of the same syllable.
    return result.replace(/([\u0951\u0952\u1ce0])([ंःँ])/gu,"$2$1");
  }

  function display(word, query) {
    return isDevanagari(query) ? devanagari(word) : word;
  }

  async function analyze(word, load, unpack) {
    const {starts,blocks,labels} = await load("heritage/forms");
    let left = 0, right = starts.length;
    while (left < right) {
      const mid = (left+right) >>> 1;
      if (starts[mid] <= word) left = mid+1;
      else right = mid;
    }
    const groups = new Map(), raw = [];
    if (left) {
      const data = await unpack(await load("heritage/"+blocks[left-1]));
      const rows = Object.hasOwn(data,word) ? data[word] : [];
      for (const [form,stem,head,index] of rows) {
        const [lemma,homonym] = head.split("#");
        for (const [pos,features,tags] of labels[index]) {
          const id = stem+"|"+pos;
          if (!groups.has(id)) groups.set(id,{lemma,homonym,citation:lemma,pos,features:[],native:[]});
          const group = groups.get(id);
          if (features && !group.features.includes(features)) group.features.push(features);
          raw.push(form+" → "+stem+" · "+tags);
        }
      }
    }
    return {groups:[...groups.values()],raw:raw.join("\n")};
  }

  const fromDictionaries = ["mw","ap90","md","bop","gra","wiktsa"];
  const toDictionaries = ["ae","mwe"];
  const api = {key,display,devanagari,articleDevanagari,isDevanagari,sortKey,analyze,fromDictionaries,toDictionaries};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.VulcanusSanskrit = api;
})();
