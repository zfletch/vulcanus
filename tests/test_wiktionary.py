"""Regressions for the actual Latin Wiktionary edition and its refresh."""
from collections import Counter
import csv
import gzip
import json
import re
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
                cls.totals["ipa"] += bool(item["ipa"])
                cls.totals["alternatives"] += bool(item.get("alternatives"))
                if item["tables"]:
                    cls.totals[item["table_section"]] += 1
                cls.kept.update(item["ids"])
                if item["title"] in {"amo", "rosa", "memini", "loquor", "ego", "sum", "bonus", "properantia",
                                     "coeliger", "radium", "abstractivus", "Memphis", "amare", "melior",
                                     "canis", "Canis", "-ier", "Reconstruction:Latin/superanus"}:
                    cls.examples[item["title"], item["pos"]] = wiktionary.article(item)[1]

    def test_selection_and_table_coverage(self):
        self.assertEqual(self.totals, dict(senses=87573, etymologies=48312, trees=15087, inflected=54682,
                                           tables=54770, ipa=39910, alternatives=7602, Declension=48234,
                                           Conjugation=6447, Inflection=1))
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
            label = "Conjugation" if key[1] == "verb" else "Declension"
            self.assertIn(f"<summary>{label}</summary>", html)
            for feature in features:
                self.assertIn(feature, html)
        visible = search_data.visible("wikt", self.examples["amo", "verb"])
        self.assertIn("Proto-Italic", self.examples["amo", "verb"]["html"])
        self.assertNotIn("Proto-Italic", visible)
        self.assertNotIn("amābāmus", visible)

    def test_etymologies_and_explicit_source_corrections(self):
        bonus = self.examples["bonus", "adj"]["html"]
        self.assertIn("Inherited from Old Latin duonus", bonus)
        self.assertIn("Etymology tree", bonus)
        self.assertIn("*dewh₂- <sup>der.?</sup>", bonus)
        adj = self.examples["abstractivus", "adj"]
        self.assertIn("From abstractus + -īvus.", adj["html"])
        self.assertNotIn("From abstractus + -īvus.", search_data.visible("wikt", adj))
        self.assertNotIn("plural of", self.examples["properantia", "noun"]["html"])
        self.assertIn("caeliger", self.examples["coeliger", "adj"]["html"])
        for example in self.examples.values():
            self.assertNotRegex(example["html"], r"\[\[|\{\{|<script|<iframe")
            self.assertTrue(example["url"].endswith("#Latin"))

    def test_sections_follow_the_record_and_never_change_search_text(self):
        dog = self.examples["canis", "noun"]
        self.assertEqual(re.findall(r"<summary>(.*?)</summary>", dog["html"]), [
            "Alternative forms", "Pronunciation", "Etymology", "Declension",
            "Synonyms", "Derived terms", "Descendants"])
        self.assertIn("Classical Latin [ˈka.nɪs]", dog["html"])
        self.assertIn("modern Italianate Ecclesiastical [ˈkaː.nis]", dog["html"])
        self.assertIn("6. canīcula", dog["html"])
        self.assertIn("Sardinian<ul><li>Campidanese", dog["html"])
        visible = search_data.visible("wikt", dog)
        self.assertIn("a dog, a hound", visible)
        for text in ["Alternative forms", "canēs", "Proto-Indo-European", "Classical Latin",
                     "canīcula", "canārius", "Sardinian"]:
            self.assertIn(text, dog["html"])
            self.assertNotIn(text, visible)
        self.assertEqual(re.findall(r"<summary>(.*?)</summary>", self.examples["Canis", "name"]["html"]),
                         ["Pronunciation", "Declension"])
        self.assertNotIn("<details", self.examples["-ier", "suffix"]["html"])
        self.assertIn("<summary>Declension", self.examples["amo", "noun"]["html"])
        self.assertIn("<summary>Inflection", self.examples["Reconstruction:Latin/superanus", "adj"]["html"])
        for article in self.examples.values():
            self.assertNotIn("<details open", article["html"])
            self.assertEqual(article["html"].count("<details>"), article["html"].count("</details>"))
            self.assertNotIn("</summary></details>", article["html"])

    def test_section_sources_and_escaping(self):
        source = {"forms": [{"form": "foo", "tags": ["alternative", "Old-Latin"]},
                            {"form": "bar", "source": "conjugation", "tags": ["alternative"]}],
                  "inflection_templates": [{"name": "la-ndecl"}],
                  "synonyms": [{"word": "<script>", "_dis1": "0 100"}],
                  "descendants": [{"lang": "Empty"}, {"lang": "A", "word": "<b>"}]}
        record = edition.sections(source, [{}, {"synonyms": [{"word": "two"}]}], ["table"])
        self.assertEqual(record["alternatives"], ["foo (Old Latin)"])
        self.assertEqual(record["table_section"], "Declension")
        self.assertEqual(record["relations"]["Synonyms"], [[0, ["<script>"]], [2, ["two"]]])
        self.assertEqual(record["descendants"], [["A", "<b>", []]])
        markup = "".join(wiktionary.sections(dict(record, tables=[], ipa=[("", "<img>")], etymology="")))
        self.assertNotRegex(markup, r"<script>|<img>|<b>")
        self.assertIn("&lt;script&gt;", markup)
        self.assertEqual(wiktionary.term_list(["via negativa ([[New Latin]])"]), "via negativa (New Latin)")
        self.assertEqual(edition.table_section({"forms": source["forms"]}), "Conjugation")

    def test_wiki_markup_does_not_become_active_content(self):
        table = tables.render('{| class="bad"\n|-\n! case\n| colspan="2" onclick="bad()" | '
                              '[[rosa|rosa]] <i onclick="bad()">a</i><script>x</script> &lt;img&gt;\n|}')
        self.assertIn('<td colspan="2">rosa <i>a</i>x &lt;img&gt;</td>', table)
        self.assertNotRegex(table, r"<script|onclick|<img|bad")
        with self.assertRaises(ValueError):
            tables.render("{{la-ndecl|rosa<1>}}")


