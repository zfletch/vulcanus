"""Build browser-readable indexes and article blocks from the local source editions."""
import argparse
import base64
import hashlib
import html
import json
import os
import re
import tempfile
import unicodedata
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
import reader_release

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "sources"
DATA = ROOT / "app" / "data"
BLOCK = 192
SILVA_SITE = "https://neolatinlexicon.org/"
MODELS = {"ascii": "latmor", "quantity": "latmor-ascii-macron", "generator": "latmor-gen",
          "macronizer": "latmor-macronizer", "surface": "latmor-macron-ascii"}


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


def latin_key(word):
    word = unicodedata.normalize("NFKD", word.casefold())
    return "".join(c for c in word if not unicodedata.combining(c)).translate(
        str.maketrans({"j": "i", "v": "u", "æ": "ae", "œ": "oe"})).strip()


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


def head_grammar_label(text):
    """An editorial designation, including labels encoded in italics or as prose."""
    label = text.casefold().strip(" \t\r\n,;:—")
    if re.match(r"(?:v\.|verb\.)\s*(?:a\.|n\.|dep\.|freq\.|impers\.|irreg\.|defect\.|"
                r"intens\.|inchoat\.|dim\.|neutr\.)|dep\.", label):
        return "V"
    if re.match(r"(?:(?:pers|demonstr|poss|rel|indef|interrog)\.\s*)?pron\.", label):
        return "PRO"
    if re.match(r"(?:adj\.\s*)?num\.", label):
        return "NUM"
    if re.match(r"adj\.|p\.\s*a\.", label):
        return "ADJ"
    for abbreviation, family in (("adv.", "ADV"), ("prep.", "PREP"), ("interj.", "INTJ"),
                                 ("conj.", "CONJ"), ("subst.", "N")):
        if label.startswith(abbreviation):
            return family
    return ""


def grammar(entry):
    # A canonical label can follow a lengthy parenthesis about another spelling,
    # e.g. fŏrum (archaic fŏrus m.), n. L&S also italicizes many genuine labels.
    families, genders, parts, labels = [], [], [], []
    depth = 0
    alternate_gender = False
    gender_names = {"m": "masc", "masc": "masc", "n": "neut", "neut": "neut",
                    "f": "fem", "fem": "fem", "comm": "common", "com": "common"}
    for child in entry:
        if child.tag == "sense":
            if not families and not (child.text or "").strip() and len(child):
                first = child[0]
                if first.tag in {"pos", "abbr", "i"}:
                    label = head_grammar_label(plain(first))
                    if label:
                        families.append(label)
            break
        if child.tag == "etym":
            # Some entries give their etymology before declaring their class.
            if families:
                break
        elif child.tag == "gen" and (not depth or alternate_gender):
            gender = gender_names.get(plain(child).casefold().rstrip("."))
            if gender:
                genders.append(gender)
                if not depth:
                    families.append("N")
        elif not depth:
            if child.tag == "itype":
                parts.append(plain(child))
            elif child.tag in {"pos", "abbr", "i", "mood"}:
                value = plain(child)
                labels.append(value if len(value) < 72 else "|")
                label = head_grammar_label(value)
                if not label and child.tag == "pos" and value == "v.":
                    label = "V"
                if label:
                    families.append(label)
        elif child.tag in {"orth", "itype"}:
            alternate_gender = False

        for fragment in re.split(r"([()\[\]])", child.tail or ""):
            if fragment in ("(", "["):
                if not depth:
                    alternate_gender = bool(genders)
                depth += 1
            elif fragment in (")", "]"):
                depth = max(0, depth - 1)
            elif not depth:
                # Do not read the POS of a cross-referenced entry or section
                # as the POS of the headword (pensum, i, v. pendo, P. a. B.).
                if re.match(r"^[\s,;—]*v\.\s+(?![an]\.|dep\.|impers\.)[\w\-]", fragment, re.I):
                    if parts or families:
                        return finish_head_grammar(entry, families, genders, parts, labels)
                label = head_grammar_label(fragment)
                if label:
                    families.append(label)
                labels.append(fragment if len(fragment) < 80 else "|")
    return finish_head_grammar(entry, families, genders, parts, labels)


