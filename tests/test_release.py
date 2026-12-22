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
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from serve import LexiconHandler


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
                  "cun": 9852, "ubs": 5507, "wiki": 1430,
                  "mw": 204321, "ap90": 34882, "md": 20749, "ae": 11359, "mwe": 32378}
        for code, count in counts.items():
            with self.subTest(code=code):
                index = asset(code + "/index")
                self.assertEqual(len(index["rows"]), count)
                at = 0
                for block in index["blocks"]:
                    payload = (ROOT / "app/data" / code / (block + ".js")).read_bytes()
                    raw = payload.removeprefix(b"document.currentScript.lexiconData=")[:-2]
                    self.assertEqual(hashlib.sha256(raw).hexdigest()[:20], block)
                    rows = json.loads(raw)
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

    def test_smith_hall_working_edition(self):
        directory = ROOT / "sources" / "smith-hall"
        with ZipFile(directory / "vulcanus-staging.zip") as package:
            manifest = json.loads(package.read("manifest.json"))
            self.assertEqual(manifest["canonicalJSONLSHA256"],
                             "12357b4b6e3033df3c252b60a30187d04a82c0588fed6f2d830d29a62df03756")
            self.assertEqual(package.read("provisional-fragments.jsonl"), b"")
            index = asset("sh/index")
            self.assertEqual(len(index["blocks"]), 151)
            self.assertEqual(len(index["rows"]), manifest["articles"])
            self.assertEqual(len(index["blocks"]), manifest["blocks"])
            edition_index = json.loads(package.read("app/data/sh/index.js").decode().removeprefix("document.currentScript.lexiconData=")[:-2])
            self.assertEqual({key:index[key] for key in edition_index}, edition_index)
            for name in index["blocks"]:
                path = f"app/data/sh/{name}.js"
                self.assertEqual((ROOT / path).read_bytes(), package.read(path), path)
            for notice in ("RIGHTS.md", "LICENSE.upstream", "SOURCES.txt"):
                self.assertEqual((directory / notice).read_bytes(), package.read(notice))
        rows = articles("sh")
        self.assertEqual(len({r["originalId"] for r in rows}), len(rows))
        annotated = [row for row in rows if row["uncertainties"]]
        self.assertEqual(len(annotated), 45)
        self.assertEqual(sum(len(row["uncertainties"]) for row in annotated), 48)
        for row in annotated:
            apparatus = row["apparatusHtml"]
            self.assertIn('aria-label="Editorial uncertainties"', apparatus, row["originalId"])
            self.assertEqual(apparatus.count("<li id="), len(row["uncertainties"]), row["originalId"])
            self.assertTrue(row["html"].endswith(apparatus), row["originalId"])
        for row in rows:
            self.assertFalse(row.get("provisionalFragmentIds"), row["originalId"])
            self.assertNotIn("sh-provisional-fragment", row["html"], row["originalId"])
        self.assertIn("terrae mōtus", next(r["html"] for r in rows if r["head"] == "earthquake"))

    def test_smith_hall_restored_printed_entries(self):
        rows = articles("sh")
        definition, cross_reference = [r for r in rows if r["head"] == "good-for-nothing"]
        self.assertEqual((definition["sourcePage"], cross_reference["sourcePage"]), (345, 346))
        text = VisibleText.extract(definition["html"])
        for reading in ("nēquam", "nihil hominis esse", "amicos habet meras nugas"):
            self.assertIn(reading, text)
        self.assertIn("v. supr. (post GOOD, adj.)", VisibleText.extract(cross_reference["html"]))
        self.assertIn('href="?lang=en&amp;q=good"', cross_reference["html"])

        throw_back, = [r for r in rows if r["head"] == "throw back"]
        self.assertEqual((throw_back["role"], throw_back["sourcePage"]), ("subentry", 859))
        text = VisibleText.extract(throw_back["html"])
        self.assertIn("rejĭcio", text)
        self.assertIn("supinum caput", text)

        yield_entry, = [r for r in rows if r["head"] == "yield"]
        self.assertIn("părio, pĕpĕri, partum, 3", VisibleText.extract(yield_entry["html"]))

    def test_smith_hall_grant_verb_and_noun(self):
        rows = articles("sh")
        grant_verb, grant_noun = [row["html"] for row in rows if row["head"].lower() == "grant"]
        self.assertIn("(<i>v.</i>)",grant_verb)
        self.assertIn("(<i>subs.</i>)",grant_noun)
        section_i = re.search(r'<div class="sense level-2"[^>]*><b class="sense-label">I\.</b>(.*?)(?=<div class="sense level-2"|$)', grant_verb, re.S)
        self.assertIsNotNone(section_i)
        self.assertRegex(section_i[1],r'<b class="sense-label">6\.</b>[^<]*<i>by nature</i>')

    def test_smith_hall_recovered_roman_senses(self):
        # The former II and IV records contain parts of these printed entries.
        by_head = {}
        for row in articles("sh"):
            if row["head"].lower() in {"butcher", "butt", "case"}:
                by_head.setdefault(row["head"].lower(), []).append(VisibleText.extract(row["html"]))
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
        for source in sorted((ROOT / "sources/lsj").glob("greatscott*.xml")):
            for entry in ET.parse(source).iter("div2"):
                if "key" in entry.attrib:
                    original.append((entry.get("orig_id"), entry.attrib["key"]))
        self.assertEqual(len(rows), 117185)
        self.assertEqual([(r["originalId"],r["key"]) for r in rows],original)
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
