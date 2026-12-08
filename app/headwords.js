(() => {
  "use strict";
  const lookup = typeof module === "object" && module.exports ? require("./lookup") : globalThis.LexiconLookup;
  const greek = typeof module === "object" && module.exports ? require("./greek") : globalThis.VulcanusGreek;

  function alphabet(catalogs, lang) {
    const locale = lang === "grc" ? "el" : lang === "la" ? "la" : "en";
    const compare = new Intl.Collator(locale,{sensitivity:"base"}).compare;
    const spelling = new Intl.Collator(locale,{sensitivity:"variant"}).compare;
    const rows = [];
    for (const catalog of catalogs) {
      // byId includes separately indexed senses that share a printed article.
      for (const entry of catalog.byId.values()) {
        rows.push({key:catalog.keyOf(entry.head), entry, catalog});
      }
    }
    rows.sort((a,b) => compare(a.key,b.key) || spelling(a.entry.head,b.entry.head));
    return {rows, compare, catalogs, lang};
  }

  function anchor(index, term, requestedId) {
    const {rows, compare, catalogs, lang} = index;
    if (!rows.length) return -1;
    const matches = catalogs.flatMap(c => lookup.exact(c,term));
    const literal = (lang === "grc" ? greek.unicode(term) : term).normalize("NFC").toLowerCase();
    const selected = matches.find(e => e.id === requestedId) ||
      catalogs.map(c => c.byId.get(requestedId)).find(Boolean) ||
      matches.find(e => e.head.normalize("NFC").toLowerCase() === literal) || matches[0];
    const key = catalogs[0].keyOf(selected ? selected.head : term);
    let lo = 0, hi = rows.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (compare(rows[mid].key,key) < 0) lo = mid + 1;
      else hi = mid;
    }
    if (selected) {
      for (let i = lo; i < rows.length && compare(rows[i].key,key) === 0; i++)
        if (rows[i].entry === selected) return i;
    }
    return Math.min(lo,rows.length - 1);
  }

  // Keep one keyboard stop and a small moving window of real entry links.
  // Padding lets the first and last words sit at the center too.
  function mount(panel, index, start, describe) {
    const {rows} = index;
    const viewport = document.createElement("div");
    viewport.className = "browse-viewport";
    viewport.tabIndex = 0;
    viewport.setAttribute("role","listbox");
    viewport.setAttribute("aria-label","Dictionary headwords");
    const space = document.createElement("div");
    space.className = "browse-space";
    space.setAttribute("role","presentation");
    const windowEl = document.createElement("div");
    windowEl.className = "browse-window";
    windowEl.setAttribute("role","presentation");
    space.append(windowEl);
    viewport.append(space);
    panel.replaceChildren(viewport);
    let active = start, step, padding, first = -1, last = -1, pending = 0;
    const clamp = i => Math.max(0,Math.min(rows.length-1,i));

    function paint(force = false) {
      const from = clamp(Math.floor((viewport.scrollTop-padding)/step)-4);
      const to = Math.min(rows.length,Math.ceil((viewport.scrollTop-padding+viewport.clientHeight)/step)+5);
      if (!force && from === first && to === last) return;
      first = from; last = to;
      const fragment = document.createDocumentFragment();
      for (let i = from; i < to; i++) {
        const {entry,catalog} = rows[i];
        const item = describe(entry,catalog);
        const link = document.createElement("a");
        link.href = item.href;
        link.dataset.local = "";
        link.tabIndex = -1;
        link.id = "browse-" + i;
        link.setAttribute("role","option");
        link.setAttribute("aria-posinset",String(i+1));
        link.setAttribute("aria-setsize",String(rows.length));
        link.setAttribute("aria-selected",String(i === active));
        link.setAttribute("aria-label",item.label + ", " + item.source);
        link.title = item.label + " · " + item.source;
        const head = document.createElement("span");
        head.lang = index.lang.startsWith("en") ? "en" : index.lang;
        head.textContent = item.label;
        const source = document.createElement("small");
        source.textContent = item.code;
        link.append(head,source);
        fragment.append(link);
      }
      windowEl.style.transform = "translateY(" + (padding+from*step) + "px)";
      windowEl.replaceChildren(fragment);
      if (active >= from && active < to) viewport.setAttribute("aria-activedescendant","browse-" + active);
      else viewport.removeAttribute("aria-activedescendant");
    }

    function resize() {
      if (!viewport.clientHeight) return;
      const middle = step ? clamp(Math.round(viewport.scrollTop/step)) : active;
      step = parseFloat(getComputedStyle(viewport).lineHeight);
      padding = Math.max(0,(viewport.clientHeight-step)/2);
      space.style.height = (rows.length*step+2*padding) + "px";
      viewport.scrollTop = middle*step;
      paint(true);
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(viewport);
    viewport.addEventListener("scroll",() => {
      if (!pending) pending = requestAnimationFrame(() => { pending = 0; paint(); });
    },{passive:true});
    viewport.addEventListener("keydown",event => {
      const page = Math.max(1,Math.floor(viewport.clientHeight/step)-1);
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (active < first || active >= last) active = clamp(Math.round(viewport.scrollTop/step));
        paint(true);
        document.getElementById("browse-" + active)?.click();
        return;
      }
      const delta = {ArrowUp:-1,ArrowDown:1,PageUp:-page,PageDown:page};
      if (!Object.hasOwn(delta,event.key) && !["Home","End"].includes(event.key)) return;
      event.preventDefault();
      if (active < first || active >= last) active = clamp(Math.round(viewport.scrollTop/step));
      active = event.key === "Home" ? 0 : event.key === "End" ? rows.length-1 : clamp(active + delta[event.key]);
      viewport.scrollTop = active*step;
      paint(true);
    });
    return () => { observer.disconnect(); cancelAnimationFrame(pending); };
  }

  const api = {alphabet, anchor, mount};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.VulcanusHeadwords = api;
})();