def secondary_grammar(entry, word, primary, labels):
    """Only combine explicit grammatical labels belonging to this spelling."""
    codes = {"adject": "ADJ", "adj": "ADJ", "adv": "ADV", "prep": "PREP", "conj": "CONJ",
             "subst": "N", "interj": "INTJ", "pron": "PRO"}
    names = "|".join(codes)
    usage = set()
    header = " ".join(labels).casefold()
    for a, b in re.findall(rf"\b({names})\.\s*,?\s*(?:and|or|also)\s+({names})\.", header):
        if primary in (codes[a], codes[b]):
            usage.update((codes[a], codes[b]))
    if primary in {"ADJ", ""} and any(re.fullmatch(r"(?:part\.|p\.\s*a\.)[,;.]?", s.strip(), re.I)
                                       for s in labels):
        usage.add("PTCP")
    other_head_level = None
    sense_label = re.compile(
        rf"^[\s.,;:—–-]*(?:(?:in the poets|poet\.?|rarely|esp\.?|also|freq\.?|sometimes),?\s+)*"
        rf"(?:(?:used |taken )?as (?:an? )?)?({names})\.", re.I)
    for sense in entry.findall("sense"):
        level = int(sense.get("level") or 1)
        if other_head_level is not None and level > other_head_level:
            continue
        other_head_level = None
        intro = sense.text or ""
        for child in sense:
            if child.tag == "orth" and latin_key(plain(child)).replace("-", "") != word.replace("-", ""):
                # A demonstrably different lexical head owns this sense.
                if not re.search(r"[a-z]{3,}", intro.casefold()) or len(intro) < 35:
                    other_head_level = level
                    intro = ""
                break
            if child.tag not in {"abbr", "pos", "i", "usg", "gen", "number", "orth", "lbl"}:
                break
            intro += plain(child) + (child.tail or "")
            if len(intro) > 90:
                break
        match = sense_label.match(intro)
        if match:
            usage.add(codes[match[1].casefold()])
    usage.discard(primary)
    return sorted(usage)


def finish_head_grammar(entry, families, genders, parts, labels):
    paradigm = latin_key(parts[0]) if parts else ""
    head = entry.find("head")
    if head is None:
        head = entry.find("orth")
    word = latin_key(plain(head)) if head is not None else ""
    family = families[0] if families else ""
    if re.search(r",\s*(?:id|ud|hoc|quod)\b", paradigm):
        family = "PRO"
    elif not family:
        if re.fullmatch(r"(?:[^ ,]*a,\s*[^ ,]*um|[^ ,]*ris,\s*e|e)", paradigm):
            family = "ADJ"
        elif re.search(r"(?:^|,\s*)[1-4](?:$|,)", ", ".join(parts)):
            family = "V"
        elif (word.endswith("um") and paradigm in {"i","ii"}) or (word.endswith("a") and paradigm == "ae"):
            family = "N"
            if word.endswith("um"):
                genders.append("neut")
    gender_set = set(genders)
    gender = ""
    if family == "N" and gender_set:
        if len(gender_set) == 1:
            gender = next(iter(gender_set))
        elif gender_set <= {"masc","fem","common"}:
            gender = "common"
    return family, gender, ", ".join(parts), secondary_grammar(entry, word, family, labels)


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
            next_tag == "abbr" and re.match(r"(?:adj|adv|prep|pron|subst)\.", plain(sense[1]))
        ):
            continue
        head = plain(sense[0]).lstrip("†* ")
        if not head:
            continue
        pos, gender, parts, secondary = grammar(sense)
        result.append([i, [head, pos, gender, parts, "", [], secondary]])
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
            family, gender, parts, secondary = grammar(entry)
            raw_aliases = [plain(head), re.sub(r"[0-9]+$", "", entry.get("key", "").replace("^", "").replace("_", ""))]
            raw_aliases += [plain(orth) for orth in entry.findall("orth") if orth.get("type") == "alt"
                            and not plain(orth).startswith("-") and not plain(orth).endswith("-")]
            raw_aliases.append(label.lstrip("†* "))
            aliases = list(dict.fromkeys(a for a in raw_aliases if a and latin_key(a) != latin_key(label)))
            embedded = embedded_heads(entry)
            yield [label, family, gender, parts, entry.get("n", ""), aliases, secondary], {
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
            embedded.extend([len(index), sense, child] for sense, child in row[2])
        index.append(meta)
        articles.append(article)
        if len(articles) == BLOCK:
            flush()
    if articles:
        flush()
    catalog = {"size":BLOCK,"blocks":blocks,"rows":index,"subentries":embedded}
    if proper_start is not None:
        catalog["properStart"] = proper_start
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
    for source in args.sources or ["ls", "ra", "sh", "si", "models", *greek_editions, "morpheus", *editions]:
        if source == "ls": build(source, lewis_short())
        elif source == "ra": build(source, riddle_arnold())
        elif source == "sh": build(source, smith_hall())
        elif source == "si": build(source, silva())
        elif source == "models":
            for key, file in MODELS.items():
                dump_asset("models/" + key, base64.b64encode((SOURCES / "latmor" / (file + ".a")).read_bytes()).decode("ascii"))
        elif source in greek_editions:
            dirname, records = greek_editions[source]
            directory = SOURCES / dirname
            checked_inputs(directory)
            build(source, records(directory))
        elif source in editions:
            dirname, records = editions[source]
            directory = SOURCES / dirname
            for name, pin in pins[dirname].items():
                if hashlib.sha256((directory / name).read_bytes()).hexdigest() != pin["sha256"]:
                    raise ValueError(f"Source checksum mismatch for {dirname}/{name}")
            build(source, records(directory))
        elif source == "morpheus":
            for name, value in greek_data.morpheus_assets(SOURCES / "morpheus"):
                dump_asset("morpheus/" + name, value)
        elif source != "reader": parser.error(f"Unknown source {source}")
    print("Reader release", reader_release.stamp(ROOT), flush=True)


if __name__ == "__main__":
    main()
