"""Adapt the pinned Smith–Hall portable edition, retaining its identities and typography."""
from collections import Counter, defaultdict
import gzip
import hashlib
import html
import json
import re
from urllib.parse import urlencode
import xml.etree.ElementTree as ET
from zipfile import ZipFile

ROLES = {"article", "subentry", "proper_name"}
SCAN = "https://archive.org/details/copiouscriticale00smit/page/n{}/mode/1up"


def numbered_links(directory, refs):
    # The old release accepted sh-N links. Never reinterpret an old position
    # in a different edition. Retired IDs have no destination.
    prior = gzip.decompress((directory / "legacy-ids.txt.gz").read_bytes())
    if hashlib.sha256(prior).hexdigest() != "bf64578961d7c4fb4719165e9ccb944c637f4e3beea76c9a35327c02e9e9e63d":
        raise ValueError("Unexpected Smith & Hall legacy order")
    positions = {ref: i for i, ref in enumerate(refs)}
    return [positions.get("id-" + key) for key in prior.decode().splitlines()]


def reading(value):
    # These are the only markup tags in the register's before/after fields.
    return html.escape(value, quote=False).replace('&lt;hi rend="italic"&gt;', '<i>').replace('&lt;/hi&gt;', '</i>')


def citation(value):
    label = html.escape(value)
    if re.fullmatch(r"https://\S+", value):
        return f'<a href="{label}">{label}</a>'
    return label


def corrections(notes):
    items = []
    for note in notes:
        refs = [note.get("reference"), *note.get("additional_references", [])]
        sources = " · ".join(citation(value) for value in refs if value)
        location = f'p. {note["page"]}, col. {note["column"]}'
        items.append(f'<li><b>{location}</b> · {html.escape(note["basis"])}<br>'
                     f'{reading(note["before"])} → {reading(note["after"])}<br>'
                     + html.escape(note["reason"]) + ("<br>" + sources if sources else "") + "</li>")
    return ('<details class="sh-editorial-apparatus"><summary>Editorial corrections</summary><ul>'
            + "".join(items) + "</ul></details>")


def article_html(row, ids, headings):
    # In book.jsonl plain spans mark references. Styled and language spans
    # are typography. Check every label against its source Unicode offsets.
    root = ET.fromstring(row["html"].replace("<br>", "<br/>"))
    if root.tag != "article" or root.get("id") != row["id"]:
        raise ValueError("Unexpected article identity: " + row["id"])
    links = [span for span in root.iter("span") if not span.attrib]
    refs = [s for s in row.get("spans", []) if s["kind"] == "cross_reference"]
    if len(links) != len(refs):
        raise ValueError("Unaligned Smith & Hall references: " + row["id"])
    for link, ref in zip(links, refs):
        if "".join(link.itertext()) != row["text"][ref["start"]:ref["end"]]:
            raise ValueError("Reference text mismatch: " + row["id"])
        target = ref.get("target_id")
        term = ref["lookup_target"]
        params = {"lang": "en", "q": term}
        if target:
            if target not in ids:
                raise ValueError("Missing Smith & Hall target: " + target)
            params["entry"] = "sh:id-" + target
        elif not headings[term.lower()]:
            continue  # No destination in the edition. Keep the printed reference.
        link.tag = "a"
        link.set("data-local", "")
        link.set("href", "?" + urlencode(params))

    # The reader supplies the article wrapper. Keep the source's children,
    # including their tails, nested senses, brace pairs and printed dashes.
    leading = html.escape(root.text or "", quote=False)
    return leading + "".join(ET.tostring(child, encoding="unicode", method="html") for child in root)


def records(directory):
    with ZipFile(directory / "Smith-Hall-1871.zip") as archive:
        for filename in ("RIGHTS.md", "LICENSE", "LICENSE.upstream", "emendations.jsonl"):
            if archive.read(filename) != (directory / filename).read_bytes():
                raise ValueError("Smith & Hall source file mismatch: " + filename)
        notes = defaultdict(list)
        with archive.open("emendations.jsonl") as register:
            for line in register:
                note = json.loads(line)
                notes[note["id"]].append(note)

        # Index the explicit headings before resolving forward references.
        ids, headings = set(), Counter()
        with archive.open("book.jsonl") as book:
            for line in book:
                row = json.loads(line)
                if row["role"] not in ROLES:
                    continue
                if row["id"] in ids:
                    raise ValueError("Duplicate Smith & Hall ID: " + row["id"])
                ids.add(row["id"])
                headings.update(word.lower() for word in [row["headword"], *row["aliases"]])

        with archive.open("book.jsonl") as book:
            for line in book:
                row = json.loads(line)
                if row["role"] not in ROLES:
                    continue
                native = row["id"]
                article = {
                    "head": row["headword"], "originalId": native, "role": row["role"],
                    "sourcePage": row["page"], "url": SCAN.format(row["pdf_page"] - 1),
                    "html": article_html(row, ids, headings),
                }
                if row["role"] == "proper_name":
                    article["division"] = "Proper names"
                if "parent_id" in row:
                    if row["parent_id"] not in ids:
                        raise ValueError("Missing Smith & Hall parent: " + native)
                    article["parentId"] = row["parent_id"]
                if native in notes:
                    article["apparatusHtml"] = corrections(notes.pop(native))
                yield [row["headword"], row["aliases"]], article
        if notes:
            raise ValueError("Unmatched Smith & Hall emendations")
