"""Build browser-readable indexes and article blocks from the local source editions."""
import argparse
import base64
import hashlib
import html
import json
import os
import re
import csv
import tempfile
import xml.etree.ElementTree as ET
from zipfile import ZipFile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

import cunliffe_data
import french_data
import modern_editions
import tei_editions
import greek_data
from offline_data import MIGRATION_MODELS
import reader_release
import sanskrit
import search_data

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "sources"
DATA = ROOT / "app" / "data"
BLOCK = 192
SILVA_SITE = "https://neolatinlexicon.org/"
MODELS = {"ascii": "latmor", "quantity": "latmor-ascii-macron", **MIGRATION_MODELS}


def dump_asset(name, value):
    path = DATA / (name + ".js")
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as output:
        tmp = Path(output.name)
        try:
            output.write("document.currentScript.lexiconData=")
            json.dump(value, output, ensure_ascii=False, separators=(",", ":"))
            output.write(";\n")
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
    os.replace(tmp, path)


def plain(element):
    return "".join(element.itertext()).strip()


def ls_markup(node):
    tag = node.tag
    children = html.escape(node.text or "") + "".join(
        ls_markup(child) + html.escape(child.tail or "") for child in node)
    if tag == "head":
        return '<strong class="lemma" lang="la">' + html.escape(node.get("orth_orig", plain(node))) + "</strong>"
    if tag == "sense":
        number = node.get("n", "").strip()
        printed = number if number.endswith((".", ")", ":", ",")) else number + "."
        label = '<b class="sense-label">' + html.escape(printed) + '</b> ' if number else ""
        level = node.get("level", "1")
        anchor = node.get("data-sense", "")
        return '<div class="sense level-' + html.escape(level, quote=True) + '" data-sense="' + anchor + '">' + label + children + "</div>"
    if tag in {"i", "sup"}:
        return "<" + tag + ">" + children + "</" + tag + ">"
    if tag in {"quote", "foreign", "orth", "itype"}:
        lang = node.get("lang", "la")
        return '<span class="' + tag + '" lang="' + html.escape(lang, quote=True) + '">' + children + "</span>"
    if tag == "bibl":
        ref = node.get("n", "")
        urn = ' title="' + html.escape(ref, quote=True) + '"' if ref else ""
        return '<cite' + urn + '>' + children + "</cite>"
    if tag in {"etym", "abbr", "pos", "gen"}:
        return '<span class="' + tag + '">' + children + "</span>"
    return children


def embedded_heads(entry):
    result = []
    for i, sense in enumerate(entry.findall("sense")):
        sense.set("data-sense", str(i))
        if len(sense) < 2 or sense[0].tag != "orth" or sense[0].get("lang", "la") != "la":
            continue
        intro = (sense.text or "").strip(" \t\r\n—–-:.,;").casefold()
        if intro not in {"", "hence"} or re.search(r"\w", sense[0].tail or ""):
            continue
        next_tag = sense[1].tag
        if next_tag not in {"itype", "pos", "gen"} and not (
            next_tag == "abbr" and plain(sense[1]) in {"adj.", "adv.", "adj. comp.", "adv. comp.", "adv. temp."}
        ):
            continue
        head = plain(sense[0]).lstrip("†* ")
        if sense[0].get("extent") != "full" or not head or any(c in head for c in "()."):
            continue
        source_sense = ET.tostring(sense).replace(f'data-sense="{i}"'.encode(), b"")
        result.append([i, [head, [], ""], hashlib.sha256(source_sense).hexdigest()[:24]])
    return result


def checked_inputs(directory):
    manifest = json.loads((directory / "upstream.json").read_text())
    for name, record in manifest["files"].items():
        contents = (directory / name).read_bytes()
        digest = hashlib.sha1(f"blob {len(contents)}\0".encode() + contents).hexdigest()
        if record["git_blob_sha1"] != digest:
            raise ValueError(f"Upstream hash mismatch for {name}")
    return manifest


def lewis_short():
    directory = SOURCES / "lewis-short"
    checked_inputs(directory)
    for file in sorted(directory.glob("latindico*.xml")):
        for entry in ET.parse(file).iter("div1"):
            head = entry.find("head")
            label = head.attrib["orth_orig"]
            raw_aliases = [plain(head), re.sub(r"[0-9]+$", "", entry.get("key", "").replace("^", "").replace("_", ""))]
            raw_aliases += [plain(orth) for orth in entry.findall("orth") if orth.get("type") == "alt"
                            and not plain(orth).startswith("-") and not plain(orth).endswith("-")]
            aliases = list(dict.fromkeys(a for a in raw_aliases if a and a != label))
            embedded = embedded_heads(entry)
            yield [label, aliases, entry.get("n", "")], {
                "head": label, "html": ls_markup(entry), "xml": file.name, "originalId": entry.get("orig_id", "")
            }, embedded


