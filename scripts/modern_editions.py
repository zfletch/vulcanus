"""Render the UBS Greek New Testament dictionary and the Wikimedia composition glossary."""
import gzip
import html
import json
import re
import unicodedata
from urllib.parse import quote, urljoin, urlsplit
import xml.etree.ElementTree as ET


def read_json(path):
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        return json.load(stream)


BOOKS = ("Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians", "2 Corinthians",
         "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians",
         "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James", "1 Peter", "2 Peter",
         "1 John", "2 John", "3 John", "Jude", "Revelation")


def scripture(code):
    if not re.fullmatch(r"\d{14}", code) or not 40 <= int(code[:3]) <= 66:
        return html.escape(code)
    book = BOOKS[int(code[:3]) - 40]
    chapter, verse = int(code[3:6]), int(code[6:9])
    label = f"{book} {chapter}:{verse}" if verse else f"{book} {chapter}, title"
    return f'<span title="{code}">{label}</span>'


def ubs(directory):
    records = read_json(directory / "dictionary.json.gz")
    targets = {}
    for i, r in enumerate(records):
        for word in [r["Lemma"], *r["AlternateLemmas"]]:
            targets.setdefault(unicodedata.normalize("NFC", word), []).append(i)

    def reference(match):
        kind, value = match.groups()
        if kind == "L":
            term = re.fullmatch(r"(.*?)<SDBG:([^:>]+)(?::\d+)?>", value)
            if not term:
                return html.escape(value)
            label, word = term.groups()
            ids = targets.get(unicodedata.normalize("NFC", word), [])
            url = "?lang=grc&amp;q=" + quote(word)
            if len(ids) == 1:
                url += f"&amp;entry=ubs-{ids[0]}"
            return f'<a data-local href="{url}">{html.escape(label)}</a>'
        if kind == "S":
            return scripture(value)
        if kind == "N" and value.isdigit():
            return "<sup>[" + str(int(value)) + "]</sup>"
        return html.escape(value)

    def rich(value):
        tokens = r"\{([LNSD]):([^}]+)\}"
        chunks = []
        pos = 0
        for match in re.finditer(tokens, value or "", re.I):
            chunks.extend([html.escape(value[pos:match.start()]), reference(match)])
            pos = match.end()
        chunks.append(html.escape((value or "")[pos:]))
        return "".join(chunks)

    def line(label, values):
        return "<p><b>" + label + "</b> " + ", ".join(rich(v) for v in values) + "</p>" if values else ""

    for record in records:
        head = record["Lemma"]
        aliases = [a.strip() for s in [head, *record["AlternateLemmas"]] for a in s.split("|") if a.strip() != head]
        out = [line("Also", record["AlternateLemmas"]), line("Strong’s", record["StrongCodes"])]
        if record.get("InLXX"):
            out.append("<p>Also in the Septuagint.</p>")
        for form in record["BaseForms"]:
            out.append(line("Part of speech", form["PartsOfSpeech"]))
            for inf in form["Inflections"] or []:
                values = ([inf["Lemma"]] if inf["Lemma"] != head else []) + [inf["Form"], *inf["Realizations"]]
                values.extend(v["Meaning"] for v in inf["Comments"] or [] if v["LanguageCode"] == "en")
                out.append(line("Inflection", [v for v in values if v]))
            for construct in form["Constructs"] or []:
                out.append(line("Components", [x["Word"] for x in construct["WordMeaningSets"]]))
            out.append(line("Related lemmas", [r["Word"] for r in form["RelatedLemmas"] or []]))
            for meaning in form["LEXMeanings"]:
                out.append('<div class="sense">')
                domain = [d["Domain"] for k in ("LEXDomains", "LEXSubDomains") for d in meaning[k] or []]
                out.append("<p><b>" + rich(meaning["LEXEntryCode"]) + "</b> " + " · ".join(map(rich, domain)) + "</p>")
                for sense in meaning["LEXSenses"]:
                    if sense["LanguageCode"] == "en":
                        out.append("<p><strong>" + ", ".join(map(rich, sense["Glosses"] or [])) + "</strong></p>")
                        out.extend("<p>" + rich(sense[k]) + "</p>" for k in ("DefinitionShort", "DefinitionLong", "Comments") if sense[k])
                for key, label in (("LEXForms", "Forms"), ("LEXCollocations", "Collocations"),
                                   ("LEXAntonyms", "Antonyms"), ("LEXLinks", "Related references")):
                    out.append(line(label, meaning[key]))
                refs = meaning["LEXReferences"] or []
                if refs:
                    out.append('<details><summary>Scripture references (' + str(len(refs)) + ')</summary><p>' +
                               ", ".join(scripture(ref) for ref in refs) + '</p></details>')
                out.append("</div>")
        for note in record["Notes"] or []:
            if note["LanguageCode"] == "en":
                out.append(f'<p><sup>[{int(note["Caller"])}]</sup> ' + rich(note["Content"]) + "</p>")
                if note["References"]:
                    out.append("<p>" + ", ".join(scripture(r) for r in note["References"]) + "</p>")
        yield [head, list(dict.fromkeys(aliases))], {"head": head, "html": "".join(out), "originalId": record["MainId"]}


