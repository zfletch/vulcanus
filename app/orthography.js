(() => {
  "use strict";

  const Sanskrit = typeof module === "object" && module.exports ? require("./sanskrit") : globalThis.VulcanusSanskrit;
  const joinHeadword = word => word.replace(/([\p{L}\p{M}])[-\u00ad\u2010\u2011](?=\p{L})/gu,"$1");
  const unmarked = word => word.normalize("NFD").replace(/\p{M}/gu,"").normalize("NFC");
  const latinDisplay = word => joinHeadword(word).replace(/j/g,"i").replace(/J/g,"I");

  // This module runs unchanged in the reader and the Node search-index builder.
  // Lowercasing before removing marks preserves the base vowel of Greek prosgegrammeni.
  function key(lang, text) {
    if (lang === "sa" || lang === "en-sa") return Sanskrit.key(joinHeadword(text.normalize("NFC")));
    const folded = unmarked(joinHeadword(text.normalize("NFD").toLowerCase()))
      .replaceAll("æ","ae").replaceAll("œ","oe").replace(/\s+/gu," ").trim();
    if (lang === "la") return folded.replaceAll("j","i").replaceAll("v","u");
    // Greek letter case folding includes typographic forms such as Bailly’s ϐ.
    if (lang === "grc") return folded.replace(/\p{Script=Greek}+/gu, run => run.toUpperCase().toLowerCase()).replaceAll("ς","σ");
    return folded;
  }

  // Every occurrence of these marked spellings has a matching bare spelling in
  // that same source record. The corpus test checks this across all six editions.
  const pairedGreekSpellings = new Set([
    // LSJ printed headings and head text or entry keys.
    "ἀπαμυνταί.", "ἀπανᾶν.", "ἁπαξοί.", "ἀπομᾰκᾰρίζω.", "ἑταιρ-οσύνη.",
    "πλωτ-άρχης.", "προανα-σκευάζομαι.", "ὑσκυθά.", "χρῡσό-ξῠλον.",
    // Middle Liddell orthographies and entry keys. Bailly independently indexes πός*.
    "Ἔρα*", "ἔργω*", "θράω*", "καλλιγύναιξ*", "κίκω*", "λύκη*", "ῥύω*",
    "στρατάω*", "σχέθω*", "φένω†", "φλάζω*",
    // Autenrieth orthographies and entry keys.
    "ἐεργάθω:", "ἐέργνῡμι:", "εἴρη:", "κατα-κείρω:", "Νομῑ́ων:"
  ].map(word => key("grc",word)));

  function headwordSpelling(lang,word) {
    if (lang !== "grc") return word;
    let head = word.trimEnd();
    if (/[··]$/u.test(head)) {
      const bare = head.slice(0,-1).trimEnd();
      // Strip a separator after a heading, never a run or the sign's own entry.
      if (bare && !/[··]$/u.test(bare)) head = bare;
    }
    if (/[.:*†]$/u.test(head) && pairedGreekSpellings.has(key("grc",head))) return head.slice(0,-1);
    return head;
  }

  const headwordKey = (lang,word) => key(lang,headwordSpelling(lang,word));
  const api = {joinHeadword,unmarked,latinDisplay,key,headwordSpelling,headwordKey};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.VulcanusOrthography = api;
})();
