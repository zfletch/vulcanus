/* The registration is scoped to this copy of the reader. Only a download opts it in. */
"use strict";
importScripts("app/stems.js");

const scope = self.registration.scope;
const virtualStems = "app/data/morpheus/stemlib.bin";
const releaseID = /^[0-9a-f]{24}$/;
const databaseName = "vulcanus-offline-v1:" + new URL(scope).pathname;
let connection, knownState, work = Promise.resolve(), latestProgress;
const paths = new WeakMap(), clientVersions = new Map();

function request(result) {
  return new Promise((resolve,reject) => {
    result.onsuccess = () => resolve(result.result);
    result.onerror = () => reject(result.error);
  });
}

function database() {
  if (!connection) connection = (async () => {
    const open = indexedDB.open(databaseName,1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("assets");
      open.result.createObjectStore("meta");
    };
    const db = await request(open);
    db.onversionchange = () => { db.close(); connection = undefined; knownState = undefined; };
    return db;
  })().catch(error => { connection = undefined; throw error; });
  return connection;
}

async function read(store, key) {
  const tx = (await database()).transaction(store);
  return request(tx.objectStore(store).get(key));
}

async function assetKeys() {
  const tx = (await database()).transaction("assets");
  return new Set(await request(tx.objectStore("assets").getAllKeys()));
}

function completed(tx) {
  return new Promise((resolve,reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("Storage transaction interrupted."));
    tx.onerror = () => {}; // The final abort carries the actual storage error.
  });
}

async function saveAsset(hash, buffer) {
  const tx = (await database()).transaction("assets","readwrite");
  const done = completed(tx);
  tx.objectStore("assets").put(buffer,hash);
  await done;
}

async function state() {
  if (!knownState) knownState = await read("meta","reader") || {};
  return knownState;
}

function files(snapshot) {
  if (!snapshot) return [];
  const {manifest,selected} = snapshot;
  return manifest.shared.concat(selected.flatMap(id => manifest.editions[id]));
}

function records(manifest) {
  if (!paths.has(manifest)) paths.set(manifest,new Map(
    manifest.shared.concat(...Object.values(manifest.editions)).map(row => [row[0],row])));
  return paths.get(manifest);
}

// Publish one complete generation in a transaction. Network work never changes the active pointer.
// Retain the last generation for open tabs. Releases share identical blobs by SHA-256.
async function commit(next, requireComplete) {
  const tx = (await database()).transaction(["assets","meta"],"readwrite");
  const done = completed(tx), assets = tx.objectStore("assets");
  const needed = files(next.active).map(row => row[2]);
  const keep = new Set(needed.concat(files(next.previous).map(row => row[2])));
  const keys = assets.getAllKeys();
  let missing = false;
  keys.onsuccess = () => {
    const have = new Set(keys.result);
    if (requireComplete && needed.some(hash => !have.has(hash))) { missing = true; tx.abort(); return; }
    tx.objectStore("meta").put(next,"reader");
    for (const key of have) if (!keep.has(key)) assets.delete(key);
  };
  try { await done; } catch (error) {
    if (missing) throw new Error("Some files are missing. Retry the download.");
    throw error;
  }
  knownState = next;
}

async function notify(message) {
  const windows = await self.clients.matchAll({type:"window",includeUncontrolled:true});
  for (const client of windows) if (client.url.startsWith(scope)) client.postMessage({offline:true,...message});
}

const sanskritEditions = ["mw","ap90","md"];

function validate(manifest, release) {
  if (manifest.schema !== 1 || manifest.release !== release || !releaseID.test(release))
    throw new Error("The new edition list is not available yet.");
  const rows = records(manifest);
  const required = ["index.html","app/manifest.webmanifest","app/main.js","app/greek.js","app/stems.js",
    "app/data/morpheus/engine.js","app/data/morpheus/stems.js",
    ...((manifest.lookupFormat === 2) ? ["ascii","quantity","citations"] : ["ascii","generator","macronizer","quantity","surface"])
      .map(x => "app/data/models/" + x + ".js")];
  if (manifest.lookupFormat === 2) required.push("app/text-search.js","app/orthography.js");
  if (sanskritEditions.some(id=>manifest.editions[id])) required.push("app/sanskrit.js");
  if (required.some(path => !manifest.shared.some(row => row[0] === path))) throw new Error("Incomplete reader files.");
  for (const [path,size,hash] of rows.values()) {
    if (!new URL(path,scope).href.startsWith(scope) || !/^[a-zA-Z0-9._/-]+$/.test(path) || path.split("/").includes("..") ||
        !Number.isSafeInteger(size) || size < 0 || !/^[0-9a-f]{64}$/.test(hash)) throw new Error("Invalid offline file list.");
  }
  if (manifest.upstream && (!rows.has(virtualStems) || rows.get(virtualStems)[2] !== manifest.upstream.sha256 ||
      !/^https:\/\/raw\.githubusercontent\.com\/alpheios-project\/morpheus\/[0-9a-f]{40}\/dist\/stemlib\/$/.test(manifest.upstream.baseURL) ||
      !manifest.upstream.files.every(([path,size]) => /^Greek\/[\w./-]+$/.test(path) && !path.includes("..") && Number.isSafeInteger(size) && size >= 0)))
    throw new Error("Invalid Greek morphology inventory.");
  return manifest;
}

