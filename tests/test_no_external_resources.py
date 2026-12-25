"""Dictionary data may contain citations, never automatically fetched resources."""
import json
import gzip
import base64
from pathlib import Path
import re
import unittest
from html.parser import HTMLParser

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "document.currentScript.lexiconData="
CSS_NETWORK = re.compile(r"(?:url\s*\(\s*['\"]?|@import\s+['\"])(?:[a-z][a-z0-9+.-]*:|//)", re.I)
NETWORK = re.compile(r"(?:[a-z][a-z0-9+.-]*:|//)", re.I)
# Skip the expensive HTML parse for the vast majority of ordinary articles.
RESOURCE_MARKUP = re.compile(r"(?:<(?:script|style|iframe|object|embed|link|meta|base)\b|\b(?:src|srcset|poster|background|ping|style|data|xlink:href)\s*=|url\s*\(|@import)", re.I)


def outside(url):
    return bool(NETWORK.match(url.strip())) and not url.strip().lower().startswith(("data:", "blob:"))


class Resources(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.external = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if not value:
                continue
            if name in {"src", "poster", "background", "data", "xlink:href"} or (name == "href" and tag not in {"a", "area"}):
                if outside(value):
                    self.external.append((tag, name, value))
            elif name == "srcset":
                if any(outside(part.strip().split()[0]) for part in value.split(",") if part.strip()):
                    self.external.append((tag, name, value))
            elif name == "ping" or tag == "base" or (tag == "meta" and name == "http-equiv" and value.lower() == "refresh"):
                self.external.append((tag, name, value))
            elif name == "style" and CSS_NETWORK.search(value):
                self.external.append((tag, name, value))


def outside_resources(markup):
    parser = Resources()
    parser.feed(markup)
    parser.close()
    return parser.external


def asset(path):
    text = path.read_text()
    assert text.startswith(PREFIX) and text.endswith(";\n")
    value = json.loads(text[len(PREFIX):-2])
    return json.loads(gzip.decompress(base64.b64decode(value))) if isinstance(value, str) else value


class StandaloneResourceTests(unittest.TestCase):
    def test_remote_resources_are_distinct_from_outbound_citations(self):
        self.assertEqual(outside_resources('<a href="https://example.invalid">Source</a>'), [])
        for markup in [
            '<img src="https://example.invalid/a.png">',
            '<iframe src="//example.invalid">',
            '<img srcset="local.png 1x, https://example.invalid/a.png 2x">',
            '<link href="//example.invalid/style.css" rel="stylesheet">',
            '<object data="https://example.invalid/a.pdf">',
            '<div style="background:url(https://example.invalid/a.png)">',
        ]:
            self.assertTrue(outside_resources(markup), markup)

    def test_shell_and_all_dictionary_articles_have_no_automatic_external_resources(self):
        self.assertEqual(outside_resources((ROOT / "index.html").read_text()), [])
        self.assertIsNone(CSS_NETWORK.search((ROOT / "app/style.css").read_text()))
        for index in sorted((ROOT / "app/data").glob("*/index.js")):
            catalog = asset(index)
            for block in catalog["blocks"]:
                for row in asset(index.parent / (block + ".js")):
                    markup = row.get("html", "")
                    if RESOURCE_MARKUP.search(markup):
                        self.assertEqual(outside_resources(markup), [], (index.parent.name, row["head"]))
                        # A dictionary entry is inert markup. Do not let an uploaded
                        # stylesheet or script create additional requests indirectly.
                        self.assertIsNone(re.search(r"<(?:script|style|iframe|object|embed|link|base|meta)\b", markup, re.I),
                                          (index.parent.name, row["head"]))
