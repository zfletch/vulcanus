"""Describe each complete downloadable edition using the exact bytes served by this build."""
import hashlib
import json

ASSET_PREFIX = "document.currentScript.lexiconData="
FACSIMILE = "sources/autenrieth/homericdictiona00aute.pdf"
STEM_PATH = "app/data/morpheus/stemlib.bin"
MODEL_NAMES = ("ascii", "quantity", "citations")
MIGRATION_MODELS = {"generator":"latmor-gen", "macronizer":"latmor-macronizer", "surface":"latmor-macron-ascii"}
PUBLIC_SOURCE_FILES = (
    "LICENSE", FACSIMILE, "sources/morpheus/wasm-0.3.0.tgz",
    "sources/morpheus/stemlib/MORPHEUS-DATA.json", "sources/morpheus/stemlib/stemlib-manifest.json",
    "sources/morpheus/stemlib/UPSTREAM-LICENSE", "sources/riddle-arnold/riddle-arnold-frontmatter.txt",
    "sources/smith-hall/SOURCES.txt", "sources/latmor/citations.tsv",
)
NOTICE_PATTERNS = ("*/README*", "*/NOTICE.md", "*/LICENSE*", "*/*-LICENSE.md", "*/*-README.md", "*/RIGHTS.md")


def public_sources(root):
    paths = {root / name for name in PUBLIC_SOURCE_FILES}
    for pattern in NOTICE_PATTERNS:
        paths.update((root / "sources").glob(pattern))
    return paths


def asset(path, root):
    raw = path.read_bytes()
    return [path.relative_to(root).as_posix(), len(raw), hashlib.sha256(raw).hexdigest()]


def script_data(path):
    return json.loads(path.read_text().removeprefix(ASSET_PREFIX).removesuffix(";\n"))


def inventory(root, shell):
    data = root / "app/data"
    parsers = {data / "models" / (name + ".js") for name in MODEL_NAMES}
    parsers.update(data / "morpheus" / name for name in ("engine.js", "stems.js"))
    if not all(path.is_file() for path in parsers):
        return None  # A partial source build cannot advertise a complete offline reader.
    shared = {p for p in shell if not (p.name == "index.js" and data in p.parents)}
    shared |= parsers | public_sources(root) | {root / "offline-worker.js"}
    shared.discard(root / FACSIMILE)
    result = {"schema": 1, "lookupFormat": 2, "shared": [asset(path, root) for path in sorted(shared)], "editions": {}}
    for index in sorted(data.glob("*/index.js")):
        catalog = script_data(index)
        blocks = [*catalog["blocks"], *catalog.get("search", {}).get("files", [])]
        files = [index] + [index.parent / (block + ".js") for block in blocks]
        if index.parent.name == "aut":
            files.append(root / FACSIMILE)
        result["editions"][index.parent.name] = [asset(path, root) for path in files]
    stems = script_data(data / "morpheus/stems.js")
    if "baseURL" in stems:
        # Only the browser acquires the Alpheios files. The combined data is never staged for publication.
        result["upstream"] = {key: stems[key] for key in ("baseURL", "files", "sha256")}
        result["shared"].append([STEM_PATH, sum(size for _, size in stems["files"]), stems["sha256"]])
    return result
