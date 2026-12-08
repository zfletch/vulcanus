(() => {
  "use strict";
  async function stemStorage(mode, operation) {
    let db;
    try {
      if (!globalThis.indexedDB) return;
      db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("vulcanus-morpheus", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("stems");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction("stems", mode);
        const request = operation(transaction.objectStore("stems"));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } catch {
      // Storage can be unavailable or full. The current lookup can still use the download.
      return undefined;
    } finally {
      db?.close();
    }
  }

  async function stemBuffer(stems, {readPacked, remember = true, progress} = {}) {
    if (stems.gzip) {
      const stream = new Blob([Uint8Array.from(atob(stems.gzip), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"));
      return new Response(stream).arrayBuffer();
    }

    // On Pages each browser acquires the pinned Alpheios files from upstream.
    async function verified(buffer) {
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
      return Array.from(digest, b => b.toString(16).padStart(2, "0")).join("") === stems.sha256;
    }
    if (readPacked) {
      const packed = await readPacked();
      if (packed && await verified(packed)) return packed;
    }
    const cached = await stemStorage("readonly", store => store.get(stems.sha256));
    if (cached instanceof ArrayBuffer && await verified(cached)) return cached;

    let total = 0;
    const parts = stems.files.map(([path, size]) => {
      const offset = total;
      total += size;
      return {path, size, offset};
    });
    const data = new Uint8Array(total);
    const pending = parts.values();
    // Cap simultaneous requests on the first lookup, especially on phones.
    async function download() {
      for (const {path, size, offset} of pending) {
        const url = new URL(path, stems.baseURL);
        const response = await fetch(url, {credentials:"omit", referrerPolicy:"no-referrer", signal:AbortSignal.timeout?.(60000)});
        if (!response.ok) throw new Error("Could not load Greek morphology data (" + response.status + ")");
        const part = new Uint8Array(await response.arrayBuffer());
        if (part.length !== size) throw new Error("Incomplete Greek morphology data");
        data.set(part, offset);
        progress?.(part.length);
      }
    }
    await Promise.all(Array.from({length:Math.min(8, parts.length)}, download));
    if (!await verified(data)) throw new Error("Greek morphology data checksum mismatch");
    if (remember) await stemStorage("readwrite", store => store.put(data.buffer, stems.sha256));
    return data.buffer;
  }

  if (typeof module === "object" && module.exports) module.exports = {stemBuffer};
  else globalThis.VulcanusStems = {stemBuffer};
})();
