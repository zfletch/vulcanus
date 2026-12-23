"""Regressions for the actual Latin Wiktionary edition and its refresh."""
from collections import Counter
import csv
import gzip
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import search_data
import wiktionary
import wiktionary_import as edition
import wiktionary_tables as tables


class WiktionaryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.examples = {}
        cls.totals = Counter()
        cls.kept = set()
        with gzip.open(edition.SOURCE / "latin-20261001.jsonl.gz") as stream:
            for item in map(json.loads, stream):
                cls.totals["senses"] += len(item["glosses"])
                cls.totals["etymologies"] += bool(item["etymology"] or item.get("tree"))
                cls.totals["trees"] += bool(item.get("tree"))
                cls.totals["inflected"] += bool(item["tables"])
                cls.totals["tables"] += sum(t.count("<table>") for t in item["tables"])
                cls.kept.update(item["ids"])
                if item["title"] in {"amo", "rosa", "memini", "loquor", "ego", "sum", "bonus", "properantia",
                                     "coeliger", "radium", "abstractivus", "Memphis", "amare", "melior"}:
                    cls.examples[item["title"], item["pos"]] = wiktionary.article(item)[1]

    def test_selection_and_table_coverage(self):
        self.assertEqual(self.totals, dict(senses=87573, etymologies=48312, trees=15087, inflected=54682, tables=54770))
        with open(edition.SOURCE / "decisions.tsv", encoding="utf-8") as stream:
            decisions = list(csv.DictReader(stream, delimiter="\t"))
        self.assertEqual(Counter(row["action"] for row in decisions), dict(keep=141, omit=30))
        for row in decisions:
            self.assertEqual(row["sense_id"] in self.kept, row["action"] == "keep", row)
        self.assertIn("Scientific Latin", self.examples["radium", "noun"]["html"])
        self.assertEqual([pos for word, pos in self.examples if word == "radium"], ["noun"])
        self.assertIn("better", self.examples["melior", "adj"]["html"])
        self.assertEqual([pos for word, pos in self.examples if word == "amare"], ["adv"])

    def test_form_only_and_translated_senses(self):
        def sense(gloss):
            return {"id": "s", "tags": ["form-of", "comparative"], "form_of": [{"word": "bonus"}],
                    "glosses": [gloss]}
        self.assertFalse(edition.lexical({}, sense("comparative degree of bonus"), {}))
        self.assertTrue(edition.lexical({}, sense("comparative degree of bonus; better"), {}))
        self.assertFalse(edition.lexical({"head_templates": [{"name": "head", "args": {"2": "verb form"}}]},
                                         {"id": "s", "glosses": ["unmarked form"]}, {}))
        self.assertTrue(edition.lexical({}, {"id": "s", "tags": ["diminutive", "form-of"]}, {}))

    def test_paradigms_including_irregular_deponent_and_tagged_cells(self):
        for key, features in {
            ("amo", "verb"): ["amābāmus", "amāsse<sup>2</sup>", "sigmatic", "rare poetic", 'colspan="6"'],
            ("rosa", "noun"): ["rosārum", "<th>genitive</th>"],
            ("loquor", "verb"): ["deponent", "loquimur", "locūtus"],
            ("sum", "verb"): ["fuistī", "forem"], ("memini", "verb"): ["mementōte"],
            ("ego", "pron"): ["<th>genitive singular</th><td>meī</td>"],
        }.items():
            html = self.examples[key]["html"]
            self.assertIn("<summary>Inflection</summary>", html)
            for feature in features:
                self.assertIn(feature, html)
        visible = search_data.visible("wikt", self.examples["amo", "verb"])
        self.assertIn("Proto-Italic", visible)
        self.assertNotIn("amābāmus", visible)

    def test_etymologies_and_explicit_source_corrections(self):
        bonus = self.examples["bonus", "adj"]["html"]
        self.assertIn("Inherited from Old Latin duonus", bonus)
        self.assertIn("Etymology tree", bonus)
        self.assertIn("*dewh₂- <sup>der.?</sup>", bonus)
        self.assertIn("From abstractus + -īvus.", search_data.visible("wikt", self.examples["abstractivus", "adj"]))
        self.assertNotIn("plural of", self.examples["properantia", "noun"]["html"])
        self.assertIn("caeliger", self.examples["coeliger", "adj"]["html"])
        for example in self.examples.values():
            self.assertNotRegex(example["html"], r"\[\[|\{\{|<script|<iframe")
            self.assertTrue(example["url"].endswith("#Latin"))

    def test_wiki_markup_does_not_become_active_content(self):
        table = tables.render('{| class="bad"\n|-\n! case\n| colspan="2" onclick="bad()" | '
                              '[[rosa|rosa]] <i onclick="bad()">a</i><script>x</script> &lt;img&gt;\n|}')
        self.assertIn('<td colspan="2">rosa <i>a</i>x &lt;img&gt;</td>', table)
        self.assertNotRegex(table, r"<script|onclick|<img|bad")
        with self.assertRaises(ValueError):
            tables.render("{{la-ndecl|rosa<1>}}")
