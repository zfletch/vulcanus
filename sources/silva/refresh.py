"""Download the Silva index and the original pages linked by that index."""

import argparse
import concurrent.futures
import gzip
import http.client
import json
import sqlite3
import threading
import time
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit


ROOT = Path(__file__).resolve().parent
HOST = "neolatinlexicon.org"
INDEX = f"https://{HOST}/latin/"


class IndexLinks(HTMLParser):
    """Keep the original display spelling separately from the published URL."""

    def __init__(self):
        super().__init__()
        self.words = []
        self.link = None
        self.label = []

    def handle_starttag(self, tag, attrs):
        if tag != "a":
            return
        self.link = None
        self.label = []
        href = dict(attrs).get("href")
        if not href:
            return
        parts = urlsplit(urljoin(INDEX, href))
        if parts.hostname != HOST or parts.fragment or parts.query:
            return
        segments = parts.path.strip("/").split("/")
        if len(segments) == 2 and segments[0] == "latin":
            self.link = f"https://{HOST}{parts.path.rstrip('/')}/"

    def handle_data(self, data):
        if self.link:
            self.label.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.link:
            self.words.append(("".join(self.label).strip(), self.link))
            self.link = None


class Downloader:
    """Reuse a TLS connection per worker, with bounded retries."""

    def __init__(self):
        self.local = threading.local()

    def get(self, url):
        path = quote(urlsplit(url).path, safe="/%:@!$&'()*+,;=-._~")
        for attempt in range(5):
            if not getattr(self.local, "connection", None):
                self.local.connection = http.client.HTTPSConnection(HOST, timeout=45)
            try:
                conn = self.local.connection
                conn.request("GET", path, headers={
                    "User-Agent": "Vulcanus/1 (noncommercial academic lexicon)",
                    "Accept-Encoding": "gzip",
                })
                response = conn.getresponse()
                body = response.read()
                if response.status == 200:
                    if response.getheader("Content-Encoding") == "gzip":
                        body = gzip.decompress(body)
                    if not body:
                        raise ValueError(f"Empty response for {url}")
                    return body
                if response.status not in (408, 429, 500, 502, 503, 504):
                    raise ValueError(f"{response.status} for {url}")
                delay = response.getheader("Retry-After", "")
                if delay.isdigit():
                    time.sleep(min(120, int(delay)))
                raise OSError(f"{response.status} for {url}")
            except (OSError, http.client.HTTPException):
                self.local.connection.close()
                self.local.connection = None
                if attempt == 4:
                    raise
                time.sleep(2 ** attempt)


def download(workers):
    fetch = Downloader()
    index = fetch.get(INDEX)
    search = fetch.get(f"https://{HOST}/search/")
    links = IndexLinks()
    links.feed(index.decode("utf-8"))
    links.close()
    urls = dict.fromkeys(url for _, url in links.words)
    if "https://neolatinlexicon.org/latin/computer/" not in urls:
        raise ValueError("The Silva index did not contain its published computer entry")
    search_text = search.decode("utf-8")
    documents, _ = json.JSONDecoder().raw_decode(search_text.partition("var documents=")[2])
    search_urls = {f"https://{HOST}{d['url']}" for d in documents if d["url"].startswith("/latin/")}
    if set(urls) != search_urls:
        raise ValueError("The two publisher indexes do not identify the same entry URLs")
    source = ROOT / "originals.sqlite3"
    with sqlite3.connect(source) as db:
        db.execute("CREATE TABLE IF NOT EXISTS pages (url TEXT PRIMARY KEY, sha256 TEXT, gzipped BLOB NOT NULL)")
        known = {url for url, in db.execute("SELECT url FROM pages")}
        todo = [url for url in urls if url not in known]
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            tasks = {pool.submit(fetch.get, url): url for url in todo}
            for count, task in enumerate(concurrent.futures.as_completed(tasks), start=1):
                url = tasks[task]
                page = task.result()
                if b"sense-header" not in page and b"Export to TEI" not in page:
                    raise ValueError(f"Unrecognized entry page at {url}")
                db.execute("INSERT OR REPLACE INTO pages VALUES (?, ?, ?)",
                           (url, sha256(page).hexdigest(), gzip.compress(page, mtime=0)))
                if count % 100 == 0:
                    db.commit()
                    print(f"Saved {count} of {len(todo)} outstanding entry pages", flush=True)
        db.commit()
        missing = set(urls) - {url for url, in db.execute("SELECT url FROM pages")}
        if missing:
            raise ValueError(f"{len(missing)} published pages are missing")
    (ROOT / "index.json").write_text(
        json.dumps([{"headword": h, "url": u} for h, u in links.words],
                   ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (ROOT / "index.html").write_bytes(index)
    (ROOT / "silva-search.html").write_bytes(search)
    print(f"Verified {len(links.words)} index records, {len(urls)} unique entry URLs.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, choices=range(1, 9), default=4)
    download(parser.parse_args().workers)
