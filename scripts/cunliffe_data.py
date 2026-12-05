"""Import the scan-checked Open Greek edition of Cunliffe's 1924 lexicon."""
from collections import defaultdict
import html
import json
from urllib.parse import urlencode
from zipfile import ZipFile


def entry_markup(record, targets):
    text = record["text"]
    starts, ends, breaks = defaultdict(list), defaultdict(list), set()
    def mark(span, priority, opening, closing):
        a, b = span
        if not 0 <= a <= b <= len(text):
            raise ValueError(f"Invalid span in {record['id']}")
        if a < b:
            tag = (priority, a, -b, opening, closing)
            starts[a].append(tag)
            ends[b].append(tag)

    for m in record["marks"]:
        if m["type"] == "headword":
            mark(m["span"], 1, "<strong>", "</strong>")
        elif m["type"] in ("italic", "gloss"):
            mark(m["span"], 4, "<i>", "</i>")
    for s in record["senses"]:
        a = s["span"][0]
        breaks.add(a)
        label = "(" + s["label"] + ")"
        if text.startswith(label, a):
            mark((a, a + len(label)), 1, '<b class="sense-label">', "</b>")
    for x in record["xrefs"]:
        target = targets.get(x["target"])
        if target:
            word, ordinal = target
            query = urlencode({"lang": "grc", "q": word, "entry": f"cun-{ordinal}"})
            mark(x["span"], 2, '<a data-local href="?' + html.escape(query) + '">', "</a>")
    for c in record["citations"]:
        reference = c.get("encoded") or c.get("address") or c["printed"]
        mark(c["span"], 3, '<cite title="' + html.escape(reference, quote=True) + '">', "</cite>")

    # Source spans can overlap. Close and reopen a style at the boundaries so
    # the emitted HTML preserves both the text and the original span offsets.
    positions = sorted({0, len(text), *starts, *ends, *breaks})
    previous, active, output = [], set(), []
    for i, a in enumerate(positions):
        active.difference_update(ends.get(a, ()))
        active.update(starts.get(a, ()))
        current = sorted(active)
        common = 0
        while common < len(previous) and common < len(current) and previous[common] == current[common]:
            common += 1
        output.extend(t[4] for t in reversed(previous[common:]))
        if a in breaks and a:
            output.append("<br>")
        output.extend(t[3] for t in current[common:])
        if i + 1 < len(positions):
            output.append(html.escape(text[a:positions[i + 1]]))
        previous = current
    return "".join(output)


def cunliffe(directory):
    with ZipFile(directory / "open-greek.zip") as archive:
        records = [json.loads(line) for path in sorted(archive.namelist()) if path.startswith("entries/")
                   for line in archive.read(path).splitlines()]
        keys = defaultdict(list)
        for key, ids in json.loads(archive.read("keys.json")).items():
            for article_id in ids:
                keys[article_id].append(key)
        pages = {p["page"]: p["viewer_url"] for p in json.loads(archive.read("pages.json"))}
        corrections = {c["id"]: c["summary"] for c in json.loads(archive.read("corrections.json"))["corrections"]}
    targets = {r["id"]: (r["key"], i) for i, r in enumerate(records)}
    for i, r in enumerate(records):
        if r["seq"] != i + 1:
            raise ValueError("Unexpected order in Cunliffe")
        head = r["headword"]
        aliases = list(dict.fromkeys(k for k in [r["key"], *r["alt_keys"], *keys[r["id"]]] if k and k != head))
        page = r["loc"]["page"]
        markup = '<div class="cunliffe-text">' + entry_markup(r, targets) + '</div>'
        if r.get("corrections"):
            notes = "".join("<li>" + html.escape(corrections[c]) + "</li>" for c in r["corrections"])
            markup += "<details><summary>Edition notes</summary><ul>" + notes + "</ul></details>"
        yield [head, aliases, str(r["homograph"] or "")], {
            "head": head, "html": markup, "page": page, "url": pages[page], "originalId": r["id"]
        }