def riddle_arnold():
    directory = SOURCES / "riddle-arnold"
    checked_inputs(directory)
    for file, division in [("riddle-arnold.tsv", "Main dictionary"), ("riddle-arnold-proper-names.tsv", "Proper names")]:
        for line in (directory / file).read_text(encoding="utf-8").splitlines():
            head, definition = line.split("\t")
            yield [head], {"head": head, "text": definition, "division": division}


class LexicalHTML(HTMLParser):
    """Retain the lexical markup and text; do not import publisher interface scripts."""
    tags = {"ol","ul","li","div","span","blockquote","cite","strong","i","b","em","p","a","br",
            "small","sub","sup","h2","h3","h4","h5","footer","abbr","q","u","dl","dt","dd"}
    def __init__(self, base):
        super().__init__(convert_charrefs=False)
        self.base = base
        self.out = []
        self.stack = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"style","script"} or self.skip:
            self.skip += 1
            return
        a = dict(attrs)
        output_tag = tag
        if a.get("data-toggle") == "collapse":
            output_tag = "span"
            a = {"class":"silva-citations-label"}
        rendered = {}
        for key in ("class","lang","value","start","title"):
            if key in a and a[key] is not None:
                rendered[key] = a[key]
        if output_tag == "a":
            url = urljoin(self.base, a.get("href") or "")
            if urlsplit(url).scheme in ("https","http"):
                rendered["href"] = url
        if tag in self.tags:
            attr_text = "".join(' ' + k + '="' + html.escape(v,quote=True) + '"' for k,v in rendered.items())
            self.out.append("<" + output_tag + attr_text + ">")
        if tag not in {"br","hr","img","input","meta","link","wbr"}:
            self.stack.append((tag,output_tag))

    def handle_endtag(self, tag):
        if self.skip:
            self.skip -= 1
        elif self.stack and self.stack[-1][0] == tag:
            original, target = self.stack.pop()
            if original in self.tags:
                self.out.append("</" + target + ">")

    def handle_data(self, value):
        if not self.skip:
            self.out.append(html.escape(value, quote=False))

    def handle_entityref(self, name):
        if not self.skip:
            self.out.append("&" + name + ";")

    def handle_charref(self, name):
        if not self.skip:
            self.out.append("&#" + name + ";")


def silva():
    directory = SOURCES / "silva"
    source_index = (directory / "silva-search.html").read_text().split("var documents=",1)[1]
    all_titles = json.JSONDecoder().raw_decode(source_index)[0]
    urls = {}
    for row in all_titles:
        if row["url"].startswith("/latin/"):
            urls.setdefault(unquote(urljoin(SILVA_SITE,row["url"])), []).append(row)
    records = {}
    for line in (directory / "entries.jsonl").read_text().splitlines():
        row = json.loads(line)
        url = unquote(row["url"])
        if url in records or url not in urls:
            raise ValueError("Unexpected or duplicate Silva article: " + row["url"])
        records[url] = row
    if set(records) != set(urls):
        raise ValueError(f"Missing {len(set(urls)-set(records))} Silva articles")
    for url, indexed in urls.items():
        row = records.get(url)
        if row is None:
            continue
        titles = [item["title"] for item in indexed]
        if len(indexed) > 1 and row["headword"] not in titles:
            raise ValueError("Cannot identify the published article for " + url)
        cleaner = LexicalHTML(url)
        cleaner.feed(row["html"])
        cleaner.close()
        aliases = [t for t in titles if t != row["headword"]] if len(titles) == 1 else []
        yield [row["headword"], aliases], {
            "head":row["headword"], "html":"".join(cleaner.out), "url":row["url"]
        }
        # The publisher has sixteen pairs with distinct wording at a shared URL.
        # Only one article exists at each URL; the other text survives in their search index.
        for item in indexed:
            if len(indexed) > 1 and item["title"] != row["headword"]:
                yield [item["title"], []], {
                    "head": item["title"], "html": "<p>" + html.escape(item["text"]) + "</p>",
                    "url": urljoin(SILVA_SITE, "search/"), "sharedHead": row["headword"], "sharedUrl": row["url"]
                }


def smith_hall():
    package = SOURCES / "smith-hall/vulcanus-staging.zip"
    expected = "958bf9480fb5c13ed77fb8c547e48d276b5fbeb89d0b997551913c087ab43075"
    if hashlib.sha256(package.read_bytes()).hexdigest() != expected:
        raise ValueError("Smith & Hall reader package checksum mismatch")
    with ZipFile(package) as archive:
        def asset(name):
            script = archive.read(f"app/data/sh/{name}.js").decode("utf-8")
            return json.loads(script.removeprefix("document.currentScript.lexiconData=")[:-2])

        index = asset("index")
        ordinal = 0
        for block in index["blocks"]:
            for article in asset(block):
                row = index["rows"][ordinal]
                if row[0] != article["head"]:
                    raise ValueError(f"Smith & Hall headword mismatch at {ordinal}")
                ordinal += 1
                yield row, article
        if ordinal != len(index["rows"]):
            raise ValueError("Incomplete Smith & Hall reader package")