class CompanionEditionTests(unittest.TestCase):
    def test_first_class_source_data_and_safe_disclosures(self):
        import wiktionary_greek_sanskrit as refresh
        decisions = refresh.decisions()
        self.assertEqual(Counter(decisions.values()), {True: 169, False: 109})
        for code, size, senses, grids, etym in (
                ("wiktgrc", 22701, 41096, 36306, 18895), ("wiktsa", 13025, 28953, 16360, 11130)):
            lang, fragment, filename = wiktionary.EDITIONS[code]
            totals = Counter()
            ids = set()
            with gzip.open(edition.SOURCE / filename) as stream:
                for item in map(json.loads, stream):
                    ids.update(item["ids"])
                    totals["size"] += 1
                    totals["senses"] += len(item["ids"])
                    row, article = wiktionary.article(item, lang, fragment)
                    html = article["html"]
                    totals["grids"] += html.count("<table>")
                    totals["etym"] += html.count("<summary>Etymology</summary>")
                    labels = re.findall(r"<details><summary>(.*?)</summary>", html)
                    self.assertEqual(len(set(labels)), html.count("<details"))
                    self.assertEqual(len(labels), html.count("</details>"))
                    self.assertIn("</ol>", html.partition("<details>")[0])
                    self.assertTrue(article["url"].endswith("#" + fragment))
                    self.assertEqual(row[0], article["head"])
                    self.assertEqual(len(set(item["tables"])), len(item["tables"]))
                    self.assertNotRegex(html, r"\[\[|\]\]|\{\{|Template:|Module:|Category:|<script|</summary></details>")
                    if item["title"].startswith("Reconstruction:"):
                        self.assertTrue(row[0].startswith("*"))
                        self.assertIn("Reconstruction", article["section"])
            self.assertEqual(totals, dict(size=size, senses=senses, grids=grids, etym=etym))
            for sense, keep in decisions.items():
                if "-" + lang + "-" in sense:
                    self.assertEqual(sense in ids, keep, sense)

    def test_scripts_notes_nested_calls_and_inflection_filter(self):
        import wiktionary_greek_sanskrit as refresh
        row = {"word": "देव", "inflection_templates": [
            {"name": name, "args": {}} for name in ("sa-decl-adj-mfn", "sa-decl-noun-m",
                                                     "sa-decl-noun-f", "sa-decl-noun-n")]}
        self.assertEqual(len(refresh.calls(row)), 3)
        self.assertFalse(refresh.lexical({"head_templates": [{"name": "sa-head", "args": {"1": "nounf"}}]}, {}))
        self.assertFalse(refresh.lexical({}, {"tags": ["form-of", "aorist"]}))
        self.assertTrue(refresh.lexical({}, {"tags": ["form-of", "diminutive"]}))
        markup = ('{|\n|+ class="title" | Forms\n|-\n! plural\n| <span class="Deva" lang="sa">अग्नयः</span>'
                  '<br/><span lang="sa-Latn">agnayaḥ</span>\n|-\n! Notes:\n| colspan="13" | \n* Vedic\n|}')
        table = tables.render(markup)
        self.assertIn("<caption>Forms</caption>", table)
        self.assertIn('data-deva="अग्नयः">agnayaḥ</span>', table)
        self.assertIn('</table></div><p class="table-notes">* Vedic</p>', table)
        self.assertNotIn('colspan="13"', table)
