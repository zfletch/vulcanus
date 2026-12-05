"""Stage the public Pages reader from a complete local Vulcanus build."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil

import reader_release

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_SOURCE_FILES = (
    "autenrieth/homericdictiona00aute.pdf",
    "morpheus/wasm-0.3.0.tgz",
    "morpheus/stemlib/MORPHEUS-DATA.json",
    "morpheus/stemlib/stemlib-manifest.json",
    "morpheus/stemlib/UPSTREAM-LICENSE",
    "riddle-arnold/riddle-arnold-frontmatter.txt",
    "smith-hall/SOURCES.txt",
)
NOTICE_PATTERNS = ("*/README*", "*/NOTICE.md", "*/LICENSE*", "*/*-LICENSE.md",
                   "*/*-README.md", "*/RIGHTS.md")
ASSET_PREFIX = "document.currentScript.lexiconData="


def upstream_stems():
    stemlib = ROOT / "sources/morpheus/stemlib"
    manifest = json.loads((stemlib / "stemlib-manifest.json").read_text())
    digest = hashlib.sha256()
    files = []
    for entry in manifest["files"]:
        data = (stemlib / entry["path"]).read_bytes()
        if len(data) != entry["size"] or hashlib.sha256(data).hexdigest() != entry["sha256"]:
            raise ValueError("Unexpected Morpheus input: " + entry["path"])
        files.append([entry["path"], len(data)])
        digest.update(data)
    revision = manifest["revision"]
    return {"baseURL": f"https://raw.githubusercontent.com/alpheios-project/morpheus/{revision}/dist/stemlib/",
            "files": files, "sha256": digest.hexdigest()}


def stage(output):
    output.mkdir(parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise ValueError(f"Choose an empty output directory: {output}")

    def copy(relative):
        target = output / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / relative, target)

    copy("index.html")
    html = (ROOT / "index.html").read_text()
    for match in reader_release.ASSET.finditer(html):
        copy(match[2])
    copy("app/manifest.webmanifest")
    manifest = json.loads((ROOT / "app/manifest.webmanifest").read_text())
    for icon in manifest["icons"]:
        copy(Path("app") / icon["src"])

    for index in sorted((ROOT / "app/data").glob("*/index.js")):
        copy(index.relative_to(ROOT))
        catalog = json.loads(index.read_text().removeprefix(ASSET_PREFIX).removesuffix(";\n"))
        for name in catalog["blocks"]:
            copy((index.parent / (name + ".js")).relative_to(ROOT))
    for model in (ROOT / "app/data/models").glob("*.js"):
        copy(model.relative_to(ROOT))
    copy("app/data/morpheus/engine.js")
    stems = json.dumps(upstream_stems(), separators=(",", ":"))
    (output / "app/data/morpheus/stems.js").write_text(ASSET_PREFIX + stems + ";\n")

    sources = ROOT / "sources"
    for name in PUBLIC_SOURCE_FILES:
        copy(Path("sources") / name)
    for pattern in NOTICE_PATTERNS:
        for notice in sources.glob(pattern):
            copy(notice.relative_to(ROOT))
    return reader_release.stamp(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="empty directory for the public site")
    print("Pages release", stage(parser.parse_args().output))