def build(source, rows):
    index, articles, blocks, embedded = [], [], [], []
    proper_start = None
    subkeys = []

    def flush():
        encoded = json.dumps(articles, ensure_ascii=False, separators=(",", ":")).encode()
        name = hashlib.sha256(encoded).hexdigest()[:20]
        dump_asset(f"{source}/{name}", articles)
        blocks.append(name)
        articles.clear()

    for row in rows:
        meta, article = row[:2]
        if proper_start is None and article.get("division") == "Proper names":
            proper_start = len(index)
        if len(row) == 3:
            for sense, child, key in row[2]:
                embedded.append([len(index), sense, child])
                subkeys.append(key)
        index.append(meta)
        articles.append(article)
        if len(articles) == BLOCK:
            flush()
    if articles:
        flush()
    catalog = {"size":BLOCK,"blocks":blocks,"rows":index,"subentries":embedded}
    if proper_start is not None:
        catalog["properStart"] = proper_start
    search_data.augment(source, DATA / source, catalog)
    if embedded:
        catalog["subrefs"] = [catalog["refs"][parent]+":s-"+key for (parent,_,_),key in zip(embedded,subkeys)]
    dump_asset(source + "/index", catalog)
    print(f"{source}: {len(index):,} articles, {len(embedded):,} embedded headwords", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", nargs="*", choices=None)
    args = parser.parse_args()
    greek_editions = {"lsj": ("lsj", greek_data.lsj), "aut": ("autenrieth", greek_data.autenrieth),
                      "wood": ("woodhouse", greek_data.woodhouse)}
    editions = {"elem": ("lewis-elementary", lambda d: tei_editions.school_dictionary(d, False)),
               "middle": ("middle-liddell", lambda d: tei_editions.school_dictionary(d, True)),
               "cun": ("cunliffe", cunliffe_data.cunliffe), "ubs": ("ubs", modern_editions.ubs),
               "wiki": ("wikimedia-greek", modern_editions.wikimedia),
               "gaff": ("gaffiot", french_data.gaffiot), "bailly": ("bailly", french_data.bailly)}
    pins = json.loads((SOURCES / "dictionary-inputs.json").read_text())
    def verify(dirname, filename):
        path = SOURCES / dirname / filename
        if hashlib.sha256(path.read_bytes()).hexdigest() != pins[dirname][filename]["sha256"]:
            raise ValueError(f"Source checksum mismatch for {dirname}/{filename}")

    for source in args.sources or ["ls", "ra", "sh", "si", "models", *greek_editions, "morpheus", *editions,
                                   *sanskrit.DICTIONARIES, "heritage"]:
        if source == "ls": build(source, lewis_short())
        elif source == "ra": build(source, riddle_arnold())
        elif source == "sh": build(source, smith_hall())
        elif source == "si": build(source, silva())
        elif source == "models":
            for key, file in MODELS.items():
                dump_asset("models/" + key, base64.b64encode((SOURCES / "latmor" / (file + ".a")).read_bytes()).decode("ascii"))
            with (SOURCES / "latmor/citations.tsv").open(encoding="utf-8") as table:
                rows = list(csv.DictReader(table, delimiter="\t"))
            if len(rows) != 8944 or len({r["lemma"] for r in rows}) != len(rows):
                raise ValueError("Incomplete or duplicate LatMor citation inventory")
            dump_asset("models/citations", {r["lemma"]:r["citation"] for r in rows if r["citation"]})
        elif source in greek_editions:
            dirname, records = greek_editions[source]
            directory = SOURCES / dirname
            checked_inputs(directory)
            build(source, records(directory))
        elif source in editions:
            dirname, records = editions[source]
            directory = SOURCES / dirname
            for name in pins[dirname]:
                verify(dirname, name)
            build(source, records(directory))
        elif source in sanskrit.DICTIONARIES:
            verify("cologne", source + "xml.zip")
            build(source, sanskrit.dictionary(SOURCES / "cologne", source))
        elif source == "heritage":
            for name in pins["heritage"]:
                verify("heritage", name)
            sanskrit.heritage(SOURCES / "heritage", dump_asset)
        elif source == "morpheus":
            for name, value in greek_data.morpheus_assets(SOURCES / "morpheus"):
                dump_asset("morpheus/" + name, value)
        elif source != "reader": parser.error(f"Unknown source {source}")
    print("Reader release", reader_release.stamp(ROOT), flush=True)


if __name__ == "__main__":
    main()
