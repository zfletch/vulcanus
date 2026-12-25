"""Build the Greek reader assets from the pinned editions and Morpheus binaries."""
import base64
from collections import Counter
import gzip
import hashlib
import html
from html.entities import html5
import json
import re
import tarfile
import unicodedata
import xml.etree.ElementTree as ET

LETTERS = dict(zip("abgdezhqiklmncoprstufxywvj", "αβγδεζηθικλμνξοπρστυφχψωϝϳ"))
SIGNS = {")": "\u0313", "(": "\u0314", "+": "\u0308", "/": "\u0301",
         "\\": "\u0300", "=": "\u0342", "|": "\u0345", "_": "\u0304", "^": "\u0306"}
BETA_LETTER = re.compile(r"(\*?)([()/\\=+_|^]*)([a-zA-Z])([()/\\=+_|^]*)")
FACSIMILE = "sources/autenrieth/homericdictiona00aute.pdf"


def from_beta(value):
    """Read Perseus Beta Code, including capital prefixes and quantity marks."""
    def letter(match):
        star, before, latin, after = match.groups()
        base = LETTERS.get(latin.lower(), latin)
        if base == "σ" and not value[match.end():match.end()+1].isalpha():
            base = "ς"
        if star or latin.isupper():
            base = base.upper()
        marks = sorted(before + after, key=lambda sign: " _^)(+/\\=|".index(sign))
        return base + "".join(SIGNS[s] for s in marks)
    return unicodedata.normalize("NFC", BETA_LETTER.sub(letter, value))


def greek_key(beta):
    match = re.search(r"[0-9]+$", beta)
    return from_beta(beta[:match.start()] if match else beta), match[0] if match else ""


def xml_article(node, beta=False, inherited_greek=False):
    tag = node.tag
    greek = node.get("lang") == "greek" if "lang" in node.attrib else inherited_greek
    def text(value):
        value = value or ""
        if beta and greek:
            value = from_beta(value)
        return html.escape(value.replace("\ue000", "(").replace("\ue001", ")"))
    children = text(node.text) + "".join(
        xml_article(child, beta, greek) + text(child.tail) for child in node)
    if tag == "head":
        return '<strong class="lemma" lang="grc">' + html.escape(node.get("orth_orig") or "".join(node.itertext())) + "</strong>"
    if tag == "sense":
        number = node.get("n", "").strip()
        label = '<b class="sense-label">' + html.escape(number) + '</b> ' if number else ""
        return '<div class="sense level-' + html.escape(node.get("level", "1")) + '">' + label + children + "</div>"
    if tag == "figure":
        return ' <a class="figure-ref" href="' + node.attrib["scan"] + '">Figure ' + node.attrib["n"] + '</a> '
    if tag in {"i", "sup"}:
        return "<" + tag + ">" + children + "</" + tag + ">"
    if tag in {"bibl", "gloss", "title"}:
        mark = "cite" if tag == "bibl" else "i"
        return "<" + mark + ">" + children + "</" + mark + ">"
    if tag == "hi":
        mark = {"sup": "sup", "sub": "sub", "bold": "b"}.get(node.get("rend"), "i")
        return "<" + mark + ">" + children + "</" + mark + ">"
    if tag in {"orth", "quote", "foreign", "itype"}:
        lang = {"greek": "grc", "lat": "la"}.get(node.get("lang"), node.get("lang", ""))
        attr = ' lang="' + html.escape(lang, quote=True) + '"' if lang else ""
        return '<span class="' + tag + '"' + attr + ">" + children + "</span>"
    return children


def lsj(directory):
    for path in sorted(directory.glob("greatscott*.xml")):
        for ent in ET.parse(path).iter("div2"):
            if "key" not in ent.attrib:
                continue
            head = ent.find("head")
            canonical, homonym = greek_key(ent.attrib["key"])
            spelling = "".join(head.itertext()).strip()
            label = head.get("orth_orig") or spelling or canonical
            aliases = list(dict.fromkeys(x for x in (canonical, spelling) if x and x != label))
            yield [label, aliases, homonym], {"head": label, "html": xml_article(ent),
                                              "originalId": ent.get("orig_id"), "key": ent.attrib["key"]}


def lsj_page_ranges(directory, count):
    """Half-open article ranges for unambiguous printed LSJ pages."""
    markers = []
    ordinal = 0
    for path in sorted(directory.glob("greatscott*.xml")):
        for node in ET.parse(path).iter():
            if node.tag == "pb" and node.get("n", "").isdecimal():
                markers.append((ordinal, int(node.attrib["n"])))
            elif node.tag == "div2" and "key" in node.attrib:
                ordinal += 1
    if ordinal != count:
        raise ValueError("LSJ pagination and article counts disagree")

    # A break starts a page. A missing break can put entries from two
    # pages in one interval. Omit the whole interval and any repeated page.
    occurrences = Counter(page for _, page in markers)
    for i, (start, page) in enumerate(markers):
        if occurrences[page] != 1:
            continue
        end = count
        if i + 1 < len(markers):
            end, following = markers[i + 1]
            if following != page + 1:
                continue
        if start < end:
            yield [start, end, page]


def facsimile_pages(directory):
    metadata = json.loads((directory / "facsimile.json").read_text())
    for name, record in metadata["files"].items():
        if hashlib.sha256((directory / name).read_bytes()).hexdigest() != record["sha256"]:
            raise ValueError("Facsimile checksum mismatch: " + name)
    scans = ET.parse(directory / (metadata["item"] + "_scandata.xml")).findall(".//pageData/page")
    included = (scan for scan in scans if scan.findtext("addToAccessFormats") != "false")
    # The dictionary restarts at printed page 1 following the front matter.
    pages = {scan.findtext("pageNumber"): position for position, scan in enumerate(included, 1)
             if (scan.findtext("pageNumber") or "").isdigit()}
    return pages


