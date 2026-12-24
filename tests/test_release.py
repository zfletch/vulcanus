"""Check the shipped reader data against the publisher files and exercise its HTTP handler."""
from collections import Counter
import functools
import hashlib
from contextlib import contextmanager
import http.client
from html.parser import HTMLParser
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path
import socket
import sys
import threading
import unittest
from urllib.parse import parse_qs, unquote, urlsplit
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from serve import LexiconHandler
from search_data import asset as article_block
from sanskrit import iast


def asset(path):
    data = (ROOT / "app" / "data" / f"{path}.js").read_text()
    prefix = "document.currentScript.lexiconData="
    assert data.startswith(prefix) and data.endswith(";\n")
    return json.loads(data[len(prefix):-2])


class VisibleText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.chunks = []

    def handle_data(self, data):
        self.chunks.append(data)

    @classmethod
    def extract(cls, markup):
        parser = cls()
        parser.feed(markup)
        parser.close()
        return "".join(parser.chunks)


def articles(code):
    index = asset(code + "/index")
    rows = []
    for name in index["blocks"]:
        rows.extend(asset(code + "/" + name))
    assert [r["head"] for r in rows] == [r[0] for r in index["rows"]]
    return rows


class ReleaseTests(unittest.TestCase):
    def test_added_dictionaries_have_complete_content_addressed_blocks(self):
        counts = {"bailly": 110646, "gaff": 72163, "middle": 36490, "elem": 17582,
                  "wikt": 59821, "wiktgrc": 22701, "wiktsa": 13025, "cun": 9852, "ubs": 5507, "wiki": 1430,
                  "mw": 204321, "ap90": 34882, "md": 20749, "bop": 8961, "gra": 12785,
                  "ae": 11359, "mwe": 32378}
        for code, count in counts.items():
            with self.subTest(code=code):
                index = asset(code + "/index")
                self.assertEqual(len(index["rows"]), count)
                at = 0
                for block in index["blocks"]:
                    payload = (ROOT / "app/data" / code / (block + ".js")).read_bytes()
                    raw = payload.removeprefix(b"document.currentScript.lexiconData=")[:-2]
                    self.assertEqual(hashlib.sha256(raw).hexdigest()[:20], block)
                    rows = article_block(ROOT / "app/data" / code / (block + ".js"))
                    self.assertEqual([r["head"] for r in rows], [r[0] for r in index["rows"][at:at+len(rows)]])
                    self.assertTrue(all(r["head"] and r["html"] for r in rows))
                    at += len(rows)
                self.assertEqual(at, count)

    def test_cologne_preserves_printed_page_references_and_source_ids(self):
        index = asset("mw/index")
        ordinal = index["refs"].index("id-100518")
        block, offset = divmod(ordinal, index["size"])
        entry = asset("mw/" + index["blocks"][block])[offset]
        self.assertEqual((entry["head"], entry["originalId"]), ("dharma", "100518"))
        self.assertEqual(" ".join(VisibleText.extract(entry["html"]).split()), "dharma See p. 510, col. 3.")
        with ZipFile(ROOT / "sources/cologne/mwxml.zip") as archive:
            xml = archive.read("xml/mw.xml")
        references = re.findall(rb"<pcol>([^<]+)</pcol>", xml)
        self.assertEqual(len(references), 1565)
        found = Counter()
        for row in articles("mw"):
            if "col." in row["html"]:
                found.update(re.findall(r"(?:p\. )?\d+, col\. \d+", VisibleText.extract(row["html"])))
        self.assertFalse(Counter(ref.decode() for ref in references) - found)

    def test_bopp_and_grassmann_complete_readings(self):
        for code, divisions, notes in [("bop", 1942, 59), ("gra", 46316, 3)]:
            with self.subTest(code=code):
                with ZipFile(ROOT / "sources/cologne" / (code + "xml.zip")) as archive:
                    original = ET.fromstring(archive.read("xml/" + code + ".xml"))
                rows = articles(code)
                self.assertEqual(len(original), len(rows))
                self.assertEqual(sum(a["html"].count("<div>") for a in rows), divisions + notes)
                for source, row in zip(original, rows):
                    self.assertEqual(row["originalId"], source.findtext("tail/L"))
                    self.assertEqual(row["head"], iast(source.findtext("h/key1")))
                    self.assertEqual(row["page"], source.findtext("tail/pc"))
                    # Compare all printed text, independently of the reader's markup.
                    # The correction tags' tails belong to the following text.
                    body = source.find("body")
                    for old in body.iter("old"):
                        old.text = None
                        old[:] = []
                    for span in body.iter("s"):
                        span.text = iast(span.text or "")
                        for child in span:
                            child.tail = iast(child.tail or "")
                    expected = re.sub(r"\[Page[^\]]+\]", "", "".join(body.itertext()))
                    if code == "gra":
                        expected = expected.replace("{", "").replace("}", "")
                    actual = VisibleText.extract(row["html"])
                    self.assertEqual("".join(actual.split()), "".join(expected.split()), row["originalId"])
                if code == "bop":
                    self.assertEqual(sum(r["html"].count("<sup>") for r in rows), 59)
                else:
                    self.assertEqual(Counter(r["section"] for r in rows if "section" in r),
                                     {"Correction": 289, "Deletion": 104, "Addition": 704})

    def test_cunliffe_printed_text_and_facsimiles(self):
        with ZipFile(ROOT / "sources/cunliffe/open-greek.zip") as package:
            original = (json.loads(line) for name in sorted(package.namelist()) if name.startswith("entries/")
                        for line in package.read(name).splitlines())
            rows = articles("cun")
            for row, source in zip(rows, original):
                lexical = row["html"].partition("<details>")[0]
                self.assertEqual(VisibleText.extract(lexical), source["text"], source["id"])
                self.assertEqual(row["originalId"], source["id"])
                self.assertTrue(row["url"].startswith("https://archive.org/details/mdp.39015005687283/page/"))
            self.assertIsNone(next(original, None))

    def test_wikimedia_glossary_and_ubs_references(self):
        wiki = {r["head"]: r for r in articles("wiki")}
        self.assertNotIn("Useful external links", wiki)
        self.assertIn("Ὑδρογόνον", wiki["Hydrogen"]["html"])
        self.assertIn("<dt>Atticist Greek</dt><dd>Ἀκεραίωσις, Ὁλοκλήρωσις</dd>", wiki["Integration"]["html"])
        self.assertIn("χίλιο-", wiki["kilo-"]["html"])
        self.assertIn("Association", wiki["Union"]["html"])
        ubs = articles("ubs")
        self.assertFalse(any("&lt;SDBG:" in r["html"] for r in ubs))
        self.assertTrue(any("Matthew 1:1" in r["html"] for r in ubs))
        self.assertTrue(any('entry=ubs-' in r["html"] for r in ubs))

    def test_chicago(self):
        index = asset("ls/index")
        rows = articles("ls")
        self.assertEqual(len(rows), 51674)
        self.assertEqual(sum(r["html"].count('data-sense="') for r in rows), 94982)
        self.assertGreater(len(index["subentries"]), 3000)
        for ordinal, sense, _ in index["subentries"]:
            self.assertIn(f'data-sense="{sense}"', rows[ordinal]["html"])
        malo = next(r for r in rows if r["originalId"] == "n27761")
        self.assertEqual(malo["head"], "mālo")
        self.assertIn("mālui, malle", VisibleText.extract(malo["html"]))

    def test_walsh_verbatim(self):
        rows = articles("ra")
        expected = []
        for name in ("riddle-arnold.tsv", "riddle-arnold-proper-names.tsv"):
            text = (ROOT / "sources" / "riddle-arnold" / name).read_text()
            expected.extend(tuple(line.split("\t")) for line in text.splitlines())
        self.assertEqual([(r["head"],r["text"]) for r in rows], expected)
        self.assertEqual(len(rows), 23977 + 8455)
        river = next(r["text"] for r in rows if r["head"] == "RIVER")
        for word in ("flumen", "fluvius", "amnis", "Caes., B.G., 1, 12", "Cic., Div., 1, 19, 38"):
            self.assertIn(word,river)

    def test_smith_hall_transcription(self):
        directory = ROOT / "sources" / "smith-hall"
        package = directory / "Smith-Hall-1871.zip"
        self.assertEqual(hashlib.sha256(package.read_bytes()).hexdigest(),
                         "930d76a87881b8e87fca0721734c02704b637b6199573a72696c4227ab8a43a0")
        with ZipFile(package) as archive:
            for name in ["RIGHTS.md", "LICENSE", "LICENSE.upstream", "emendations.jsonl"]:
                self.assertEqual((directory / name).read_bytes(), archive.read(name))
            for line in archive.read("SHA256SUMS").decode().splitlines():
                digest, name = line.split()
                self.assertEqual(hashlib.sha256(archive.read(name)).hexdigest(), digest, name)
            self.assertEqual(hashlib.sha256(archive.read("book.jsonl")).hexdigest(),
                             "4a5101b07251e46ddf21b534e47407efd01084aca2e46018434d2b6ee2b87a1a")
            index = asset("sh/index")
            rows = articles("sh")
            self.assertEqual((len(rows), len(index["blocks"]), index["properStart"]), (37316, 195, 28865))
            ids = {row["originalId"] for row in rows}
            self.assertEqual(len(ids), len(rows))
            self.assertEqual(Counter(row["role"] for row in rows),
                             {"article": 27123, "subentry": 1742, "proper_name": 8451})
            total = unique = multiple = 0
            lexical = (r for r in map(json.loads, archive.open("book.jsonl"))
                       if r["role"] in {"article", "subentry", "proper_name"})
            for i, original in enumerate(lexical):
                row = rows[i]
                native = original["id"]
                self.assertEqual(row["originalId"], native)
                self.assertEqual(index["refs"][i], "id-" + native)
                self.assertEqual(index["rows"][i], [original["headword"], original["aliases"]], native)
                self.assertEqual(row.get("parentId"), original.get("parent_id"), native)
                self.assertEqual(row["sourcePage"], original["page"], native)
                self.assertTrue(row["url"].endswith(f'/page/n{original["pdf_page"] - 1}/mode/1up'), native)
                # Ignore only layout whitespace. Never normalize quantity marks, spelling or punctuation.
                printed = ET.fromstring("<article>" + row["html"].replace("<br>", "<br/>") + "</article>")
                self.assertEqual("".join("".join(printed.itertext()).split()), "".join(original["text"].split()), native)
                refs = [s for s in original.get("spans", []) if s["kind"] == "cross_reference"]
                total += len(refs)
                direct = [s["target_id"] for s in refs if "target_id" in s]
                links = [parse_qs(urlsplit(a.get("href")).query) for a in printed.iter("a")]
                self.assertTrue(all(link["lang"] == ["en"] and link["q"] for link in links))
                self.assertEqual([link["entry"][0] for link in links if "entry" in link],
                                 ["sh:id-" + target for target in direct], native)
                self.assertTrue(set(direct) <= ids)
                unique += len(direct)
                multiple += len(links) - len(direct)
            self.assertEqual(i + 1, len(rows))
            self.assertEqual((total, unique, multiple, total - unique - multiple), (42046, 41686, 53, 307))
            notes = list(map(json.loads, archive.open("emendations.jsonl")))
        annotated = {row["originalId"]: row["apparatusHtml"] for row in rows if "apparatusHtml" in row}
        self.assertEqual((len(annotated), len(notes)), (273, 288))
        self.assertEqual({key: value.count("<li>") for key, value in annotated.items()},
                         Counter(n["id"] for n in notes))
        for note in notes:
            text = VisibleText.extract(annotated[note["id"]])
            for field in ("before", "after", "reason", "basis"):
                self.assertIn(VisibleText.extract(note[field]), text, note["id"])
        self.assertIn("terrae mōtus", next(r["html"] for r in rows if r["head"] == "earthquake"))

    def test_smith_hall_restored_printed_entries(self):
        rows = articles("sh")
        definition, cross_reference = [r for r in rows if r["head"] == "good-for-nothing"]
        self.assertEqual((definition["sourcePage"], cross_reference["sourcePage"]), (345, 346))
        text = VisibleText.extract(definition["html"])
        for reading in ("nēquam", "nihil hominis esse", "amicos habet meras nugas"):
            self.assertIn(reading, text)
        self.assertIn("v. supr. (post GOOD, adj.)", VisibleText.extract(cross_reference["html"]))
        self.assertIn('q=good+%28adj.%29&amp;entry=sh%3Aid-sh1871-013204', cross_reference["html"])
        self.assertIn('entry=sh%3Aid-sh1871-001610-d001', cross_reference["html"])

        throw_back, = [r for r in rows if r["head"] == "throw back"]
        self.assertEqual((throw_back["role"], throw_back["sourcePage"]), ("subentry", 859))
        text = VisibleText.extract(throw_back["html"])
        self.assertIn("rejĭcio", text)
        self.assertIn("supinum caput", text)

        yield_entry, = [r for r in rows if r["head"] == "yield"]
        self.assertIn("părio, pĕpĕri, partum, 3", VisibleText.extract(yield_entry["html"]))

    def test_smith_hall_grant_verb_and_noun(self):
        rows = articles("sh")
        grant_verb, grant_noun = [row["html"] for row in rows if row["head"] in ("grant (v.)", "grant (subs.)")]
        self.assertIn("(<i>v.</i>)",grant_verb)
        self.assertIn("(<i>subs.</i>)",grant_noun)
        section_i = re.search(r'<div class="sense level-2"[^>]*><b class="sense-label">I\.</b>(.*?)(?=<div class="sense level-2"|$)', grant_verb, re.S)
        self.assertIsNotNone(section_i)
        self.assertRegex(section_i[1],r'<b class="sense-label">6\.</b>[^<]*<i>by nature</i>')

    def test_smith_hall_recovered_roman_senses(self):
        # The former II and IV records contain parts of these printed entries.
        by_head = {}
        for row in articles("sh"):
            head = row["head"].split(" (")[0].lower()
            if head in {"butcher", "butt", "case"}:
                by_head.setdefault(head, []).append(VisibleText.extract(row["html"]))
        for head,reading in [("butcher","carnĭfex"), ("butcher","To murder cruelly"),
                             ("butt","A large cask"), ("case","State, condition, circumstances")]:
            self.assertTrue(any(reading in entry for entry in by_head[head]),(head,reading))

    def test_silva_verbatim_and_collisions(self):
        directory = ROOT / "sources" / "silva"
        rows = articles("si")
        published = json.JSONDecoder().raw_decode((directory / "silva-search.html")
                                                  .read_text().split("var documents=",1)[1])[0]
        labels = [r for r in published if r["url"].startswith("/latin/")]
        self.assertEqual(len(labels), 11339)
        self.assertCountEqual([r["head"] for r in rows], [r["title"] for r in labels])
        originals = {unquote(urlsplit(r["url"]).path):r for r in
                     (json.loads(line) for line in (directory / "entries.jsonl").read_text().splitlines())}
        index_by_label = {r["title"]:r for r in labels}
        self.assertEqual(len(originals), 11323)
        for r in rows:
            text = VisibleText.extract(r["html"])
            if "sharedUrl" in r:
                self.assertEqual(text, index_by_label[r["head"]]["text"])
                self.assertEqual(unquote(urlsplit(r["sharedUrl"]).path),
                                 unquote(index_by_label[r["head"]]["url"]))
            else:
                source = originals[unquote(urlsplit(r["url"]).path)]
                self.assertEqual(text, VisibleText.extract(source["html"]))
        self.assertEqual(sum("sharedUrl" in r for r in rows),16)
        computer = next(r for r in rows if r["head"]=="computer")
        text = VisibleText.extract(computer["html"])
        for phrase in ("computatrum","instrumentum computatorium","LRL","ordinatrum","Alb. I"):
            self.assertIn(phrase, text)
        self.assertLess(text.index("computatrum"), text.index("instrumentum computatorium"))
        self.assertLess(text.index("instrumentum computatorium"), text.index("ordinatrum"))

    def test_lsj_release(self):
        rows = articles("lsj")
        original = []
        breaks = []
        for source in sorted((ROOT / "sources/lsj").glob("greatscott*.xml")):
            for entry in ET.parse(source).iter():
                if entry.tag == "pb" and entry.get("n", "").isdecimal():
                    breaks.append((len(original), int(entry.attrib["n"])))
                elif entry.tag == "div2" and "key" in entry.attrib:
                    original.append((entry.get("orig_id"), entry.attrib["key"]))
        self.assertEqual(len(rows), 117185)
        self.assertEqual([(r["originalId"],r["key"]) for r in rows],original)
        index = asset("lsj/index")
        self.assertTrue(index["legacy"])
        ranges = index["pageRanges"]
        self.assertEqual((ranges[0], ranges[-1]), ([0, 61, 1], [117149, 117185, 2042]))
        self.assertEqual(len(ranges), 1961)
        self.assertEqual(sum(end - start for start, end, _ in ranges), 113810)
        counts = Counter(page for _, page in breaks)
        self.assertEqual({p for p, n in counts.items() if n > 1}, {888, 1122})
        boundaries = set(breaks)
        previous = 0
        for start, end, page in ranges:
            self.assertLessEqual(previous, start)
            self.assertLess(start, end)
            self.assertEqual(counts[page], 1)
            self.assertIn((start, page), boundaries)
            if end != len(rows):
                self.assertIn((end, page + 1), boundaries)
            previous = end

        logos = next(r for r in rows if r["key"] == "lo/gos")
        self.assertEqual(logos["head"], "λόγος")
        self.assertIn("speech", VisibleText.extract(logos["html"]))

    def test_homeric_articles_and_illustrations(self):
        rows = articles("aut")
        text = (ROOT / "sources/autenrieth/autenrieth.xml").read_text()
        ids = re.findall(r'<entryFree\s+id="([^"]+)"', text)
        self.assertEqual(len(ids),9824)
        self.assertEqual([r["originalId"] for r in rows],ids)
        figures = [(int(number),int(page)) for r in rows for page,number in re.findall(
            r'homericdictiona00aute\.pdf#page=(\d+)">Figure (\d+)</a>',r["html"])]
        self.assertEqual([n for n,_ in figures],list(range(1,131)))
        self.assertEqual([dict(figures)[n] for n in (1,64,130)],[38,178,313])
        with (ROOT / "sources/autenrieth/homericdictiona00aute.pdf").open("rb") as facsimile:
            self.assertTrue(facsimile.read(8).startswith(b"%PDF-"))
        menis = next(r for r in rows if r["key"]=="mh=nis")
        self.assertIn("wrath", VisibleText.extract(menis["html"]).lower())
        self.assertIn("μῆνις", VisibleText.extract(menis["html"]))

    def test_woodhouse_transcription(self):
        rows = articles("wood")
        source_rows = []
        remove_tags = re.compile(r"\{/?(?:i|b|corpus|grm|sup)\}|\[/?c(?: [^\]]+)?\]")
        for filename in ("woodhouse.txt", "woodhouse-proper.txt"):
            source = (ROOT / "sources/woodhouse" / filename).read_text()
            for record in re.split(r"(?m)^---[ \t]*\r?$",source):
                if record.strip():
                    head, *body = record.strip().splitlines()
                    source_rows.append((remove_tags.sub("",head), remove_tags.sub("","".join(body))))
        self.assertEqual(len(rows), 20448 + 1843)
        for row, original in zip(rows,source_rows):
            self.assertEqual((row["head"],VisibleText.extract(row["html"])),original,row["head"])
        self.assertEqual(len(rows),len(source_rows))

    def test_http(self):
        class QuietHandler(LexiconHandler):
            def log_message(self, *args):
                pass
        handler = functools.partial(QuietHandler, directory=str(ROOT))
        for path, status, phrase in [("/",200,b"Vulcanus"),("/?lang=la&q=malo",200,b"Latin and Sanskrit lexicon"),
                                      ("/?lang=sa&q=gam",200,b"From Sanskrit"),
                                      ("/app/data/heritage/forms.js",200,b"lexiconData"),
                                      ("/app/data/ls/index.js",200,b"lexiconData"),
                                      ("/scripts/morphology.js",200,b"LatinMorphology"),
                                      ("/sources/latmor/README",200,b"LatMor"),
                                      ("/scripts/serve.py",404,b"404"),("/app/../scripts/serve.py",404,b"404")]:
            with self.subTest(path=path), self._connection(handler) as client:
                client.sendall(f"GET {path} HTTP/1.0\r\nHost: localhost\r\n\r\n".encode())
                response = http.client.HTTPResponse(client)
                response.begin()
                self.assertEqual(response.status, status)
                self.assertIn(phrase,response.read())
                response.close()

        with self._connection(handler) as client:
            client.settimeout(5)
            for path in ("/app/main.js", "/app/style.css"):
                client.sendall(f"GET {path} HTTP/1.1\r\nHost: localhost\r\n\r\n".encode())
                with http.client.HTTPResponse(client) as response:
                    response.begin()
                    self.assertEqual((response.version, response.status), (11, 200))
                    self.assertEqual(len(response.read()), int(response.getheader("Content-Length")))
                    modified = response.getheader("Last-Modified")
            client.sendall(f"GET /app/style.css HTTP/1.1\r\nHost: localhost\r\nIf-Modified-Since: {modified}\r\n\r\n".encode())
            with http.client.HTTPResponse(client) as response:
                response.begin()
                self.assertEqual((response.status, response.read()), (304, b""))

    @staticmethod
    @contextmanager
    def _connection(handler):
        client, server = socket.socketpair()

        def respond():
            with server:
                handler(server, ("127.0.0.1", 0), None)

        worker = threading.Thread(target=respond)
        worker.start()
        try:
            with client:
                yield client
        finally:
            worker.join(timeout=5)


if __name__ == "__main__":
    unittest.main()
