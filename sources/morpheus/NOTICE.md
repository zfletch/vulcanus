# Morpheus for Ancient Greek

Vulcanus uses the [libmorpheus WebAssembly binding](https://github.com/defense-humanites/libmorpheus/blob/main/docs/wasm.md), published as `@libmorpheus/wasm` 0.3.0. It contains libmorpheus 0.6.0, ABI 2, compiled with Emscripten 4.0.15. The original [release package](wasm-0.3.0.tgz) includes the binding, notices, and licenses. The JavaScript binding is AGPL-3.0-or-later. The compiled module carries AGPL-3.0-or-later, MPL-2.0, and MIT notices. [Corresponding source](https://github.com/defense-humanites/libmorpheus/tree/v0.6.0).

Vulcanus bundles the [Perseids Project Greek stem library](https://github.com/perseids-tools/morpheus/tree/ab6898ffed335fc6169fa02c9940657a9b5a78e0/stemlib/Greek) at revision `ab6898ffed335fc6169fa02c9940657a9b5a78e0`, distributed by Perseids under the [Mozilla Public License 2.0](stemlib/UPSTREAM-LICENSE). The [acquisition receipt](stemlib/MORPHEUS-DATA.json) records the exact upstream tree and subset verified by `@libmorpheus/data` 0.3.0. The [manifest](stemlib/stemlib-manifest.json) records the size and SHA-256 of each of the 158 unchanged Greek runtime files included in this repository. The original source, including index-production scripts, is available at the pinned Perseids revision. The build checks each file, concatenates them in manifest order, compresses the bytes and embeds them in a local script; no morphological transformations or additions are made.

The WebAssembly module and bundled stem library are served by Vulcanus on every host and included in offline dictionary downloads. No upstream network request is made for parsing. An unaccented query uses Morpheus's accent-insensitive option. Readings with distinct inflection or dialect stay available, and the result includes the engine's original Beta Code output. The Perseids and previously used Alpheios datasets are not identical; analyses may differ.

To reproduce the input subset (only when replacing or verifying the committed source files, not during normal builds):

```sh
mkdir /tmp/morpheus-data
tar -xzf sources/morpheus/data-0.3.0.tgz -C /tmp/morpheus-data
node /tmp/morpheus-data/package/data.js --dataset perseids --subset runtime --languages grc --manifest --output /tmp/perseids-stemlib
```