def autenrieth(directory):
    # The external TEI header DTD is unnecessary for the dictionary body.
    # Preserve literal parentheses separately from the Beta Code breathing signs.
    source = (directory / "autenrieth.xml").read_text()
    body = re.search(r"<body\b[^>]*>.*?</body>", source, re.S)[0]
    special = {"ymacr": "ȳ", "lpar": "\ue000", "rpar": "\ue001"}
    def entity(match):
        name = match[1]
        value = special[name] if name in special else html5[name + ";"]
        return "".join("&#%d;" % ord(c) for c in value)
    tree = ET.fromstring(re.sub(r"&([\w.]+);", entity, body))
    pdf_pages = facsimile_pages(directory)
    page = "1"
    for node in tree.iter():
        if node.tag == "pb":
            page = node.attrib["n"]
        elif node.tag in {"entryFree", "figure"}:
            node.set("page", page)
            node.set("scan", FACSIMILE + "#page=" + str(pdf_pages[page]))
    for ent in tree.iter("entryFree"):
        canonical, homonym = greek_key(ent.attrib["key"])
        spellings = (from_beta(" ".join("".join(o.itertext()).split()))
                     for o in ent.findall("orth"))
        aliases = list(dict.fromkeys(part.strip() for spelling in spellings for part in spelling.split(",")
                                     if part.strip() and not part.strip().startswith("-") and part.strip() != canonical))
        yield [canonical, aliases, homonym], {"head": canonical, "originalId": ent.attrib["id"],
            "key": ent.attrib["key"], "html": xml_article(ent, beta=True), "page": ent.attrib["page"], "url": ent.attrib["scan"]}


WOOD_TAGS = {"b": "b", "i": "i", "sup": "sup", "grm": "i", "corpus": "cite"}


def woodhouse(directory):
    for filename, division in [("woodhouse.txt", "Main dictionary"), ("woodhouse-proper.txt", "Proper names")]:
        for record in re.split(r"(?m)^---[ \t]*\r?$", (directory / filename).read_text()):
            if not record.strip():
                continue
            head, *lines = record.strip().splitlines()
            head = re.sub(r"\[/?c(?: [^\]]+)?\]", "", head)
            aliases = []
            def formatted(line):
                value = html.escape(line)
                value = re.sub(r"\[/?c(?: [^\]]+)?\]", "", value)
                return re.sub(r"\{(/?)(b|i|sup|grm|corpus)\}",
                              lambda m: "<" + m[1] + WOOD_TAGS[m[2]] + ">", value)
            article = "".join("<p>" + formatted(line) + "</p>" for line in lines if line.strip())
            yield [head, aliases], {"head": head, "html": article, "division": division}


def morpheus_assets(directory):
    def b64(value):
        return base64.b64encode(value).decode("ascii")
    def module_url(value):
        return "data:text/javascript;base64," + b64(value)
    package = directory / "wasm-0.3.0.tgz"
    if hashlib.sha256(package.read_bytes()).hexdigest() != "494db04935fe2f864f7d4ce6eda04e20436c1c7fb3f2280dbfad96b1dea6cb5d":
        raise ValueError("Morpheus WASM package checksum mismatch")
    with tarfile.open(package) as archive:
        def member(path):
            return archive.extractfile("package/" + path).read()
        # Resolve the facade's sole static import even when opened via file://.
        facade = member("index.mjs").decode()
        specifier = '"./internal/version.mjs"'
        if facade.count(specifier) != 1:
            raise ValueError("Unexpected Morpheus facade imports")
        facade = facade.replace(specifier, json.dumps(module_url(member("internal/version.mjs"))))
        yield "engine", {"facade": module_url(facade.encode()),
                         "factory": module_url(member("dist/morpheus.mjs")),
                         "wasm": b64(member("dist/morpheus.wasm"))}
    stemlib = directory / "stemlib"
    manifest_bytes = (stemlib / "stemlib-manifest.json").read_bytes()
    if hashlib.sha256(manifest_bytes).hexdigest() != "b9ac31dfd9f1602503c17bc31f30556d476ec82c0992c01f91d3402f73e3cf59":
        raise ValueError("Unexpected Greek stem library manifest")
    if hashlib.sha256((stemlib / "UPSTREAM-LICENSE").read_bytes()).hexdigest() != "1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5":
        raise ValueError("Unexpected Greek stem library license")
    manifest = json.loads(manifest_bytes)
    if (manifest["dataset"], manifest["revision"], manifest["subset"], manifest["languages"], len(manifest["files"])) != (
            "perseids", "ab6898ffed335fc6169fa02c9940657a9b5a78e0", "runtime", ["grc"], 158):
        raise ValueError("Unexpected Greek stem library")
    data = bytearray()
    files = []
    for entry in manifest["files"]:
        content = (stemlib / entry["path"]).read_bytes()
        if len(content) != entry["size"] or hashlib.sha256(content).hexdigest() != entry["sha256"]:
            raise ValueError("Stem library checksum mismatch: " + entry["path"])
        files.append([entry["path"], len(content)])
        data.extend(content)
    yield "stems", {"files": files, "gzip": b64(gzip.compress(bytes(data), compresslevel=6, mtime=0))}
