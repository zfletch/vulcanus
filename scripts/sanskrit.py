"""Import Cologne's Sanskrit dictionaries and the Sanskrit Heritage form banks."""
from collections import defaultdict
import base64
import gzip
import hashlib
import html
import json
import re
import unicodedata
import xml.etree.ElementTree as ET
from zipfile import ZipFile

FROM_SANSKRIT = ("mw", "ap90", "md", "bop", "gra")
DICTIONARIES = FROM_SANSKRIT + ("ae", "mwe")

# Page boundaries encoded as text in the BOP and GRA XML. Keep tail/pc for citation.
PAGE_BREAK = {"bop": re.compile(r"\[Page\d+-\d?[ab]\+ \d+\]"), "gra": re.compile(r"\[Page ?\d+a?\]")}
GRA_NOTES = {"add": "Addition", "chg": "Correction", "del": "Deletion"}

# Cologne's slp1_roman table. Within <s>, / and ^ are marks on the previous vowel.
# Keep ś (palatal s) distinct from a pitch accent on a vowel.
SLP = str.maketrans({
    "A": "ā", "I": "ī", "U": "ū", "f": "ṛ", "F": "ṝ", "x": "ḷ", "X": "ḹ",
    "E": "ai", "O": "au", "M": "ṃ", "H": "ḥ", "K": "kh", "G": "gh", "N": "ṅ",
    "C": "ch", "J": "jh", "Y": "ñ", "w": "ṭ", "W": "ṭh", "q": "ḍ", "Q": "ḍh",
    "R": "ṇ", "T": "th", "D": "dh", "P": "ph", "B": "bh", "S": "ś", "z": "ṣ",
    "L": "ḻ", "|": "ḻh", "~": "m̐", "Z": "ẖ", "V": "ḫ",
    "/": "\u0301", "^": "\u0300", "\\": "\u0331",
})


def iast(text):
    # Distinguish conjuncts like g + h from the aspirate gh.
    text = re.sub(r"([kgcjwqtdpb])h", r"\1·h", text)
    roman = text.replace("ai", "aï").replace("au", "aü").translate(SLP)
    return unicodedata.normalize("NFC", roman)


def markup(node, sanskrit=False, code=None):
    """Render only the XML body, applying corrections and ignoring typesetting metadata."""
    # A pb marks the current page boundary. A pcol contains a printed
    # cross-reference (sometimes the entire definition) and must survive.
    if node.tag in ("old", "info", "listinfo", "lbinfo", "pb", "srs"):
        return ""
    if node.tag == "lb" or (node.tag == "div" and node.get("n") == "lb") or (code == "bop" and node.tag == "br"):
        return " "
    # These editions wrap the text of whole prefix and verse sections in div.
    if node.tag == "br" or (node.tag == "div" and code not in ("bop", "gra")):
        return "<br>"
    sanskrit = sanskrit or node.tag == "s"

    def text(value):
        if not value:
            return ""
        if code in PAGE_BREAK:
            value = PAGE_BREAK[code].sub(" ", value)
        # GRA uses braces to delimit Rig-Veda references. The verse numbers
        # can span correction tags, so treat the delimiters as markup.
        if code == "gra":
            value = value.replace("{", "").replace("}", "")
        return html.escape(iast(value) if sanskrit else value, quote=False)

    content = text(node.text)
    for child in node:
        content += markup(child, sanskrit, code) + text(child.tail)
    if code in ("bop", "gra"):
        if node.tag in ("div", "F"):
            return f"<div>{content}</div>"
        if node.tag == "sup":
            return f"<sup>{content}</sup>"
        if node.tag == "gk" or (node.tag == "lang" and node.get("n") == "greek"):
            return f'<span lang="grc">{content}</span>'
    if node.tag == "s":
        return '<span lang="sa">' + content + '</span>'
    if node.tag in ("b", "i", "span", "lex", "hom", "ls"):
        tag = {"span": "b", "lex": "i", "hom": "b", "ls": "cite"}.get(node.tag, node.tag)
        return f"<{tag}>{content}</{tag}>"
    return content


def records(directory, code):
    with ZipFile(directory / (code + "xml.zip")) as archive:
        with archive.open("xml/" + code + ".xml") as stream:
            events = ET.iterparse(stream, events=("start", "end"))
            _, root = next(events)
            for event, node in events:
                if event == "end" and node.tag.startswith("H"):
                    yield node
                    root.clear()


def bopp_alternates(record, key):
    # BOP has 41 comma-separated shared headings. Require the same list in
    # the opening Sanskrit span. Parenthetical explanations are not headings.
    printed = record.findtext("h/key2")
    if ", " not in printed:
        return []
    first, *others = printed.partition(" (")[0].split(", ")
    if first != key or record.findtext("body/s") != printed or not all(w.isalpha() for w in others):
        raise ValueError("Unexpected shared Bopp heading: " + printed)
    return [iast(word) for word in others]