async function fetchManifest(release) {
  const get = name => fetch(new URL("app/data/"+name+"?v="+release,scope),{cache:"no-store"});
  let response = await get("offline-v2.json");
  if (response.status === 404) response = await get("offline.json");
  if (!response.ok) throw new Error("Could not load the offline file list.");
  return validate(await response.json(),release);
}

const hex = bytes => Array.from(new Uint8Array(bytes),byte => byte.toString(16).padStart(2,"0")).join("");

async function downloadAsset(row, manifest, tick) {
  const [path,size,hash] = row;
  let buffer;
  if (path === virtualStems) {
    // Reuse a previously verified ordinary Greek lookup, or acquire the pinned files from upstream.
    buffer = await VulcanusStems.stemBuffer(manifest.upstream,{remember:false,progress:tick});
  } else {
    const url = new URL(path,scope);
    url.searchParams.set("v",manifest.release);
    const response = await fetch(url,{cache:"no-store",signal:AbortSignal.timeout?.(60000)});
    if (!response.ok) throw new Error("Download interrupted (HTTP " + response.status + "). Reconnect and retry.");
    buffer = await response.arrayBuffer();
  }
  if (buffer.byteLength !== size || hex(await crypto.subtle.digest("SHA-256",buffer)) !== hash)
    throw new Error("The downloaded file did not match this release. Retry when the site has finished updating.");
  return buffer;
}

async function checkEdition(manifest, id) {
  const rows = manifest.editions[id], prefix = "app/data/" + id + "/";
  const index = rows.find(row => row[0] === prefix + "index.js");
  const buffer = index && await read("assets",index[2]);
  const text = buffer && new TextDecoder().decode(buffer), marker = "document.currentScript.lexiconData=";
  if (!text?.startsWith(marker)) throw new Error("Missing dictionary index.");
  const {blocks,search} = JSON.parse(text.slice(marker.length).replace(/;\s*$/,""));
  const names = new Set(rows.map(row => row[0]));
  if (!blocks.length || blocks.some(block => !names.has(prefix + block + ".js")))
    throw new Error("The download is missing dictionary articles.");
  if (manifest.lookupFormat === 2 && (!search?.filters?.length || !search.chunks?.length ||
      [...search.filters,...search.chunks.map(chunk=>chunk[1])].some(file=>!names.has(prefix+file+".js"))))
    throw new Error("The download is missing article text search files.");
  if (sanskritEditions.includes(id)) {
    const forms = rows.find(row => row[0] === "app/data/heritage/forms.js");
    const data = forms && await read("assets",forms[2]);
    const script = data && new TextDecoder().decode(data);
    if (!script?.startsWith(marker)) throw new Error("Missing Sanskrit Heritage index.");
    const bank = JSON.parse(script.slice(marker.length).replace(/;\s*$/,""));
    if (!bank.blocks.length || bank.starts.length !== bank.blocks.length ||
        bank.blocks.some(block=>!names.has("app/data/heritage/"+block+".js")))
      throw new Error("The download is missing Sanskrit Heritage forms.");
  }
}

function snapshotFor(saved, version) {
  return [saved.active,saved.previous].find(s => s && (!version || s.manifest.release === version));
}

function sizeInfo(manifest) {
  const total = list => list.reduce((n,row) => n + row[1],0);
  return {shared:total(manifest.shared),editions:Object.fromEntries(Object.entries(manifest.editions).map(([id,rows]) => [id,total(rows)]))};
}

async function retirePrevious() {
  const saved = await state();
  if (!saved.previous) return;
  const windows = (await self.clients.matchAll({type:"window"})).filter(client => {
    const url = new URL(client.url);
    return url.origin + url.pathname === scope || url.origin + url.pathname === scope + "index.html";
  });
  if (windows.length && windows.every(client => clientVersions.get(client.id) === saved.active.manifest.release)) {
    await commit({active:saved.active},true);
    for (const id of clientVersions.keys()) if (!windows.some(client => client.id === id)) clientVersions.delete(id);
  }
}

