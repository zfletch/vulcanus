"""Serve Vulcanus on the selected IPv4 address."""
import argparse
import errno
import functools
import http.server
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]


class LexiconHandler(http.server.SimpleHTTPRequestHandler):
    # The reader loads several scripts together. Reuse the browser's connections.
    protocol_version = "HTTP/1.1"

    def send_head(self):
        path = unquote(urlsplit(self.path).path)
        public = path in ("/", "/index.html", "/LICENSE", "/offline-worker.js", "/scripts/sfst.js", "/scripts/morphology.js")
        public = public or path.startswith(("/app/", "/sources/"))
        if not public or any(part.startswith(".") for part in path.split("/")):
            self.send_error(404)
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bind", default="127.0.0.1", metavar="ADDRESS",
                        help="IPv4 address to listen on (default: %(default)s)")
    parser.add_argument("--port", default=8765, type=int)
    args = parser.parse_args()
    handler = functools.partial(LexiconHandler, directory=str(ROOT))
    try:
        server = http.server.ThreadingHTTPServer((args.bind, args.port), handler)
    except PermissionError as error:
        raise SystemExit(f"Cannot listen on {args.bind}:{args.port} ({error.strerror}). "
                         f"To open Vulcanus on this Mac, visit {(ROOT / 'index.html').as_uri()}")
    except OSError as error:
        if error.errno == errno.EADDRINUSE:
            raise SystemExit(f"Port {args.port} is already in use. Choose another with ./start --port PORT.")
        raise
    with server:
        host, port = server.server_address
        print(f"Vulcanus is listening on {host}:{port}", flush=True)
        if host != "0.0.0.0":
            print(f"http://{host}:{port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
