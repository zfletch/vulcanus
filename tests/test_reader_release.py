import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from reader_release import stamp


class ReaderReleaseTests(unittest.TestCase):
    def test_build_is_repeatable_and_detects_reader_dictionary_and_model_edits(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            files = {
                "index.html": '<meta name="vulcanus-release" content="development"><script src="app/main.js"></script>',
                "app/manifest.webmanifest": '{"icons":[{"src":"icons/192.png"}]}',
                "app/icons/192.png": "icon",
                "app/main.js": "reader",
                "app/data/ls/index.js": "catalog with content-addressed blocks",
                "app/data/models/quantity.js": "model",
                "app/data/morpheus/engine.js": "engine",
            }
            for name, value in files.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(value)
            previous = stamp(root)
            self.assertEqual(stamp(root), previous)
            for name in files:
                path = root / name
                path.write_bytes(path.read_bytes() + b" ")
                current = stamp(root)
                self.assertNotEqual(previous, current, name)
                self.assertIn(f'app/main.js?v={current}', (root / "index.html").read_text())
                self.assertEqual({"version": current}, json.loads((root / "app/release.json").read_text()))
                self.assertEqual(stamp(root), current)
                previous = current

    def test_shipped_home_screen_metadata_and_icons(self):
        manifest = json.loads((ROOT / "app/manifest.webmanifest").read_text())
        self.assertEqual(manifest["display"], "standalone")
        self.assertEqual((manifest["id"], manifest["scope"], manifest["start_url"]), ("../", "../", "../"))
        html = (ROOT / "index.html").read_text()
        current = json.loads((ROOT / "app/release.json").read_text())["version"]
        self.assertIn(f'<meta name="vulcanus-release" content="{current}">', html)
        self.assertIn('rel="apple-touch-icon"', html)
        self.assertIn("app/icons/180.png", html)
        self.assertEqual({icon["sizes"] for icon in manifest["icons"]}, {"192x192", "512x512"})
        for size in (180, 192, 512):
            image = (ROOT / f"app/icons/{size}.png").read_bytes()
            self.assertEqual(image[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(struct.unpack(">II", image[16:24]), (size, size))
