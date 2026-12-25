(() => {
  "use strict";
  async function stemBuffer(stems) {
    if (typeof stems.gzip !== "string") throw new Error("Greek morphology data must be bundled.");
    const stream = new Blob([Uint8Array.from(atob(stems.gzip), c => c.charCodeAt(0))]).stream()
      .pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).arrayBuffer();
  }

  if (typeof module === "object" && module.exports) module.exports = {stemBuffer};
  else globalThis.VulcanusStems = {stemBuffer};
})();
