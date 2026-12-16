#!/bin/sh
# Stage exactly the public reader, then enforce Cloudflare Pages asset limits.
set -eu
cd "$(dirname "$0")/.."
python3 scripts/build.py
python3 scripts/build_pages.py _site
python3 - <<'PY'
from pathlib import Path

root = Path("_site")
files = sorted(path for path in root.rglob("*") if path.is_file())
max_bytes = 25 * 1024 * 1024
max_files = 20_000  # Cloudflare Pages Free plan
sizes = [(path.stat().st_size, path) for path in files]
oversized = [(size, path) for size, path in sizes if size > max_bytes]
if oversized:
    for size, path in oversized:
        print(f"{path.relative_to(root)}: {size:,} bytes (limit {max_bytes:,})")
if oversized or len(files) > max_files:
    raise SystemExit(f"Cloudflare Pages asset check failed: {len(files):,} files "
                     f"(limit {max_files:,}), {len(oversized):,} oversized.")
size, path = max(sizes)
print(f"Cloudflare Pages: {len(files):,} files; largest is "
      f"{path.relative_to(root)} ({size / 1024**2:.2f} MiB).")
PY
