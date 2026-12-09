"""Stamp the static reader and publish its small update marker last."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

import offline_data

META = re.compile(r'(<meta name="vulcanus-release" content=")[^"]+(">)')
ASSET = re.compile(r'((?:src|href)=")((?:app|scripts)/[^"?]+\.(?:css|js|png|svg))(?:\?v=[a-z0-9]+)?(")')


def write_changed(path, content):
    if path.exists() and path.read_bytes() == content:
        return
    mode = path.stat().st_mode & 0o777 if path.exists() else 0o644
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as output:
        temporary = Path(output.name)
        try:
            output.write(content)
            os.fchmod(output.fileno(), mode)
        except BaseException:
            temporary.unlink(missing_ok=True)
            raise
    try:
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def reader_html(source):
    html = (source / "templates/index.html").read_text(encoding="utf-8")
    if html.count("{{git_revision}}") != 1:
        raise ValueError("Expected one build revision in the reader template")
    revision = "unversioned"
    if (source / ".git").exists():
        revision = subprocess.check_output(
            ["git", "-C", str(source), "rev-parse", "--short=7", "HEAD"], text=True
        ).strip()
    return html.replace("{{git_revision}}", revision)


def shell_assets(root, html):
    paths = {root / match[2] for match in ASSET.finditer(html)}
    manifest = root / "app/manifest.webmanifest"
    paths.add(manifest)
    for icon in json.loads(manifest.read_text())["icons"]:
        paths.add(manifest.parent / icon["src"])
    for css in [path for path in paths if path.suffix == ".css"]:
        for url in re.findall(r'url\("([^"]+\.woff2)"\)', css.read_text(encoding="utf-8")):
            font = css.parent / url
            paths.update((font, font.parent / "OFL.txt"))
    return paths


def stamp(root, html=None):
    index = root / "index.html"
    if html is None:
        html = reader_html(root)
    html, count = META.subn(r"\g<1>development\2", html)
    if count != 1:
        raise ValueError("Expected one reader release meta tag")
    html = ASSET.sub(r"\1\2\3", html)
    paths = shell_assets(root, html)
    data = root / "app/data"
    # The indexes already contain the content hashes of every article block.
    paths.update(data.glob("*/index.js"))
    paths.update(p for name in offline_data.MODEL_NAMES if (p := data / "models" / (name+".js")).is_file())
    paths.update((data / "morpheus").glob("*.js"))

    offline = None
    worker = root / "offline-worker.js"
    if worker.is_file():
        paths.add(worker)
        offline = offline_data.inventory(root, paths)
    digest = hashlib.sha256(html.encode())
    migration = []
    if offline:
        # Already-installed workers request the original manifest URL and require
        # these native files. The new worker reads the smaller v2 inventory.
        migration = [offline_data.asset(data / "models" / (model+".js"), root)
                     for model in offline_data.MIGRATION_MODELS]
        digest.update(json.dumps(migration, separators=(",", ":")).encode())
        digest.update(json.dumps(offline, separators=(",", ":")).encode())
    for path in sorted(paths):
        digest.update(path.relative_to(root).as_posix().encode() + b"\0")
        digest.update(hashlib.sha256(path.read_bytes()).digest())
    version = digest.hexdigest()[:24]
    html = ASSET.sub(lambda m: m[1] + m[2] + "?v=" + version + m[3], html)
    html = META.sub(lambda m: m[1] + version + m[2], html)
    write_changed(index, html.encode())
    if offline:
        offline["release"] = version
        offline["shared"].insert(0, offline_data.asset(index, root))
        write_changed(data / "offline-v2.json", json.dumps(offline, separators=(",", ":")).encode())
        compatible = {**offline, "shared": offline["shared"] + migration}
        write_changed(data / "offline.json", json.dumps(compatible, separators=(",", ":")).encode())
    write_changed(root / "app/release.json", (json.dumps({"version": version}) + "\n").encode())
    return version
