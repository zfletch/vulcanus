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
        cls.manifest = json.loads((ROOT / "app/data/offline.json").read_text())

    def test_each_edition_covers_its_index_and_every_referenced_block(self):
        editions = self.manifest["editions"]
        self.assertEqual(set(editions), {"ls", "elem", "gaff", "ra", "sh", "si", "lsj", "middle",
                                        "aut", "cun", "ubs", "bailly", "wood", "wiki"})
        for edition, rows in editions.items():
            with self.subTest(edition=edition):
                index = ROOT / "app/data" / edition / "index.js"
                blocks = offline_data.script_data(index)["blocks"]
                expected = {index, *(index.parent / (name + ".js") for name in blocks)}
                if edition == "aut":
                    expected.add(ROOT / offline_data.FACSIMILE)
                self.assertEqual({ROOT / row[0] for row in rows}, expected)

    def test_shared_shell_models_sources_and_actual_byte_sizes(self):
        release = json.loads((ROOT / "app/release.json").read_text())
        self.assertEqual(self.manifest["release"], release["version"])
        shared = self.manifest["shared"]
        paths = {name for name, _, _ in shared}
        self.assertTrue({"index.html", "app/offline.js", "app/manifest.webmanifest", "offline-worker.js",
                         "app/data/morpheus/engine.js", "app/data/morpheus/stems.js",
                         "sources/smith-hall/RIGHTS.md"} <= paths)
        self.assertTrue(all("app/data/models/" + n + ".js" in paths for n in offline_data.MODEL_NAMES))
        fonts = list((ROOT / "app/fonts").rglob("*.woff2"))
        self.assertEqual(len(fonts), 6)
        for font in fonts:
            self.assertIn(font.relative_to(ROOT).as_posix(), paths)
            self.assertIn((font.parent / "OFL.txt").relative_to(ROOT).as_posix(), paths)
        self.assertFalse(any(name.endswith("/index.js") for name in paths))
        for name, size, digest in shared + [row for rows in self.manifest["editions"].values() for row in rows]:
            data = (ROOT / name).read_bytes()
            self.assertEqual((len(data), hashlib.sha256(data).hexdigest()), (size,digest), name)
