"""Refresh the two companion Wiktionary extracts in a new scratch directory.

Only this refresh runs Lua. See sources/wiktionary/NOTICE.md for inputs.
"""

import argparse
import collections
import csv
import gzip
import hashlib
import json
import multiprocessing
from pathlib import Path
import re

import wiktionary
import wiktionary_import as w
import wiktionary_tables as tables

INPUTS = {
    "Sanskrit.jsonl.gz": "4b3c033ca581e199c47018d0db9e1c4490a368e2763ded22065c25d0879bdd86",
    "AncientGreek.jsonl.gz": "7d721a3b2fc83a15849746874bcbbd7e6bb8d09ffd46b87a2397799c6f6d2c98",
}
FILES = {"sa": "Sanskrit.jsonl.gz", "grc": "AncientGreek.jsonl.gz"}
# These calls wrap other calls or generate individual article cells.
# The extract records their leaf tables already.
WRAPPERS = {
    "grc-conj-έω",
    "grc-conj-όω",
    "grc-conj-ίζω",
    "grc-conj-άζω",
    "sa-conj-reg",
    "sa-decl-adj",
    "sa-decl-adj-mfn",
    "grc-decl-art",
}


def calls(d):
    return list(
        dict.fromkeys(
            w.invocation(d, t) for t in d.get("inflection_templates", []) if t["name"] not in WRAPPERS
        )
    )


def start(db):
    # Lua's byte-based %s class must not treat a UTF-8 continuation byte
    # (notably the last byte of ठ or à) as trailing whitespace on macOS.
    import locale

    locale.setlocale(locale.LC_CTYPE, "C")
    w.start(db)


def expand(item):
    title, data = item
    t = json.loads(data)
    # The pinned Template:grc-decl redirects to Template:grc-ndecl.
    name = "grc-ndecl" if t["name"] == "grc-decl" else t["name"]
    text = "{{" + name + "".join("|" + k + "=" + v for k, v in t["args"].items()) + "}}"
    w.processor.start_page(title)
    markup = w.processor.expand(text)
    return title, data, markup, str(w.processor.errors)[:400] if w.processor.errors else ""


def generate(workers):
    with multiprocessing.Pool(workers, start, (Path("pages.db"),)) as pool:
        for code, filename in FILES.items():
            tasks = {}
            for d in map(json.loads, gzip.open(filename)):
                leaf_calls = calls(d)
                if d.get("inflection_templates") and not leaf_calls:
                    raise ValueError(d["word"])
                tasks.update(dict.fromkeys(leaf_calls))
            print(code, len(tasks), flush=True)
            fails = collections.Counter()
            with gzip.open(code + "-expanded.gz", "wt", compresslevel=2) as f:
                for i, row in enumerate(pool.imap(expand, tasks, chunksize=25), 1):
                    if row[-1] or "{|" not in row[2] or 'class="error"' in row[2]:
                        fails[json.loads(row[1])["name"]] += 1
                    print(json.dumps(row, ensure_ascii=False), file=f)
                    if i % 2000 == 0:
                        print(code, i, fails, flush=True)
            print(code, "complete", i, fails, flush=True)


FORM_HEADS = {"nounf", "verbf", "adjf", "pronf", "propnf", "advf", "partf", "infin", "gerund", "suffix forms"}
GRAMMAR = (
    w.CASES
    | w.PERSONS
    | {
        "instrumental",
        "singular",
        "dual",
        "plural",
        "infinitive",
        "participle",
        "comparative",
        "superlative",
        "gerund",
        "absolutive",
        "aorist",
        "perfect",
        "pluperfect",
        "imperfect",
        "imperative",
        "future",
        "past",
        "conditional",
    }
)


def form_heading(d):
    types = w.head_types(d)
    types.update(t["args"].get("1", "") for t in d.get("head_templates", []) if t["name"] == "sa-head")
    return any(h in FORM_HEADS or (h.endswith(" form") and h != "combining form") for h in types)


def lexical(d, s):
    if form_heading(d):
        return False
    tags = set(s.get("tags", ()))
    return not (w.form(s) and tags & GRAMMAR)


def rendered(title, data, markup, errors):
    if errors or 'class="error"' in markup:
        raise ValueError((title, data, errors))
    text = tables.render(markup)
    # The blank hand-filled template on ῥήν has an unset notes slot.
    if title == "ῥήν" and json.loads(data)["name"] == "grc-decl-blank-full":
        text = text.replace('<p class="table-notes">{{{notes}}}</p>', "")
    if any(token in text for token in ("[[", "{{", "Category:", "Module:", "Template:")):
        raise ValueError((title, data, "Unexpanded markup"))
    return text


