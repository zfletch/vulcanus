"""Convert the pinned Wiktionary release's expanded Latin tables to inert, accessible HTML."""
import html
import re

LINK = re.compile(r"\[\[([^\[\]]+)\]\]")
TABLE = re.compile(r"\{\|[^\n]*\n(.*?)\|\}", re.S)
ATTRS = re.compile(r'^(?:class|style|data-accel-col|colspan|rowspan|scope|width|align)\s*=')
SPAN = re.compile(r'\b(colspan|rowspan)\s*=\s*["\']?(\d+)')
TAG = re.compile(r'<(/?)([A-Za-z]+)\b[^>]*>')
SPACE = re.compile(r'\s+')
SAFE = {"sup", "sub", "i", "b", "br"}


def plain_link(match):
    value = match[1]
    if value.startswith("Category:"):
        return ""
    return value.split("|")[-1].replace("\n", "<br>")


def cell_text(text):
    # Do not carry wiki HTML, attributes, links or style into the reader.
    text = text.replace("'''", "").replace("''", "")
    pieces = []
    start = 0
    for match in TAG.finditer(text):
        pieces.append(html.escape(html.unescape(text[start:match.start()]), quote=False))
        if match[2] in SAFE:
            pieces.append("<" + match[1] + match[2] + ">")
        start = match.end()
    pieces.append(html.escape(html.unescape(text[start:]), quote=False))
    return SPACE.sub(" ", "".join(pieces)).strip()


def frame(caption, rows):
    return ('<div class="paradigm" tabindex="0" role="region" aria-label="Inflection table"><table>'
            + ("<caption>" + caption + "</caption>" if caption else "")
            + "".join("<tr>" + "".join(row) + "</tr>" for row in rows if row) + "</table></div>")


def render(text):
    # A few multiline overrides have a line break inside a link. Resolve
    # link labels before splitting table rows so no reading is lost.
    text = LINK.sub(plain_link, text)
    parts = TABLE.split(text)
    if len(parts) == 1:
        raise ValueError("Expected an expanded table")
    result = []
    for caption, grid in zip(parts[::2], parts[1::2]):
        rows = [[]]
        for raw in grid.splitlines():
            line = raw.strip()
            if not line:
                continue
            if line.startswith("|-"):
                rows.append([])
                continue
            if line[0] not in "!|":
                raise ValueError("Unexpected table row " + repr(line[:80]))
            cell = "th" if line[0] == "!" else "td"
            value = line[1:].strip()
            attrs = ""
            if ATTRS.match(value):
                attrs, sep, value = value.partition("|")
                if not sep:
                    raise ValueError("Missing cell delimiter")
            if 'class="separator"' in attrs:
                continue
            spans = "".join(f' {name}="{n}"' for name,n in SPAN.findall(attrs) if n != "1")
            rows[-1].append(f"<{cell}{spans}>" + cell_text(value) + f"</{cell}>")
        result.append(frame(cell_text(caption), rows))
    notes = cell_text(parts[-1]).removesuffix("<br>")
    if notes:
        result.append('<p class="table-notes">' + notes + '</p>')
    return "".join(result)


def supplied(forms):
    """Wiktextract's explicit, tagged cells for tables with no recorded invocation."""
    rows = []
    for item in forms:
        labels = item.get("tags", [])
        if not item.get("source") or "inflection-template" in labels or "table-tags" in labels:
            continue
        header = html.escape(" ".join(labels).replace("-", " "))
        rows.append(["<th>" + header + "</th><td>" + html.escape(item["form"]) + "</td>"])
    return frame("", rows) if rows else ""
