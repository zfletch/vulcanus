"""Read the French editions, keeping the published articles separate from lookup spellings."""
import gzip
import html
import json
import re
import struct
import unicodedata
from zipfile import ZipFile


def bailly(directory):
    with ZipFile(directory / "bailly-stardict.zip") as archive:
        stem = "bailly/Bailly.4.8"
        metadata = dict(line.split("=", 1) for line in archive.read(stem + ".ifo").decode().splitlines() if "=" in line)
        index = archive.read(stem + ".idx")
        data = gzip.decompress(archive.read(stem + ".dict.dz"))
        if metadata["sametypesequence"] != "h" or len(index) != int(metadata["idxfilesize"]):
            raise ValueError("Unexpected Bailly StarDict format")
        offset = 0
        for _ in range(int(metadata["wordcount"])):
            end = index.index(b"\0", offset)
            printed = index[offset:end].decode()
            start, size = struct.unpack_from(">II", index, end + 1)
            offset = end + 9
            if start + size > len(data):
                raise ValueError("Truncated Bailly article")
            article = data[start:start + size].decode()
            # This release contains only publisher-supplied inline text formatting.
            if re.search(r"<\s*(?:script|iframe|img|svg|link|object|embed|style)\b|\s(?:on\w+|src|href)\s*=", article, re.I):
                raise ValueError("Unexpected active content in Bailly")
            number = re.search(r"\s*([¹²³⁴⁵⁶⁷⁸⁹⁰]+)$", printed)
            head = printed[:number.start()] if number else printed
            homonym = unicodedata.normalize("NFKC", number[1]) if number else ""
            yield [head, [], homonym], {"head": head, "html": "<h3 lang=\"grc\">" + html.escape(printed) + "</h3>" + article}
        if offset != len(index):
            raise ValueError("Unread Bailly index records")


# Presentation commands from the editor's TeX transcription and GaffiotWeb importer.
GAFFIOT_TAGS = {
    **dict.fromkeys("cl des desv el freq ital italp lat latv latc latp latpf latdim latgen latpl oeuv refch refchp refgaf".split(), "i"),
    **dict.fromkeys("aut autp autz pc pca".split(), "cite"),
    "es": "b", "gras": "b", "up": "sup", "rub": "b", "overline": 'span class="overline"',
    "grec": 'span lang="grc"', "etymgr": 'span lang="grc"', "etyml": 'span lang="la"',
}
SYMBOLS = {"F": "↣", "S": "§", "times": "×", "oe": "œ", "thinspace": "\u2009"}
GAFFIOT_TOKEN = re.compile(r"\\[A-Za-z]+|\\.|[{}~$]|[^\\{}~$]+")
GAFFIOT_DIMENSION = re.compile(r"\\(?:kern|raise|hskip)\s*[-+]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:em|ex|pt)|\\penalty\s*-?\d+")


def gaffiot_markup(value):
    visible = re.sub(r"(?<!\\)%[^\n]*", "", value)
    tokens = GAFFIOT_TOKEN.findall(GAFFIOT_DIMENSION.sub("", visible))
    at = 0

    def group():
        nonlocal at
        out = []
        while at < len(tokens):
            token = tokens[at]
            at += 1
            if token == "}":
                break
            if token == "{":
                out.append(group())
            elif token.startswith("\\"):
                command = token[1:]
                if len(command) == 1 and not command.isalpha():
                    out.append("\u2009" if command == "," else html.escape(command))
                elif command in SYMBOLS:
                    out.append(SYMBOLS[command])
                elif command in ("par", "break"):
                    out.append("<br>")
                elif at < len(tokens) and tokens[at] == "{":
                    at += 1
                    content = group()
                    if command in ("comm", "kkz"):  # nonprinting editorial comments and running heads
                        continue
                    if command in ("pp", "qq", "qqng"):
                        out.append("<br><b>" + ("¶ " if command == "pp" else "") + content + "</b>")
                    else:
                        tag = GAFFIOT_TAGS.get(command)
                        out.append("<" + tag + ">" + content + "</" + tag.split()[0] + ">" if tag else content)
            elif token == "~":
                out.append("\u00a0")
            elif token != "$":
                out.append(html.escape(token, quote=False).replace("||", "||<br>"))
        return "".join(out)

    # Source fragments can span line breaks in the printed layout.
    parts = []
    while at < len(tokens):
        parts.append(group())
    return "".join(parts)


def latin_spelling(key, printed):
    """Prefer quantities from the printed opening if it spells the external lookup key."""
    word = re.search(r"[\w\u0300-\u036fÆŒæœ-]+", printed)
    def fold(text):
        return "".join(c for c in unicodedata.normalize("NFKD", text.casefold())
                       if not unicodedata.combining(c) and c != "-").replace("æ", "ae").replace("œ", "oe")
    if word and fold(word[0]) == fold(key):
        return word[0]
    return key


def gaffiot(directory):
    with gzip.open(directory / "gaffiot.json.gz", "rt", encoding="utf-8") as source:
        for row in json.load(source):
            raw = row["latin_raw"].strip()
            number = re.match(r"^(\d+)\s+", raw)
            key = raw[number.end():] if number else raw
            opening = re.sub(r"^\d+\s+", "", row["latin"])
            head = latin_spelling(key, opening)
            body = '<h3 lang="la">' + gaffiot_markup(row["latin"]) + "</h3>" + gaffiot_markup(row["french"])
            yield [head, [key] if key != head else [], number[1] if number else ""], {
                "head": head, "html": body, "originalId": str(row["id"])
            }