WIKI_PAGE = "https://incubator.wikimedia.org/w/index.php?oldid=6719350"
GREEK = r"[\u0370-\u03ff\u1f00-\u1fff]"


def wiki_markup(node):
    value = html.escape(node.text or "") + "".join(wiki_markup(c) + html.escape(c.tail or "") for c in node)
    if node.tag in ("i", "em", "b", "strong", "sup", "sub", "tt", "ul", "li"):
        return f"<{node.tag}>{value}</{node.tag}>"
    if node.tag == "br":
        return "<br>"
    if node.tag == "img":
        return html.escape(node.get("alt", ""))
    if node.tag == "a" and node.get("href"):
        ref = node.attrib["href"]
        url = WIKI_PAGE + ref if ref.startswith("#") else urljoin("https://incubator.wikimedia.org/wiki/", ref)
        if urlsplit(url).scheme in ("http", "https"):
            return '<a href="' + html.escape(url, quote=True) + '">' + value + "</a>"
    return value


def wiki_heading(text):
    if text.startswith("Ἠλεκτρονικὴ παιδιά"):
        return text.rsplit(":", 1)[1].strip(), []
    if text.startswith("Ἕνωσις (Union)"):
        return "Union", ["Club", "Collegium", "Confederation", "Association"]
    # Editorial qualifiers can themselves contain punctuation or other languages.
    depth = 0
    for i, char in enumerate(text):
        if char in "([":
            depth += 1
        elif char in ")]":
            depth = max(0, depth - 1)
        elif not depth and char in ":|":
            raw = text[:i]
            break
    else:
        raw = re.split(GREEK, text, maxsplit=1)[0]
    label = raw.strip().translate(str.maketrans("ΖΗΕΑ", "ZHEA"))
    short = re.sub(r"\s+\(.*$", "", label).strip()
    head = short or label
    aliases = [label] if head != label else []
    if not re.search(r"[\[\]{}()]", head):
        aliases.extend(s.strip() for s in re.split(r",\s+|\s+/\s+", head) if s.strip() != head)
    aliases.extend(re.findall(r"\(([A-Z][A-Z0-9-]+)\)", label))
    if re.search(r"\w\([a-z]{1,5}\)", head):
        aliases.extend([re.sub(r"\(([a-z]{1,5})\)", r"\1", head), re.sub(r"\([a-z]{1,5}\)", "", head)])
    return head, list(dict.fromkeys(aliases))


