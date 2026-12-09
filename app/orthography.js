(() => {
  "use strict";

  const joinHeadword = word => word.replace(/([\p{L}\p{M}])[-\u00ad\u2010\u2011](?=\p{L})/gu,"$1");
  const unmarked = word => word.normalize("NFD").replace(/\p{M}/gu,"").normalize("NFC");
  const latinDisplay = word => joinHeadword(word).replace(/j/g,"i").replace(/J/g,"I");

  // This module runs unchanged in the reader and the Node search-index builder.
  // Lowercasing before removing marks preserves the base vowel of Greek prosgegrammeni.
  function key(lang, text) {
    const folded = unmarked(joinHeadword(text.normalize("NFD").toLowerCase()))
      .replaceAll("æ","ae").replaceAll("œ","oe").replace(/\s+/gu," ").trim();
    if (lang === "la") return folded.replaceAll("j","i").replaceAll("v","u");
    // Greek letter case folding includes typographic forms such as Bailly’s ϐ.
    if (lang === "grc") return folded.replace(/\p{Script=Greek}+/gu, run => run.toUpperCase().toLowerCase()).replaceAll("ς","σ");
    return folded;
  }

  const api = {joinHeadword,unmarked,latinDisplay,key};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.VulcanusOrthography = api;
})();
