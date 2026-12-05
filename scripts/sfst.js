/* Reader for the little-endian, standard SFST files in the LatMor distribution. */
(() => {
  "use strict";

  class SFST {
    constructor(source) {
      const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
      const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (bytes.length < 8 || bytes[0] !== 0x61) {
        throw new Error("Expected a standard SFST transducer.");
      }

      const nodeCount = data.getUint32(1, true);
      const arcCapacity = Math.floor((bytes.length - 5 - 3 * nodeCount) / 8);
      if (!nodeCount || arcCapacity < 0) throw new Error("Invalid SFST state count.");
      this.start = new Int32Array(nodeCount).fill(-1);
      this.degree = new Uint16Array(nodeCount);
      this.final = new Uint8Array(nodeCount);
      this.lower = new Uint16Array(arcCapacity);
      this.upper = new Uint16Array(arcCapacity);
      this.destination = new Uint32Array(arcCapacity);

      // A state's first incoming arc is immediately followed by its record.
      // Reserve a contiguous slice for all its arcs before reading its children.
      let cursor = 5;
      let arcCount = 0;
      const frames = [];
      const readNode = (node) => {
        const final = data.getUint8(cursor);
        const degree = data.getUint16(cursor + 1, true);
        cursor += 3;
        if (final > 1 || arcCount + degree > arcCapacity) throw new Error("Invalid SFST state.");
        this.start[node] = arcCount;
        this.degree[node] = degree;
        this.final[node] = final;
        frames.push({next: arcCount, end: arcCount + degree});
        arcCount += degree;
      };

      readNode(0);
      while (frames.length) {
        const frame = frames[frames.length - 1];
        if (frame.next === frame.end) {
          frames.pop();
          continue;
        }
        const edge = frame.next++;
        const target = data.getUint32(cursor + 4, true);
        if (target >= nodeCount) throw new Error("Invalid SFST destination.");
        this.lower[edge] = data.getUint16(cursor, true);
        this.upper[edge] = data.getUint16(cursor + 2, true);
        this.destination[edge] = target;
        cursor += 8;
        if (this.start[target] === -1) readNode(target);
      }
      if (this.start.includes(-1)) throw new Error("Incomplete SFST graph.");

      const utf8 = data.getUint8(cursor);
      const symbols = data.getUint16(cursor + 1, true);
      const decoder = new TextDecoder(utf8 ? "utf-8" : "windows-1252", {fatal: true});
      this.symbols = [];
      cursor += 3;
      for (let i = 0; i < symbols; i++) {
        const id = data.getUint16(cursor, true);
        const end = bytes.indexOf(0, cursor + 2);
        if (end === -1) throw new Error("Unterminated SFST symbol.");
        this.symbols[id] = decoder.decode(bytes.subarray(cursor + 2, end));
        cursor = end + 1;
      }
      this.symbols[0] = ""; // Input and output epsilon.
      const pairCount = data.getUint16(cursor, true);
      if (cursor + 2 + 4 * pairCount !== bytes.length) throw new Error("Invalid SFST alphabet.");
    }

    analyze(word, {foldIJUV = false} = {}) {
      if (!foldIJUV) return this.lookup(word, this.upper, this.lower);
      const fold = (s) => s.replace(/j/g, "i").replace(/J/g, "I").replace(/v/g, "u").replace(/V/g, "U");
      if (!this.foldedSymbols) this.foldedSymbols = this.symbols.map(fold);
      return this.lookup(fold(word), this.upper, this.lower, this.foldedSymbols);
    }

    generate(analysis) {
      return this.lookup(analysis, this.lower, this.upper);
    }

    lookup(input, matching, emitting, alphabet = this.symbols) {
      const text = input.normalize("NFC");
      const results = new Set();
      const stack = [{node: 0, offset: 0, output: ""}];
      while (stack.length) {
        const {node, offset, output} = stack.pop();
        if (offset === text.length && this.final[node]) results.add(output);
        const first = this.start[node];
        for (let i = first + this.degree[node] - 1; i >= first; i--) {
          const token = alphabet[matching[i]];
          if (text.startsWith(token, offset)) {
            stack.push({
              node: this.destination[i],
              offset: offset + token.length,
              output: output + this.symbols[emitting[i]],
            });
          }
        }
      }
      return Array.from(results);
    }
  }

  if (typeof module === "object" && module.exports) module.exports = SFST;
  else globalThis.SFST = SFST;
})();
