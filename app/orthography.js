(() => {
  "use strict";

  // Classical dictionaries mark internal compound boundaries in print. A dash
  // at the edge of an affix, or between separate words, has a different meaning.
  const joinHeadword = word => word.replace(/([\p{L}\p{M}])[-\u00ad\u2010\u2011](?=\p{L})/gu,"$1");

  const api = {joinHeadword};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.VulcanusOrthography = api;
})();
