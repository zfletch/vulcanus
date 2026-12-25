"""Stage the public Pages reader from a complete local Vulcanus build."""
import argparse
import json
from pathlib import Path
import shutil

from offline_data import MIGRATION_MODELS, MODEL_NAMES, heritage_files, public_sources
import reader_release

ROOT = Path(__file__).resolve().parents[1]
ASSET_PREFIX = "document.currentScript.lexiconData="


def stage(output):
    output.mkdir(parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise ValueError(f"Choose an empty output directory: {output}")

    def copy(relative):
        target = output / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / relative, target)

    html = reader_release.reader_html(ROOT)
    copy("offline-worker.js")
    for asset in reader_release.shell_assets(ROOT, html):
        copy(asset.relative_to(ROOT))

    for index in sorted((ROOT / "app/data").glob("*/index.js")):
        copy(index.relative_to(ROOT))
        catalog = json.loads(index.read_text().removeprefix(ASSET_PREFIX).removesuffix(";\n"))
        for name in [*catalog["blocks"], *catalog.get("search", {}).get("files", [])]:
            copy((index.parent / (name + ".js")).relative_to(ROOT))
    for model in (*MODEL_NAMES, *MIGRATION_MODELS):
        copy("app/data/models/" + model + ".js")
    for name in ("engine.js", "stems.js"):
        copy("app/data/morpheus/" + name)

    if (ROOT / "app/data/heritage/forms.js").is_file():
        for file in heritage_files(ROOT / "app/data"):
            copy(file.relative_to(ROOT))
        copy("sources/heritage/SL_morph.xml.gz")
    for notice in public_sources(ROOT):
        copy(notice.relative_to(ROOT))
    return reader_release.stamp(output, html)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="empty directory for the public site")
    print("Pages release", stage(parser.parse_args().output))