async function status(version) {
  const saved = await state(), snap = snapshotFor(saved,version);
  const keys = await assetKeys();
  const committed = new Set([...files(saved.active),...files(saved.previous)].map(row => row[2]));
  const partial = [...keys].some(key => !committed.has(key));
  if (!snap) return {managed:!!saved.active,selected:[],ready:[],partial,progress:latestProgress};
  const complete = rows => rows.every(row => keys.has(row[2]));
  const ready = complete(snap.manifest.shared) ? snap.selected.filter(id => complete(snap.manifest.editions[id])) : [];
  const remaining = new Map();
  for (const [,size,hash] of records(snap.manifest).values()) if (!keys.has(hash)) remaining.set(hash,size);
  return {managed:true,release:snap.manifest.release,selected:snap.selected,ready,partial,
    sizes:sizeInfo(snap.manifest),remaining:[...remaining.values()].reduce((n,v) => n+v,0),progress:latestProgress};
}

function readableError(error) {
  if (error.name === "QuotaExceededError") return "Insufficient storage. Free space or remove a dictionary and retry.";
  if (error.name === "TypeError" || error.name === "NetworkError" || error.name === "TimeoutError")
    return "Download interrupted. Reconnect and retry.";
  return error.message || "The download could not finish.";
}

async function change({op,release,id}) {
  const saved = await state(), active = saved.active;
  if (op === "discard") {
    await commit(saved,false);
    await notify({changed:true});
    return true;
  }
  if (op === "remove") {
    const drop = snap => snap && {...snap,selected:snap.selected.filter(name => name !== id)};
    const next = drop(active);
    await commit(next?.selected.length ? {active:next,previous:drop(saved.previous)} : {},false);
    await notify({changed:true});
    return true;
  }
  if (op === "update" && (!active || active.manifest.release === release)) return true;
  if (op === "download" && active && active.manifest.release !== release)
    throw new Error("Reload the reader to download this edition.");
  const manifest = active?.manifest.release === release ? active.manifest : await fetchManifest(release);
  const selected = new Set(active?.selected || []);
  if (op === "download") {
    if (id === "*") Object.keys(manifest.editions).forEach(name => selected.add(name));
    else if (Object.hasOwn(manifest.editions,id)) selected.add(id);
    else throw new Error("Unknown dictionary.");
  }
  for (const name of selected) if (!Object.hasOwn(manifest.editions,name)) throw new Error("A saved dictionary is missing from the new release.");
  const next = {manifest,selected:[...selected]};
  const keys = await assetKeys();
  const unique = new Map(files(next).map(row => [row[2],row]));
  const pending = [...unique.values()].filter(row => !keys.has(row[2]));
  const total = pending.reduce((n,row) => n + row[1],0);
  let written = 0, partialStems = 0, last = 0;
  function progress(force = false) {
    latestProgress = {op,id,done:Math.min(total,written+partialStems),total};
    if (force || Date.now()-last > 180) { last = Date.now(); notify({progress:latestProgress}).catch(() => {}); }
  }
  progress(true);
  try {
    const estimate = await self.navigator.storage?.estimate?.().catch(() => null);
    if (estimate && total > estimate.quota-estimate.usage) throw new DOMException("Insufficient storage","QuotaExceededError");
    let failure;
    const queue = pending.values();
    async function take() {
      for (const row of queue) {
        if (failure) return;
        try {
          const body = await downloadAsset(row,manifest,amount => { partialStems += amount; progress(); });
          await saveAsset(row[2],body);
          if (row[0] === virtualStems) partialStems = 0;
          written += row[1]; progress();
        } catch (error) { failure ||= error; return; }
      }
    }
    await Promise.all(Array.from({length:Math.min(6,pending.length)},take));
    if (failure) throw failure;
    for (const name of selected) await checkEdition(manifest,name);
    await commit({active:next,previous:op === "update" ? active : saved.previous},true);
    latestProgress = undefined;
    await notify({changed:true});
    return true;
  } finally { latestProgress = undefined; }
}

self.addEventListener("activate",event => event.waitUntil(self.clients.claim()));
self.addEventListener("message",event => {
  const command = event.data, port = event.ports[0];
  if (!port || !event.source?.url?.startsWith(scope) || !releaseID.test(command?.release)) return;
  let job;
  if (command.op === "status") {
    clientVersions.set(event.source.id,command.release);
    job = status(command.release);
    work = work.then(retirePrevious).catch(() => {});
    event.waitUntil(work);
  }
  else if (["download","remove","discard","update"].includes(command.op)) {
    job = work.then(() => change(command));
    work = job.catch(() => {});
  } else return;
  event.waitUntil(job.then(value => port.postMessage({value}),async error => {
    const message = readableError(error);
    await notify({error:message});
    port.postMessage({error:message});
  }));
});

