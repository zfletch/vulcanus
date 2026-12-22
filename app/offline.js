(() => {
  "use strict";
  const release = document.querySelector('meta[name="vulcanus-release"]').content;
  const available = isSecureContext && /^https?:$/.test(location.protocol) && "serviceWorker" in navigator && "indexedDB" in window;
  const scope = new URL("./",location.href).href;
  const workerURL = new URL("offline-worker.js",scope).href;
  let cachedStatus, estimate, display, progress, lastError = "", busy = false, persistenceRequested = false;
  const size = bytes => bytes < 1000000 ? Math.ceil(bytes/1000) + " kB" :
    new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(bytes/1000000) + " MB";

  function controller() {
    const worker = available && navigator.serviceWorker.controller;
    return worker?.scriptURL === workerURL ? worker : undefined;
  }

  async function workerForDownload() {
    const reg = await navigator.serviceWorker.register(workerURL,{scope,updateViaCache:"none"});
    if (reg.active && reg.active.state === "activated") return reg.active;
    const worker = reg.installing || reg.waiting || reg.active;
    if (!worker) throw new Error("The offline reader could not start. Reconnect and retry.");
    await new Promise((resolve,reject) => {
      function changed() {
        if (worker.state === "activated") finish();
        else if (worker.state === "redundant") finish(new Error("The offline reader could not start."));
      }
      function finish(error) {
        clearTimeout(timer); worker.removeEventListener("statechange",changed);
        if (error) reject(error); else resolve();
      }
      const timer = setTimeout(() => finish(new Error("The offline reader could not start. Retry the download.")),30000);
      worker.addEventListener("statechange",changed); changed();
    });
    return reg.active || worker;
  }

  function call(worker, op, id, version = release) {
    return new Promise((resolve,reject) => {
      const channel = new MessageChannel();
      // A browser can terminate a background worker. Allow long downloads while progress is arriving.
      let timer;
      function finish(error,value) {
        clearTimeout(timer); channel.port1.close();
        navigator.serviceWorker.removeEventListener("message",heartbeat);
        if (error) reject(error); else resolve(value);
      }
      function reset() {
        clearTimeout(timer);
        timer = setTimeout(() => finish(new Error("Download interrupted. Reopen Settings and retry.")),op === "status" ? 10000 : 120000);
      }
      function heartbeat(event) { if (event.source === worker && event.data?.offline && event.data.progress) reset(); }
      navigator.serviceWorker.addEventListener("message",heartbeat);
      channel.port1.onmessage = ({data}) => finish(data.error ? new Error(data.error) : null,data.value);
      reset();
      try { worker.postMessage({op,id,release:version},[channel.port2]); }
      catch (error) { finish(error); }
    });
  }

  function status(fresh = false) {
    const worker = controller();
    if (!worker) return Promise.resolve({managed:false,selected:[],ready:[]});
    if (!cachedStatus || fresh) cachedStatus = call(worker,"status").catch(error => { cachedStatus = undefined; throw error; });
    return cachedStatus;
  }

  async function sizes() {
    if (!estimate) estimate = (async () => {
      const res = await fetch("app/data/offline-v2.json?v="+release);
      if (!res.ok) throw new Error("Reconnect to get download sizes.");
      const manifest = await res.json();
      if (manifest.schema !== 1 || manifest.release !== release) throw new Error("Reload to see the current download sizes.");
      const sum = rows => rows.reduce((n,row) => n+row[1],0);
      const unique = new Map([...manifest.shared,...Object.values(manifest.editions).flat()].map(row=>[row[2],row]));
      return {all:sum([...unique.values()]),shared:sum(manifest.shared),editions:Object.fromEntries(Object.entries(manifest.editions).map(([id,rows]) => [id,sum(rows)]))};
    })().catch(error => { estimate = undefined; throw error; });
    return estimate;
  }

  async function savedEditions() {
    if (!controller()) return null;
    try { const value = await status(); return value.managed ? value.ready : null; }
    catch { return navigator.onLine ? null : []; }
  }

  async function readStems() {
    if (!controller()) return null;
    try {
      if (!(await status()).managed) return null;
      const res = await fetch("app/data/morpheus/stemlib.bin?v="+release);
      return res.ok ? await res.arrayBuffer() : null;
    } catch { return null; }
  }

  async function prepareUpdate(version) {
    const worker = controller();
    if (!worker) return true;
    return call(worker,"update",null,version);
  }

  function element(tag,text,className) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  function action(op,id,label,name) {
    const button = element("button",label,"offline-action");
    button.type = "button"; button.dataset.action = op; button.dataset.edition = id;
    if (name) button.setAttribute("aria-label",label+" "+name);
    return button;
  }

  function showProgress() {
    if (!display?.section.isConnected) return;
    const {section} = display, bar = section.querySelector("progress");
    bar.hidden = !progress;
    if (progress) {
      bar.max = progress.total || 1; bar.value = progress.done;
      section.querySelector(".offline-status").textContent = (progress.op === "update" ? "Updating" : "Downloading") +
        " · "+size(progress.done)+" of "+size(progress.total);
    } else section.querySelector(".offline-status").textContent = lastError || display.note || "";
    for (const button of section.querySelectorAll("button")) button.disabled = busy || !!progress || button.dataset.complete === "true";
  }

  async function refresh() {
    const view = display;
    if (!view?.section.isConnected || !available) return;
    const revision = ++view.revision;
    try {
      const state = await status(true);
      if (state.sizes) estimate = Promise.resolve(state.sizes);
      const totals = await sizes();
      if (view !== display || revision !== view.revision || !view.section.isConnected) return;
      const {section,names,directions,languageNames} = view;
      const focusId = section.contains(document.activeElement) ? document.activeElement.dataset.edition : null;
      const all = Object.keys(totals.editions);
      const allSize = totals.all ?? totals.shared + Object.values(totals.editions).reduce((n,v) => n+v,0);
      const controls = section.querySelector(".offline-controls");
      const shared = element("span","Shared reader and morphology · "+size(totals.shared));
      const complete = all.every(id => state.ready.includes(id));
      const allButton = action("download","*",complete ? "All downloaded" : "Download all · "+size(state.remaining ?? allSize));
      allButton.dataset.complete = String(complete);
      controls.replaceChildren(shared,allButton);
      if (state.partial && !state.progress) controls.append(action("discard","partial","Discard partial download"));
      const groups = [];
      for (const [lang,ids] of Object.entries(directions)) {
        const group = element("div",null,"offline-group");
        group.append(element("h3",languageNames[lang]));
        for (const id of ids.filter(id => Object.hasOwn(totals.editions,id))) {
          const ready = state.ready.includes(id), selected = state.selected.includes(id);
          const row = element("div",null,"offline-edition"); row.dataset.id = id;
          const text = element("div");
          text.append(element("span",names[id]),element("small",size(totals.editions[id]) +
            (ready ? " · Ready offline" : selected ? " · Incomplete" : "")));
          row.append(text);
          if (!ready) row.append(action("download",id,selected ? "Repair" : "Download",names[id]));
          if (selected) row.append(action("remove",id,"Remove",names[id]));
          group.append(row);
        }
        groups.push(group);
      }
      section.querySelector(".offline-list").replaceChildren(...groups);
      if (state.progress) progress = state.progress;
      let persistent = false;
      try { persistent = await navigator.storage?.persisted?.(); } catch { /* Storage policy varies by browser. */ }
      if (view !== display || revision !== view.revision) return;
      view.note = state.selected.length && !persistent ? "This browser may clear downloads to free space." : "";
      showProgress();
      if (focusId) [...section.querySelectorAll("button")].find(b => b.dataset.edition === focusId && !b.disabled)?.focus({preventScroll:true});
    } catch (error) {
      if (view === display && revision === view.revision) { view.note = error.message; showProgress(); }
    }
  }

  function mount(section,names,directions,languageNames) {
    display = {section,names,directions,languageNames,revision:0};
    if (!available) {
      section.querySelector(".offline-status").textContent = "Open the HTTPS site in a browser with offline storage to download dictionaries.";
      return;
    }
    section.addEventListener("click",async event => {
      const btn = event.target.closest("button[data-action]");
      if (!btn || busy || progress) return;
      busy = true; lastError = ""; display.note = btn.dataset.action === "download" ? "Preparing download…" : "Removing…"; showProgress();
      try {
        if (btn.dataset.action === "download" && !persistenceRequested) {
          persistenceRequested = true;
          // Request persistence during the user's gesture. A refusal still permits ordinary browser storage.
          const permission = navigator.storage?.persist?.();
          permission?.catch(() => {});
        }
        const worker = controller() || await workerForDownload();
        await call(worker,btn.dataset.action,btn.dataset.edition);
      } catch (error) { lastError = error.message; }
      finally { busy = false; progress = null; cachedStatus = undefined; await refresh(); showProgress(); }
    });
    refresh();
  }

  if (available) {
    navigator.serviceWorker.addEventListener("message",event => {
      if (!event.data?.offline || event.source?.scriptURL !== workerURL) return;
      if (event.data.progress) { progress = event.data.progress; showProgress(); return; }
      progress = null; cachedStatus = undefined;
      lastError = event.data.error || "";
      showProgress(); refresh();
    });
    navigator.serviceWorker.addEventListener("controllerchange",() => { cachedStatus = undefined; refresh(); });
    for (const type of ["online","offline","pageshow"]) window.addEventListener(type,() => { cachedStatus = undefined; refresh(); });
  }
  window.VulcanusOffline = {mount,savedEditions,readStems,prepareUpdate};
})();
