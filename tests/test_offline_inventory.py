import hashlib
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import offline_data


class OfflineInventoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((ROOT / "app/data/offline-v2.json").read_text())

    def test_each_edition_covers_its_index_and_every_referenced_block(self):
        editions = self.manifest["editions"]
        self.assertEqual(set(editions), {"ls", "elem", "gaff", "wikt", "wiktgrc", "wiktsa", "ra", "sh", "si", "lsj", "middle",
                                        "aut", "cun", "ubs", "bailly", "wood", "wiki",
                                        "mw", "ap90", "md", "bop", "gra", "ae", "mwe"})
        for edition, rows in editions.items():
            with self.subTest(edition=edition):
                index = ROOT / "app/data" / edition / "index.js"
                catalog = offline_data.script_data(index)
                blocks = catalog["blocks"] + catalog["search"]["files"]
                expected = {index, *(index.parent / (name + ".js") for name in blocks)}
                if edition in ("mw", "ap90", "md", "bop", "gra", "wiktsa"):
                    forms = ROOT / "app/data/heritage/forms.js"
                    expected.add(forms)
                    expected.update(forms.parent / (name + ".js") for name in offline_data.script_data(forms)["blocks"])
                if edition == "aut":
                    expected.add(ROOT / offline_data.FACSIMILE)
                self.assertEqual({ROOT / row[0] for row in rows}, expected)

    def test_already_installed_workers_can_verify_the_new_release_without_new_installs_loading_legacy_models(self):
        compatible = json.loads((ROOT / "app/data/offline.json").read_text())
        self.assertEqual(compatible["release"], self.manifest["release"])
        self.assertEqual(compatible["editions"], self.manifest["editions"])
        shared = {row[0] for row in self.manifest["shared"]}
        extra = [row for row in compatible["shared"] if row[0] not in shared]
        self.assertEqual({row[0] for row in extra}, {"app/data/models/"+n+".js" for n in offline_data.MIGRATION_MODELS})
        for name,size,digest in extra:
            data = (ROOT / name).read_bytes()
            self.assertEqual((len(data), hashlib.sha256(data).hexdigest()), (size,digest))

    def test_shared_shell_models_sources_and_actual_byte_sizes(self):
        release = json.loads((ROOT / "app/release.json").read_text())
        self.assertEqual(self.manifest["release"], release["version"])
        shared = self.manifest["shared"]
        self.assertNotIn("upstream", self.manifest)
        self.assertNotIn("app/data/morpheus/stemlib.bin", [row[0] for row in shared])
        stems = offline_data.script_data(ROOT / "app/data/morpheus/stems.js")
        self.assertEqual(set(stems), {"files", "gzip"})
        paths = {name for name, _, _ in shared}
        self.assertTrue({"index.html", "app/offline.js", "app/manifest.webmanifest", "offline-worker.js",
                         "app/data/morpheus/engine.js", "app/data/morpheus/stems.js",
                         "sources/smith-hall/RIGHTS.md", "sources/smith-hall/SOURCES.txt", "sources/smith-hall/LICENSE",
                         "sources/smith-hall/LICENSE.upstream", "sources/smith-hall/emendations.jsonl",
                         "app/sanskrit.js", "sources/heritage/LGPLLR.pdf",
                         "sources/wiktionary/NOTICE.md", "sources/cologne/NOTICE.md", "sources/heritage/NOTICE.md"} <= paths)
        self.assertFalse(any("/data/heritage/" in name for name in paths))
        self.assertTrue(all("app/data/models/" + n + ".js" in paths for n in offline_data.MODEL_NAMES))
        fonts = list((ROOT / "app/fonts").rglob("*.woff2"))
        self.assertEqual(len(fonts), 7)
        for font in fonts:
            self.assertIn(font.relative_to(ROOT).as_posix(), paths)
            self.assertIn((font.parent / "OFL.txt").relative_to(ROOT).as_posix(), paths)
        self.assertFalse(any(name.endswith("/index.js") for name in paths))
        for name, size, digest in shared + [row for rows in self.manifest["editions"].values() for row in rows]:
            data = (ROOT / name).read_bytes()
            self.assertEqual((len(data), hashlib.sha256(data).hexdigest()), (size,digest), name)
