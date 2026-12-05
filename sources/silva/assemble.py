"""Build the local Silva entries in the order of the published search index."""

import argparse
from collections import Counter
import gzip
from hashlib import sha256
from html import escape, unescape
import json
from pathlib import Path
import re
import sqlite3
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parent
BASE = "https://neolatinlexicon.org"


def index_records():
    source = (ROOT / "silva-search.html").read_text(encoding="utf-8")
    records, _ = json.JSONDecoder().raw_decode(source.partition("var documents=")[2])
    grouped = {}
    for record in records:
        path = record["url"]
        if path.startswith("/latin/"):
            grouped.setdefault(unquote(path), []).append(record["title"])
    return grouped


def raw_html(page):
    """Keep the original ordered senses, examples, bibliography, and theme markup."""
    match = re.search(
        r"<article\b[^>]*>\s*<header\b.*?<h1\b[^>]*>(.*?)</h1>\s*</header>(.*?)"
        r"(?:<br\s*/?>\s*)*<div\s+class=(?:\"[^\"]*\bbg-light\b[^\"]*\"|'[^']*\bbg-light\b[^']*')"
        r"[^>]*>\s*<h2\b[^>]*>About the Neo-Latin Lexicon</h2>",
        page, flags=re.S | re.I)
    if not match:
        raise ValueError("Unrecognized Silva page layout")
    title, body = match.groups()
    return unescape(re.sub(r"<[^>]*>", "", title)), body


def rendered_html(lines):
    """Apply semantic HTML to the publisher's displayed text without editing it."""
    out = []
    opened = []
    def close(until=()):
        while opened and opened[-1] not in until:
            out.append(f"</{opened.pop()}>")
    def begin(tag, attrs=""):
        out.append(f"<{tag}{attrs}>")
        opened.append(tag)
    for line in lines[1:]:
        if not line.strip():
            continue
        number = re.match(r"^\s*(\d+)\.\s?(.*)", line)
        quote = re.match(r"^\s*\*\s*>\s?(.*)", line)
        bullet = re.match(r"^\s*\*\s(.*)", line)
        if number:
            close(("ol",))
            if not opened:
                begin("ol", ' class="silva-senses"')
            begin("li", f' value="{int(number[1])}"')
            sense, marker, _ = number[2].rpartition("Citations")
            has_cites = bool(marker and number[2].endswith(marker))
            text = sense if has_cites else number[2]
            out.append(f'<strong lang="la">{escape(text)}</strong>')
            if has_cites:
                out.append('<span class="silva-citations-label">Citations</span>')
        elif quote:
            if opened and opened[-1] == "cite":
                out.append("</cite></li>")
                del opened[-2:]
            if not opened or opened[-1] != "ul":
                begin("ul", ' class="silva-citations"')
            begin("li")
            begin("cite")
            out.append(escape(quote[1]))
        elif line.startswith("## "):
            close()
            out.append(f"<h4>{escape(line[3:])}</h4>")
        elif bullet:
            if not opened or opened[-1] != "ul":
                begin("ul")
            out.append(f"<li>{escape(bullet[1])}</li>")
        else:
            if opened and opened[-1] == "cite":
                out.append("<br>" + escape(line.strip()))
            else:
                close(("li",))
                out.append(f"<p>{escape(line.strip())}</p>")
    close()
    return "".join(out)


def get_entries():
    entries = {}
    archive = ROOT / "published-entries.jsonl.gz"
    if archive.exists():
        with gzip.open(archive, "rt", encoding="utf-8") as pages:
            for line in pages:
                page = json.loads(line)
                path = unquote(urlsplit(page["url"]).path)
                entries[path] = (page["title"], rendered_html(page["body"]), "displayed")
    if (ROOT / "computer-source.html").is_file():
        title, body = raw_html((ROOT / "computer-source.html").read_text(encoding="utf-8"))
        entries["/latin/computer/"] = title, body, "original"
    if (ROOT / "originals.sqlite3").exists():
        with sqlite3.connect(ROOT / "originals.sqlite3") as db:
            for url, blob in db.execute("SELECT url,gzipped FROM pages"):
                title, body = raw_html(gzip.decompress(blob).decode("utf-8"))
                entries[unquote(urlsplit(url).path)] = title, body, "original"
    return entries


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def build(partial=False):
    grouped = index_records()
    pages = get_entries()
    missing = [path for path in grouped if path not in pages]
    if missing and not partial:
        raise SystemExit(f"{len(missing)} / {len(grouped)} canonical URLs are still missing")
    dest = ROOT / "entries.jsonl"
    tmp = dest.with_suffix(".building")
    kind = Counter()
    total = sum(map(len, grouped.values()))
    with tmp.open("w", encoding="utf-8") as stream:
        for path, titles in grouped.items():
            if path not in pages:
                continue
            title, body, source = pages[path]
            aliases = [n for n in titles if n != title]
            row = {"headword": title, "url": BASE + path, "html": body, "aliases": aliases}
            stream.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
            kind[source] += 1
    tmp.replace(dest)
    write_json(ROOT / "coverage.json", {
        "source_index": BASE + "/search/",
        "index_sha256": sha256((ROOT / "silva-search.html").read_bytes()).hexdigest(),
        "published_latin_index_records": total,
        "distinct_published_entry_urls": len(grouped),
        "included_entry_urls": sum(kind.values()),
        "included_original_html": kind["original"],
        "included_published_displayed_text": kind["displayed"],
        "missing_published_entry_urls": missing,
        "entries_sha256": sha256(dest.read_bytes()).hexdigest(),
    })
    print(f"{sum(kind.values())}/{len(grouped)} articles, {total} published headword labels")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--partial", action="store_true", help="also write an interim build during acquisition")
    build(parser.parse_args().partial)
