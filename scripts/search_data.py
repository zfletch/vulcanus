"""Project the visible, published article body for the substring search index."""
import base64
from collections import Counter
import gzip
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET

import wiktionary

ROOT = Path(__file__).resolve().parents[1]
BLOCKS = set("address article aside blockquote br dd details div dl dt h1 h2 h3 h4 h5 h6 hr li ol p section summary table td th tr ul".split())
VOID = set("area base br col embed hr img input link meta param source track wbr".split())
WITH_HEADING = {"ra","si","ubs","wiki","wood"}


class VisibleText(HTMLParser):
    def __init__(self, *, omit_details=False):
        super().__init__(convert_charrefs=True)
        self.omit_details = omit_details
        self.parts = []
        self.stack = [("", True, False)]

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        _, shown, closed = self.stack[-1]
        hidden = ((self.omit_details and tag == "details") or tag in {"script", "style", "template", "head", "noscript"} or "hidden" in attrs
                  or attrs.get("aria-hidden") == "true" or "sr-only" in (attrs.get("class") or "").split()
                  or re.search(r"(?:display:\s*none|visibility:\s*hidden)", attrs.get("style") or "", re.I))
        shown = shown and not hidden and (not closed or tag == "summary")
        if shown and tag in BLOCKS:
            self.parts.append(" ")
        if tag not in VOID:
            self.stack.append((tag, shown, tag == "details" and "open" not in attrs))

    def handle_endtag(self, tag):
        for i in range(len(self.stack)-1, 0, -1):
            if self.stack[i][0] == tag:
                if self.stack[i][1] and tag in BLOCKS:
                    self.parts.append(" ")
                del self.stack[i:]
                break

    def handle_data(self, text):
        _, shown, closed = self.stack[-1]
        if shown and not closed:
            self.parts.append(text)


def visible(source, article):
    if source == "ra":
        return article["head"] + " " + article["text"].replace("||"," ||")
    # Wiktionary section labels are controls, not definition text.
    parser = VisibleText(omit_details=source in wiktionary.EDITIONS)
    if source in WITH_HEADING:
        parser.parts.extend((article["head"], " "))
    parser.feed(article["html"])
    parser.close()
    return "".join(parser.parts)


def asset(path):
    payload = json.loads(path.read_text().removeprefix("document.currentScript.lexiconData=").removesuffix(";\n"))
    return json.loads(gzip.decompress(base64.b64decode(payload))) if isinstance(payload, str) else payload


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",",":")).encode()).hexdigest()[:24]


def augment(source, directory, catalog):
    # Legacy ordinals are accepted only for the published order, including the original article bytes.
    order = hashlib.sha256("\n".join(catalog["blocks"]).encode()).hexdigest()
    catalog["legacy"] = order in json.loads((ROOT / "scripts/legacy-article-orders.json").read_text()).get(source, [])
    version = hashlib.sha256(order.encode())
    version.update(json.dumps(catalog["subentries"], ensure_ascii=False).encode())
    for name in ("scripts/search_data.py","scripts/build-text.cjs","app/text-search.js","app/orthography.js","app/sanskrit.js","app/lookup.js"):
        version.update((ROOT / name).read_bytes())
    cache = directory / "build-search.json"
    if cache.exists():
        old = json.loads(cache.read_text())
        if old["version"] == version.hexdigest() and all((directory / (n+".js")).is_file() for n in old["search"]["files"]):
            catalog.update({key:old[key] for key in ("refs","search")})
            return
    refs, digests = [], []
    subentries = {}
    for parent, sense, _ in catalog["subentries"]:
        subentries.setdefault(parent, []).append(sense)
    subtexts = []
    with tempfile.TemporaryFile(mode="w+", encoding="utf-8") as stream:
        for block in catalog["blocks"]:
            for article in asset(directory / (block+".js")):
                native = str(article.get("originalId") or "")
                digest = fingerprint(article)
                refs.append("id-"+native if native else "text-"+digest)
                digests.append(digest)
                stream.write(json.dumps(visible(source,article),ensure_ascii=False) + "\n")
                # Chicago markup is generated from balanced XML. Index the same
                # source sense the card displays, in catalog.subentries order.
                if len(refs)-1 in subentries:
                    tree = ET.fromstring("<article>" + article["html"] + "</article>")
                    for sense in subentries[len(refs)-1]:
                        node = tree.find(f'.//*[@data-sense="{sense}"]')
                        if node is None:
                            raise ValueError(f"Missing Chicago sense {sense} under {native}")
                        node.tail = None
                        subtexts.append(visible(source, {"html": ET.tostring(node, encoding="unicode")}))
        for text in subtexts:
            stream.write(json.dumps(text, ensure_ascii=False) + "\n")
        stream.seek(0)
        process = subprocess.run(["node",str(ROOT / "scripts/build-text.cjs"),source,str(directory)],
                                 stdin=stream, stdout=subprocess.PIPE, check=True)
    counts, seen = Counter(refs), Counter()
    for i, token in enumerate(refs):
        if counts[token] > 1:
            token += "-"+digests[i]
            seen[token] += 1
            refs[i] = token+"-"+str(seen[token])
    catalog.update(refs=refs,search=json.loads(process.stdout))
    cache.write_text(json.dumps(dict(version=version.hexdigest(),refs=refs,search=catalog["search"]),separators=(",",":")))
