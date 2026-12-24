"""Convert the pinned Wiktionary release's expanded tables to inert, accessible HTML."""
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

# Source templates explicitly mark each native form and its transliteration.
# Capture only adjacent pairs. Loose text, glosses and other scripts are inert.
SA_NATIVE = r'<span [^>]*class="Deva[^"]*" lang="sa"[^>]*>[^<>]+</span>[¹²³⁴⁵⁶⁷⁸⁹⁰]*'
SA_PAIR = re.compile(
    rf'({SA_NATIVE}(?: / {SA_NATIVE})*|-)\s*'
    r'(?:<br\s*/?>|<span [^>]*>\(</span>)\s*'
    r'<span [^>]*lang="sa-Latn"[^>]*>([^<>]+)</span>(?:<span [^>]*>\)</span>)?')


def script_pair(native, roman):
    return '<span lang="sa" data-deva="' + html.escape(native) + '">' + html.escape(roman) + '</span>'


def paired_text(text):
    if 'lang="sa-Latn"' not in text:
        return cell_text(text)
    result = []
    pos = 0
    for pair in SA_PAIR.finditer(text):
        result.append(cell_text(text[pos:pair.start()]))
        native, roman = (html.unescape(TAG.sub("", t)) for t in pair.groups())
        result.append("-" if native == roman == "-" else script_pair(native, roman))
        pos = pair.end()
    result.append(cell_text(text[pos:]))
    return "".join(result)


def grid_rows(grid):
    """Parse one expanded wiki grid. A continuation belongs to the preceding cell."""
    for raw in grid.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("|-"):
            yield None
        elif line.startswith(("!", "|")):
            yield [line[0], line[1:].strip()]
        else:
            yield ["", line]


def render_grid(caption, grid):
    rows = [[]]
    notes = []
    for item in grid_rows(grid):
        if item is None:
            rows.append([])
        elif not item[0]:
            if not rows[-1]:
                raise ValueError("Missing cell before continuation")
            rows[-1][-1][1] += "<br>" + item[1]
        elif item[1].startswith("+ ") and item[0] == "|":
            caption = item[1][2:].partition("|")[-1]
        else:
            rows[-1].append(item)

    output = []
    for row in rows:
        cells = []
        for marker, value in row:
            attrs = ""
            if ATTRS.match(value):
                attrs, sep, value = value.partition("|")
                if not sep:
                    raise ValueError("Missing cell delimiter")
            if 'class="separator"' in attrs:
                continue
            spans = "".join(f' {name}="{n}"' for name,n in SPAN.findall(attrs) if n != "1")
            cell = "th" if marker == "!" else "td"
            content = paired_text(value).removeprefix("<br>")
            cells.append((cell, spans, content))
        # These footers use a fixed colspan even on narrow paradigms.
        # Put their text immediately below the table, outside its scroll area.
        if len(cells) == 2 and cells[0][2].rstrip(":") == "Notes":
            notes.append(cells[1][2])
        elif cells:
            output.append([f"<{tag}{spans}>{value}</{tag}>" for tag, spans, value in cells])
    if not output:
        raise ValueError("Empty Wiktionary table")
    return frame(paired_text(caption), output) + "".join(
        '<p class="table-notes">' + text + '</p>' for text in notes if text)


def render(text):
    # A few multiline overrides have a line break inside a link. Resolve
    # link labels before splitting table rows so no reading is lost.
    text = LINK.sub(plain_link, text)
    parts = TABLE.split(text)
    if len(parts) == 1:
        raise ValueError("Expected an expanded table")
    result = []
    for caption, grid in zip(parts[::2], parts[1::2]):
        result.append(render_grid(caption, grid))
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