def decisions():
    with open(w.SOURCE / "greek-sanskrit-decisions.tsv", encoding="utf-8") as f:
        return {row["sense_id"]: row["action"] == "keep" for row in csv.DictReader(f, delimiter="\t")}


def prepare_entry(item, code):
    # A wrapper and its explicit blank grid occur together on five pages.
    # Compare the full rendered markup, including all captions and notes.
    item["tables"] = list(dict.fromkeys(item["tables"]))
    if code == "sa" and item["heading"]:
        # The head template itself marks the two readings, including when
        # there are several alternatives or a suffix. Never split free prose.
        first, sep, rest = item["heading"][0].partition(" • (")
        roman, end, _ = rest.partition(")")
        if sep and end and re.search(r"[\u0900-\u097f]", first) and roman:
            item["paired"] = True
            if roman in item.get("alternatives", []):
                item["alternatives"].remove(roman)
    # Only the documented broken markup in this exact source snapshot.
    for key, glosses in zip(item["ids"], item["glosses"]):
        if key == "en-πρόειμι-grc-verb-dSpfD4k3":
            glosses[0] = glosses[0].replace("[[forward],; togo on", "forward; to go on")
        if key == "en-ἐπίγνωσις-grc-noun-O5L4ICx7":
            glosses[1] = glosses[1].replace("[[full]", "full")
        if key == "en-τε-grc-particle-g7FC1vuV":
            glosses[0] = glosses[0].replace(" :Template:a discourse", " — a discourse")
        if key == "en-युष्म-sa-pron-RYLV8B5g":
            terms = item["relations"]["Coordinate terms"][0][1]
            if terms == ["अ॒स्म[we]] all>"]:
                terms[0] = "अ॒स्म (asmá, “we all”)"


def entries(code, expanded, stats, reviewed):
    seen = set()
    with gzip.open(FILES[code]) as stream:
        for d in map(json.loads, stream):
            if d["lang_code"] != code:
                raise ValueError("Unexpected language")
            senses = []
            for s in d["senses"]:
                if s["id"] in reviewed:
                    seen.add(s["id"])
                if (s.get("glosses") or s.get("raw_glosses")) and reviewed.get(s["id"], lexical(d, s)):
                    senses.append(s)
            if not senses:
                continue
            item = w.project(d, senses, expanded, stats, calls(d))
            if not all(item["tables"]):
                raise ValueError(("Empty table", item["title"]))
            w.separate_tree(d, item)
            prepare_entry(item, code)
            stats["records"] += 1
            stats["senses"] += len(senses)
            stats["tables"] += sum(grid.count("<table>") for grid in item["tables"])
            stats["tree"] += bool(item.get("tree"))
            stats[item.get("table_section", "No tables")] += 1
            yield item
    missing = {s for s in reviewed if "-" + code + "-" in s} - seen
    if missing:
        raise ValueError(("Missing reviewed senses", missing))


def freeze(code):
    stats = collections.Counter()
    with gzip.open(code + "-expanded.gz") as results:
        expanded = {
            (title, data): rendered(title, data, markup, errors)
            for title, data, markup, errors in map(json.loads, results)
        }
    stats["distinct_calls"] = len(expanded)
    records = sorted(entries(code, expanded, stats, decisions()), key=lambda item: item["title"].lower())
    dest = Path(wiktionary.EDITIONS["wikt" + code][2])
    with (
        dest.open("wb") as out,
        gzip.GzipFile(filename="", mode="wb", fileobj=out, mtime=0, compresslevel=6) as f,
    ):
        for item in records:
            f.write(json.dumps(item, ensure_ascii=False, separators=(",", ":")).encode() + b"\n")
    print(code, stats, hashlib.sha256(dest.read_bytes()).hexdigest(), flush=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--workers", type=int, default=4)
    args = cli.parse_args()
    for name in (*INPUTS, "modules.tar.gz", "templates.tar.gz"):
        if hashlib.sha256(Path(name).read_bytes()).hexdigest() != INPUTS.get(name, w.INPUTS.get(name)):
            raise ValueError("Source mismatch: " + name)
    db = Path("pages.db")
    if db.exists():
        raise FileExistsError("Use a new scratch folder")
    w.prepare(db)
    generate(args.workers)
    for code in FILES:
        freeze(code)