def dictionary(directory, code):
    article = None
    previous = None
    for record in records(directory, code):
        key = record.findtext("h/key1")
        native = record.findtext("tail/L")
        if not key or not native:
            raise ValueError(f"Missing Cologne identity in {code} at {native}")
        homonym = record.findtext("h/hom", "")
        body = markup(record.find("body"), code=code).strip()
        if not body:
            continue
        # MW divides the article into a run of numbered levels with lettered
        # continuations. Never join across a change of level, key or homonym.
        group = (record.tag[:2], key)
        if code == "mw" and len(record.tag) > 2 and group == previous and not homonym:
            article["html"] += "<br>" + body
            continue
        if article:
            yield row, article
        previous = group
        head = iast(key) if code in FROM_SANSKRIT else key
        aliases = bopp_alternates(record, key) if code == "bop" else []
        row = [head, aliases] if aliases or homonym else [head]
        if homonym:
            row.append(homonym)
        article = {"head": head, "originalId": native, "page": record.findtext("tail/pc"), "html": body}
        if code == "gra":
            note = record.find("body/info")
            if note is not None:
                article["section"] = GRA_NOTES[note.attrib["vn"].split()[0]]
    if article:
        yield row, article

# The released bank also uses fut2 (periphrastic future), absent from its older DTD.
KINDS = {
    "na": "nominal", "v": "verb", "pa": "participle", "vu": "verbal form",
    "uf": "indeclinable", "iic": "initial compound member", "iiv": "before an auxiliary",
    "pv": "preverb",
}
TAGS = {
    "nom": "nominative", "voc": "vocative", "acc": "accusative", "ins": "instrumental",
    "dat": "dative", "abl": "ablative", "gen": "genitive", "loc": "locative",
    "sg": "singular", "du": "dual", "pl": "plural", "mas": "masculine", "neu": "neuter",
    "fem": "feminine", "dei": "deictic or numeral", "fst": "1st person", "snd": "2nd person",
    "trd": "3rd person", "prim": "primary", "ca": "causative", "int": "intensive",
    "des": "desiderative", "pr": "present", "ip": "imperative", "op": "optative", "im": "imperfect",
    "para": "parasmaipada", "atma": "ātmanepada", "pass": "passive", "pas": "passive",
    "fut": "future", "fut2": "periphrastic future", "prf": "perfect", "aor": "aorist",
    "inj": "injunctive", "ben": "benedictive", "cnd": "conditional", "subj": "subjunctive",
    "ppp": "past passive", "ppa": "past active", "ppr": "present", "pprp": "present passive",
    "ppft": "perfect", "pfut": "future", "pfutp": "future passive", "gya": "-ya", "iya": "-īya",
    "tav": "-tavya", "inf": "infinitive", "abs": "absolutive", "ind": "adverb",
    "tasil": "adverb in -tas", "prep": "preposition",
}


def describe(node):
    features = []
    native = []
    for tag in node.iter():
        name = tag.tag
        number = tag.get("gn")
        native.append(name + (":" + number if number else ""))
        if name in TAGS:
            features.append(TAGS[name])
        elif name not in KINDS and name not in ("cj", "sys", "prs", "md", "np", "tp", "kr", "no", "iv"):
            raise ValueError("Unknown Heritage tag: " + name)
        if number:
            features.append(("type " if name in ("aor", "inj") else "class ") + number)
    return (KINDS[node.tag], " · ".join(features), ".".join(native))


def heritage(directory, dump):
    """One small, independently compressed bucket per lookup, including every native reading."""
    words = defaultdict(list)
    labels = {}
    with gzip.open(directory / "SL_morph.xml.gz") as stream:
        events = ET.iterparse(stream, events=("start", "end"))
        _, root = next(events)
        for event, node in events:
            if event != "end" or node.tag not in ("f", "pv"):
                continue
            form = node.attrib["form"]
            if node.tag == "pv":
                stem = form
                readings = [node]
            else:
                stem = node.find("s").attrib["stem"]
                readings = node[:-1]
            pattern = tuple(describe(reading) for reading in readings)
            packet = [form, stem, iast(stem), labels.setdefault(pattern, len(labels))]
            key = iast(form)
            words[key].append(packet)
            # Heritage gives underlying finals. Also index their ordinary
            # pre-pausal visarga, retaining the raw form and its exact stem.
            if form.endswith(("s", "r")) and node.tag == "f":
                words[key[:-1] + "ḥ"].append(packet)
            root.clear()

    # Adjacent forms share stems and compress well. Keep one word's readings
    # together, even at a page boundary. The browser loads just its range.
    files, starts = [], []
    keys = sorted(words)
    for start in range(0, len(keys), 8192):
        starts.append(keys[start])
        rows = {key: words.pop(key) for key in keys[start:start+8192]}
        encoded = json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode()
        payload = gzip.compress(encoded, compresslevel=6, mtime=0)
        block = hashlib.sha256(payload).hexdigest()[:20]
        dump("heritage/" + block, base64.b64encode(payload).decode())
        files.append(block)
    dump("heritage/forms", {"blocks": files, "starts": starts, "labels": list(labels)})
