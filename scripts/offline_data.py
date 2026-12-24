"""Describe each complete downloadable edition using the exact bytes served by this build."""
import hashlib
import json

from sanskrit import FROM_SANSKRIT as COLOGNE_FROM_SANSKRIT

FROM_SANSKRIT = (*COLOGNE_FROM_SANSKRIT, "wiktsa")

ASSET_PREFIX = "document.currentScript.lexiconData="
FACSIMILE = "sources/autenrieth/homericdictiona00aute.pdf"
STEM_PATH = "app/data/morpheus/stemlib.bin"
MODEL_NAMES = ("ascii", "quantity", "citations")
MIGRATION_MODELS = {"generator":"latmor-gen", "macronizer":"latmor-macronizer", "surface":"latmor-macron-ascii"}
PUBLIC_SOURCE_FILES = (
    "sources/heritage/LGPLLR.pdf", "sources/heritage/SL_morph_dtd.txt",
    "LICENSE", FACSIMILE, "sources/morpheus/wasm-0.3.0.tgz",
    "sources/morpheus/stemlib/MORPHEUS-DATA.json", "sources/morpheus/stemlib/stemlib-manifest.json",
    "sources/morpheus/stemlib/UPSTREAM-LICENSE", "sources/riddle-arnold/riddle-arnold-frontmatter.txt",
    "sources/smith-hall/SOURCES.txt", "sources/smith-hall/emendations.jsonl", "sources/latmor/citations.tsv",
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


def heritage_files(data):
    forms = data / "heritage/forms.js"
    return [forms] + [forms.parent / (name + ".js") for name in script_data(forms)["blocks"]]


def inventory(root, shell):
    data = root / "app/data"
    parsers = {data / "models" / (name + ".js") for name in MODEL_NAMES}
    parsers.update(data / "morpheus" / name for name in ("engine.js", "stems.js"))
    if not all(path.is_file() for path in parsers):
        return None  # A partial source build cannot advertise a complete offline reader.
    heritage = []
    if any((data / name / "index.js").is_file() for name in FROM_SANSKRIT):
        if not (data / "heritage/forms.js").is_file():
            return None
        heritage = [asset(path, root) for path in heritage_files(data)]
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
        # Store the form bank once by digest, for exactly as long as at
        # least one From Sanskrit dictionary needs it.
        rows = [asset(path, root) for path in files]
        if index.parent.name in FROM_SANSKRIT:
            rows.extend(heritage)
        result["editions"][index.parent.name] = rows
    stems = script_data(data / "morpheus/stems.js")
    if "baseURL" in stems:
        # Only the browser acquires the Alpheios files. The combined data is never staged for publication.
        result["upstream"] = {key: stems[key] for key in ("baseURL", "files", "sha256")}
        result["shared"].append([STEM_PATH, sum(size for _, size in stems["files"]), stems["sha256"]])
    return result