def wikimedia(directory):
    page = read_json(directory / "glossary.json.gz")["parse"]
    if page["revid"] != 6719350:
        raise ValueError("Unexpected Wikimedia revision")
    root = ET.fromstring(page["text"].replace("<div ", '<div xmlns:mw="http://mediawiki.org/" ', 1))
    footnotes = {n.attrib["id"]: wiki_markup(n.find("span[@class='reference-text']"))
                 for n in root.findall(".//ol[@class='references']/li")}
    sections = {}
    columns = []
    def article(head, aliases, markup):
        if not head:
            raise ValueError("Empty Wikimedia headword")
        title, anchor = list(sections.values())[-1]
        return [head, aliases], {"head": head, "html": markup, "division": title,
                                 "url": WIKI_PAGE + "#" + quote(anchor)}
    for node in root:
        heading = next((c for c in node if c.tag in ("h1", "h2", "h3", "h4")), None)
        if heading is not None:
            columns = []
            anchor = heading.attrib["id"]
            if anchor.startswith("Σύνδεσμοι_ἐξώτεροι"):
                break
            level = int(heading.tag[1])
            sections = {k: v for k, v in sections.items() if k < level}
            sections[level] = ("".join(heading.itertext()).strip(), anchor)
        elif node.tag == "p":
            intro = "".join(node.itertext()).strip()
            columns = intro.rstrip(":").split(", ") if intro.startswith("English (US), French, German,") else []
            if node.find("br") is not None and sections and sections.get(2, ("", ""))[0] == "Χημεία":
                # The chemistry list and periodic table use line breaks instead of bullets.
                convention = ""
                for row in wiki_markup(node).split("<br>"):
                    text = html.unescape(row).strip()
                    if not text or text.startswith("o."):
                        continue
                    if text.startswith("(terms below"):
                        convention = "<p>" + row.strip() + "</p>"
                        continue
                    element = re.match(r"^\d+\s+([A-Za-z-]+)\s+([A-Z][a-z]{0,2}\b)?", text)
                    if element:
                        head, symbol = element.groups()
                        aliases = [symbol] if symbol else []
                    else:
                        head, aliases = wiki_heading(text)
                    yield article(head, aliases, "<p>" + row.strip() + "</p>" + convention)
        elif node.tag == "ul":
            for li in node.findall("li"):
                head, aliases = wiki_heading(" ".join("".join(li.itertext()).split()))
                row = wiki_markup(li).removeprefix("<li>").removesuffix("</li>")
                fields = re.split(r"\s+\|\s*|\s*\|\s+", row) if columns else []
                if columns and len(fields) == len(columns):
                    markup = '<dl class="wiki-columns">' + "".join(
                        "<dt>" + html.escape(lang) + "</dt><dd>" + value + "</dd>" for lang, value in zip(columns, fields)) + "</dl>"
                else:
                    markup = "<p>" + row + "</p>"
                for a in li.iter("a"):
                    note = footnotes.get(a.get("href", "").lstrip("#"))
                    if note:
                        markup += "<p>" + html.escape("".join(a.itertext())) + " " + note + "</p>"
                yield article(head, aliases, markup)
        elif node.tag == "table" and node.get("class") == "wikitable":
            rows = node.findall("./tbody/tr")
            labels = [wiki_markup(c).strip() for c in rows[0]]
            notes = "".join(wiki_markup(r[0]) for r in rows[1:] if len(r) == 1)
            for tr in rows[1:]:
                cells = tr.findall("td")
                if len(cells) < 3:
                    continue
                prefix = "".join(cells[2].itertext()).strip().split()[0]
                if prefix.startswith("("):  # The SI reference row denotes the absence of a prefix.
                    prefix = "no prefix"
                pairs, aliases, index = [], [], 0
                for cell in cells:
                    span = int(cell.get("colspan", 1))
                    title = " / ".join(labels[index:index + span])
                    value = wiki_markup(cell).strip()
                    if index in (5, 6):
                        term = re.match(r"[A-Za-z]+", "".join(cell.itertext()).strip())
                        if term:
                            aliases.append(term[0])
                    pairs.append("<dt>" + title + "</dt><dd>" + value + "</dd>")
                    index += span
                yield article(prefix, aliases, "<dl>" + "".join(pairs) + "</dl>" +
                              (f"<details><summary>Table notes</summary>{notes}</details>" if notes else ""))
