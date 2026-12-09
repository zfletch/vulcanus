(() => {
  "use strict";
  const lookup = typeof module === "object" && module.exports ? require("./lookup") : globalThis.LexiconLookup;
  const greek = typeof module === "object" && module.exports ? require("./greek") : globalThis.VulcanusGreek;
  const ortho = typeof module === "object" && module.exports ? require("./orthography") : globalThis.VulcanusOrthography;
  const lengths = word => (word.normalize("NFD").match(/[\u0304\u0306]/gu) || []).length;
  const identity = (lang,word) => lang === "grc" ? greek.unicode(word).normalize("NFC") : ortho.key(lang,word);
  const entries = (catalogs,lang,word) => lookup.selection(catalogs,lang,word).entries;

  function alphabet(catalogs, lang) {
    const locale = lang === "grc" ? "el" : lang === "la" ? "la" : "en";
    const base = new Intl.Collator(locale,{sensitivity:"base"}).compare;
    const variant = new Intl.Collator(locale,{sensitivity:"variant"}).compare;
    const compare = (a,b) => base(a.key,b.key) || variant(a.word,b.word) ||
      (a.word < b.word ? -1 : a.word > b.word ? 1 : 0);
    const words = new Map();
    for (const catalog of catalogs) {
      for (const entry of catalog.byId.values()) {
        for (const spelling of lookup.namesFor(catalog,entry)) {
          const label = lookup.suggestionLabel(spelling === entry.head ? entry : {...entry,head:spelling});
          const head = (lang === "la" ? ortho.latinDisplay(label) : label).normalize("NFC");
          const word = identity(lang,head);
          const row = words.get(word);
          if (!row) words.set(word,{word,head,key:catalog.keyOf(head)});
          else if (lang === "la" && (lengths(head) > lengths(row.head) || (lengths(head) === lengths(row.head) && head < row.head))) row.head = head;
        }
      }
    }
    const rows = [...words.values()].sort(compare);
    return {rows,compare,catalogs,lang};
  }

  function anchor(index, term, requestedId) {
    const {rows,compare,catalogs,lang} = index;
    if (!rows.length) return -1;
    const selected = requestedId && catalogs.map(c=>c.byId.get(requestedId)).find(Boolean);
    const head = selected ? lookup.suggestionLabel(selected) : lookup.queryWord(lang,term);
    const target = {key:lookup.lookupKey(lang,head),word:identity(lang,head)};
    let lo = 0, hi = rows.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (compare(rows[mid],target) < 0) lo = mid + 1;
      else hi = mid;
    }
    if (lo && rows[lo]?.key !== target.key && rows[lo-1].key === target.key) return lo-1;
    return Math.min(lo,rows.length-1);
  }

  function mount(viewport, panel, index, start, linkTo) {
    const {rows,lang} = index;
    viewport.setAttribute("role","listbox");
    viewport.setAttribute("aria-label","Dictionary headwords");
    const space = document.createElement("div");
    space.className = "browse-space";
    space.setAttribute("role","presentation");
    const windowEl = document.createElement("div");
    windowEl.className = "browse-window";
    windowEl.setAttribute("role","presentation");
    space.append(windowEl);
    panel.replaceChildren(space);
    let active = start, step = 0, first = -1, last = -1, pending = 0, height = 0;
    const clamp = i => Math.max(0,Math.min(rows.length-1,i));
    const middle = () => clamp(Math.round((viewport.scrollTop + height/2)/step - .5));
    const center = i => { viewport.scrollTop = (i + .5)*step - height/2; };

    function paint(force = false) {
      if (!viewport.clientHeight) return;
      const from = clamp(Math.floor(viewport.scrollTop/step)-4);
      const to = Math.min(rows.length,Math.ceil((viewport.scrollTop+height)/step)+5);
      if (!force && from === first && to === last) return;
      first = from; last = to;
      const fragment = document.createDocumentFragment();
      for (let i = from; i < to; i++) {
        const link = document.createElement("a");
        link.href = linkTo(rows[i].head);
        link.dataset.local = "";
        link.tabIndex = -1;
        link.id = "browse-" + i;
        link.setAttribute("role","option");
        link.setAttribute("aria-posinset",String(i+1));
        link.setAttribute("aria-setsize",String(rows.length));
        link.setAttribute("aria-selected",String(i === active));
        const label = document.createElement("span");
        label.lang = lang.startsWith("en") ? "en" : lang;
        label.textContent = rows[i].head;
        link.append(label);
        fragment.append(link);
      }
      windowEl.style.transform = "translateY(" + from*step + "px)";
      windowEl.replaceChildren(fragment);
      if (active >= from && active < to) viewport.setAttribute("aria-activedescendant","browse-" + active);
      else viewport.removeAttribute("aria-activedescendant");
    }

    function resize() {
      const newHeight = viewport.clientHeight;
      const newStep = parseFloat(getComputedStyle(space).lineHeight);
      if (!newHeight) { height = 0; return; }
      if (newHeight === height && newStep === step) return;
      const position = !step || (active >= first && active < last) ? active : middle();
      height = newHeight;
      step = newStep;
      space.style.height = rows.length*step + "px";
      center(position);
      paint(true);
    }
    function onScroll() {
      if (!pending) pending = requestAnimationFrame(() => { pending = 0; paint(); });
    }
    function onKey(event) {
      const page = Math.max(1,Math.floor(height/step)-1);
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (active < first || active >= last) active = middle();
        paint(true);
        document.getElementById("browse-" + active)?.click();
        return;
      }
      const delta = {ArrowUp:-1,ArrowDown:1,PageUp:-page,PageDown:page};
      if (!Object.hasOwn(delta,event.key) && !["Home","End"].includes(event.key)) return;
      event.preventDefault();
      if (active < first || active >= last) active = middle();
      active = event.key === "Home" ? 0 : event.key === "End" ? rows.length-1 : clamp(active + delta[event.key]);
      center(active);
      paint(true);
    }
    space.style.height = rows.length*parseFloat(getComputedStyle(space).lineHeight) + "px";
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(viewport);
    viewport.addEventListener("scroll",onScroll,{passive:true});
    viewport.addEventListener("keydown",onKey);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(pending);
      viewport.removeEventListener("scroll",onScroll);
      viewport.removeEventListener("keydown",onKey);
      viewport.removeAttribute("aria-activedescendant");
      viewport.removeAttribute("aria-label");
      viewport.removeAttribute("role");
    };
  }

  const api = {alphabet,anchor,entries,mount};
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.VulcanusHeadwords = api;
})();