const types = {html:"text/html",js:"text/javascript",css:"text/css",woff2:"font/woff2",webmanifest:"application/manifest+json",
  png:"image/png",svg:"image/svg+xml",json:"application/json",pdf:"application/pdf",bin:"application/octet-stream",tgz:"application/gzip"};
function serveBlob(blob,path,range) {
  const mime = types[path.split(".").pop()] || "text/plain";
  const headers = {"Content-Type":mime,"Content-Length":String(blob.size),"Cache-Control":"no-store"};
  if (range && mime === "application/pdf") {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (match) {
      const start = Number(match[1]), end = match[2] ? Math.min(Number(match[2]),blob.size-1) : blob.size-1;
      if (start > end) return new Response(null,{status:416,headers:{"Content-Range":"bytes */"+blob.size}});
      headers["Content-Range"] = "bytes "+start+"-"+end+"/"+blob.size;
      headers["Content-Length"] = String(end-start+1);
      return new Response(blob.slice(start,end+1),{status:206,headers});
    }
  }
  return new Response(blob,{headers});
}

async function respond(event,url,path) {
  let saved;
  try { saved = await state(); } catch { return fetch(event.request); }
  const active = saved.active;
  if (!active) return fetch(event.request);
  const version = url.searchParams.get("v") || url.searchParams.get("_v");
  const nav = path === "index.html";
  let snapshot = snapshotFor(saved,version) || (!version || (nav && event.request.mode === "navigate") ? active : null);
  if (!snapshot) return new Response("This reader version is no longer available. Reload the reader.",{status:409});
  // Font URLs are pinned to their upstream revision in CSS, independent of the reader release.
  if (!version && path.startsWith("app/fonts/") && saved.previous && !records(snapshot.manifest).has(path)) {
    snapshot = saved.previous;
  }
  const row = records(snapshot.manifest).get(path);
  if (!row) return path.startsWith("app/data/") ? new Response(null,{status:404}) : fetch(event.request);
  // Only serve committed data. A verified file staged by an interrupted download is not a saved dictionary.
  const group = path === "sources/autenrieth/homericdictiona00aute.pdf" ? "aut" : /^app\/data\/([^/]+)\//.exec(path)?.[1];
  const selected = group === "heritage" ? snapshot.selected.some(id=>sanskritEditions.includes(id)) :
    !Object.hasOwn(snapshot.manifest.editions,group) || snapshot.selected.includes(group);
  const stored = selected && await read("assets",row[2]);
  if (stored && stored.byteLength === row[1]) return serveBlob(new Blob([stored]),path,event.request.headers.get("Range"));
  if (path === virtualStems) return new Response(null,{status:404});
  try {
    const verified = await downloadAsset(row,snapshot.manifest);
    return serveBlob(new Blob([verified]),path,event.request.headers.get("Range"));
  } catch (error) {
    if (!nav || event.request.mode !== "navigate") throw error;
    // If the stored shell was evicted after the host moved on, recover a complete newer generation.
    const marker = await fetch(new URL("app/release.json",scope),{cache:"no-store"});
    if (!marker.ok) throw error;
    const {version:latest} = await marker.json();
    if (!releaseID.test(latest) || latest === active.manifest.release) throw error;
    const repair = work.then(() => change({op:"update",release:latest}));
    work = repair.catch(() => {});
    await repair;
    const fresh = (await state()).active;
    const html = fresh && records(fresh.manifest).get("index.html");
    const buffer = html && await read("assets",html[2]);
    if (!buffer || buffer.byteLength !== html[1]) throw error;
    return serveBlob(new Blob([buffer]),path);
  }
}

self.addEventListener("fetch",event => {
  const req = event.request;
  if (req.method !== "GET" || !req.url.startsWith(scope)) return;
  const url = new URL(req.url), base = new URL(scope);
  const path = url.pathname.slice(base.pathname.length) || "index.html";
  if (path === "app/release.json" || path === "app/data/offline.json" || path === "app/data/offline-v2.json" || path === "offline-worker.js") return;
  event.respondWith(respond(event,url,path).catch(() => new Response(
    path === "index.html" ? "Offline reader files are unavailable. Reconnect and download a dictionary in Settings." : "This file is unavailable offline.",
    {status:503,headers:{"Content-Type":"text/plain","Cache-Control":"no-store"}})));
});
