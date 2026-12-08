import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from reader_release import reader_html, stamp


class ReaderReleaseTests(unittest.TestCase):
    def test_build_is_repeatable_and_detects_reader_dictionary_and_model_edits(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            files = {
                "templates/index.html": '<meta name="vulcanus-release" content="development"><script src="app/main.js"></script>'
                                        '<link href="app/style.css"><footer>Version {{git_revision}}</footer>',
                "app/style.css": '@font-face { src: url("fonts/sample/Face.woff2"); }',
                "app/fonts/sample/Face.woff2": "font",
                "app/fonts/sample/OFL.txt": "font license",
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

    def test_git_revision_is_stamped_per_checkout_and_preserved_in_the_staged_shell(self):
        with tempfile.TemporaryDirectory() as temp:
            source, site = Path(temp) / "source", Path(temp) / "site"
            for root in (source, site):
                (root / "app").mkdir(parents=True)
                (root / "app/manifest.webmanifest").write_text('{"icons":[]}')
            (source / "templates").mkdir()
            (source / "templates/index.html").write_text(
                '<meta name="vulcanus-release" content="development"><footer>Version {{git_revision}}</footer>')
            self.assertIn("<footer>Version unversioned</footer>", reader_html(source))

            git = ["git", "-C", str(source), "-c", "user.name=Build Test", "-c", "user.email=test@example.invalid",
                   "-c", "commit.gpgsign=false"]
            subprocess.run(git + ["init", "-q"], check=True)
            versions = []
            for message in ("review", "merge"):
                subprocess.run(git + ["commit", "-q", "--allow-empty", "-m", message], check=True)
                revision = subprocess.check_output(git + ["rev-parse", "--short=7", "HEAD"], text=True).strip()
                # Stage from the source checkout even when a prior local build is still on disk.
                versions.append(stamp(site, reader_html(source)))
                self.assertIn("<footer>Version " + revision + "</footer>", (site / "index.html").read_text())
                self.assertEqual(stamp(source), versions[-1])
                self.assertEqual((source / "index.html").read_bytes(), (site / "index.html").read_bytes())
            self.assertNotEqual(*versions)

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
