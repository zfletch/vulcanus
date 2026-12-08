(() => {
  "use strict";
  const served = location.protocol === "https:" || location.protocol === "http:";
  const current = document.querySelector('meta[name="vulcanus-release"]').content;
  const launchMode = matchMedia("(display-mode: standalone)");
  let installPrompt;
  let installed = false;
  let pendingRelease;
  let checking;
  let navigating = false;

  function dataURL(path) {
    const mutable = path.endsWith("/index") || path.startsWith("models/") || path.startsWith("morpheus/") ||
      (served && navigator.serviceWorker?.controller);
    return "app/data/" + path + ".js" + (served && mutable ? "?v=" + current : "");
  }

  function showControls() {
    const help = document.getElementById("install-help");
    if (!help) return;
    help.hidden = installed || launchMode.matches || navigator.standalone === true;
    document.getElementById("install-button").hidden = !installPrompt;
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    showControls();
  });
  window.addEventListener("appinstalled", () => { installed = true; installPrompt = undefined; showControls(); });
  launchMode.addEventListener?.("change",showControls);
  document.addEventListener("click", async event => {
    if (!event.target.closest("#install-button") || !installPrompt) return;
    const prompt = installPrompt;
    installPrompt = undefined;
    showControls();
    try { await prompt.prompt(); } catch { /* The browser menu also offers installation. */ }
  });

  function openRelease(destination, replace) {
    if (navigating) return true;
    if (!pendingRelease) return false;
    const url = new URL(destination,location.href);
    // A static host may publish the release marker before its new HTML reaches this client.
    if (url.href === location.href && url.searchParams.get("_v") === pendingRelease) return false;
    url.searchParams.set("_v",pendingRelease);
    navigating = true;
    if (replace) location.replace(url.href);
    else location.assign(url.href);
    return true;
  }

  async function checkRelease(resuming) {
    if (document.visibilityState === "hidden") return;
    if (!checking) {
      checking = fetch("app/release.json",{cache:"no-store"})
        .then(response => response.ok ? response.json() : null)
        .then(async data => {
          if (!data || !/^[0-9a-f]{24}$/.test(data.version)) return;
          if (data.version === current) { pendingRelease = undefined; return; }
          if (data.version === pendingRelease) return;
          if (!await VulcanusOffline.prepareUpdate(data.version)) return;
          // Check that the new HTML has reached this host before leaving the working reader.
          const response = await fetch("index.html?_v=" + data.version,{cache:"no-store"});
          if (!response.ok) return;
          const html = new DOMParser().parseFromString(await response.text(),"text/html");
          if (html.querySelector('meta[name="vulcanus-release"]')?.content === data.version) pendingRelease = data.version;
        })
        .catch(() => { /* Check again after reconnecting. */ })
        .finally(() => { checking = undefined; });
    }
    await checking;
    const query = document.getElementById("query");
    const savedQuery = new URL(location.href).searchParams.get("q") || "";
    const draft = query && !query.closest("[hidden]") && query.value.trim() !== savedQuery.trim();
    if (resuming && !draft && document.visibilityState !== "hidden") openRelease(location.href,true);
  }

  if (served) {
    const manifest = document.createElement("link");
    manifest.rel = "manifest";
    manifest.href = "app/manifest.webmanifest";
    document.head.append(manifest);

    const url = new URL(location.href);
    if (url.searchParams.get("_v") === current) {
      url.searchParams.delete("_v");
      history.replaceState(history.state,"",url.href);
    }
    window.addEventListener("pageshow", () => { navigating = false; checkRelease(true); });
    document.addEventListener("visibilitychange", () => checkRelease(true));
    window.addEventListener("online", () => checkRelease(false));
    window.setInterval(() => checkRelease(false),60_000);
  }

  window.VulcanusInstall = {dataURL, showControls,
    checkOnNavigation: () => served && checkRelease(true),
    navigateIfUpdated: url => openRelease(url,false)};
})();
