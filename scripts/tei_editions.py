"""Import the two Perseus school dictionaries."""
import gzip
import html
from html.entities import html5
import re
import xml.etree.ElementTree as ET

from french_data import latin_spelling
from greek_data import from_beta, greek_key

XML_LANG = "{http://www.w3.org/XML/1998/namespace}lang"
ENTITIES = {"ymacr": "ȳ", "acutemacr": "¯́", "cj": "Ↄ"}


def body(path):
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        raw = stream.read()
    # The lexical body needs no external DTD. Expand the edition's named entities locally.
    raw = raw[raw.index("<body>"):raw.index("</body>") + len("</body>")]
    def entity(match):
        name = match[1]
        value = ENTITIES.get(name) or html5[name + ";"]
        return "".join(f"&#{ord(char)};" for char in value)
    return ET.fromstring(re.sub(r"&([\w.]+);", entity, raw))


def greek_text(value):
    # The Perseus text includes Greek numeral signs and typographic dashes inside
    # Beta Code runs, and a few English linking words inside Greek-tagged text.
    tokens = re.split(r"(\b(?:from|where|also)\b)", value)
    return "".join(part if i % 2 else from_beta(part) for i, part in enumerate(tokens))


def markup(node, beta=False, language=""):
    tag = node.tag
    language = node.get("lang", node.get(XML_LANG, language))
    def text(value):
        value = value or ""
        return html.escape(greek_text(value) if beta and language in ("greek", "grc") else value)
    value = text(node.text) + "".join(markup(c, beta, language) + text(c.tail) for c in node)
    if tag == "sense":
        number = node.get("n", "")
        label = '<b class="sense-label">' + html.escape(number) + "</b> " if number not in ("", "0") else ""
        return '<div class="sense level-' + html.escape(node.get("level", "1")) + '">' + label + value + "</div>"
    if tag in ("head", "orth"):
        return "<strong>" + value + "</strong> "
    if tag in ("tr", "gloss", "emph", "title", "term"):
        return "<i>" + value + "</i>"
    if tag == "hi":
        typ = {"sup": "sup", "super": "sup", "sub": "sub", "bold": "b"}.get(node.get("rend"), "i")
        return "<" + typ + ">" + value + "</" + typ + ">"
    if tag in ("usg", "bibl"):
        return "<cite>" + value + "</cite>"
    if tag in ("p", "div"):
        return "<" + tag + ">" + value + "</" + tag + ">"
    return value


def school_dictionary(directory, greek):
    tree = body(directory / ("intermediate.xml.gz" if greek else "elementary.xml.gz"))
    for ent in tree.iter("entry"):
        key = ent.attrib["key"]
        orths = [" ".join("".join(o.itertext()).split()) for o in ent.findall("./form/orth")]
        if greek:
            head, number = greek_key(key)
            variants = [greek_text(s.removesuffix(number) if number else s) for s in orths]
        else:
            match = re.fullmatch(r"(.*?)(\d*)", key)
            key, number = match.groups()
            head = latin_spelling(key, orths[0])
            variants = [key]
        aliases = list(dict.fromkeys(x for x in variants if x and x != head))
        yield [head, aliases, number], {"head": head, "originalId": ent.attrib["id"], "html": markup(ent, beta=True)}
