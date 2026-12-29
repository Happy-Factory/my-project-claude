"""A small stdlib-only HTTP server.

Routes:
    GET /        -> plain-text greeting
    GET /health  -> JSON health status
    other paths  -> 404 JSON
    other verbs  -> 405 JSON
"""

import json
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8000
GREETING = "Hello, World!\n"


def _json_body(payload: dict[str, str]) -> bytes:
    return json.dumps(payload).encode("utf-8")


class RequestHandler(BaseHTTPRequestHandler):
    server_version = "PyWebServer/1.0"

    def do_GET(self) -> None:
        if self.path == "/":
            self._send(HTTPStatus.OK, GREETING.encode("utf-8"), "text/plain; charset=utf-8")
        elif self.path == "/health":
            self._send_json(HTTPStatus.OK, {"status": "ok"})
        else:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "not found"})

    def do_POST(self) -> None:
        self._method_not_allowed()

    do_PUT = do_PATCH = do_DELETE = do_POST

    def _method_not_allowed(self) -> None:
        self._send_json(HTTPStatus.METHOD_NOT_ALLOWED, {"error": "method not allowed"})

    def _send_json(self, status: HTTPStatus, payload: dict[str, str]) -> None:
        self._send(status, _json_body(payload), "application/json; charset=utf-8")

    def _send(self, status: HTTPStatus, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def create_server(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT) -> ThreadingHTTPServer:
    """Build a bound but not-yet-serving HTTP server. Port 0 picks a free port."""
    return ThreadingHTTPServer((host, port), RequestHandler)


def main() -> None:
    httpd = create_server(DEFAULT_HOST, DEFAULT_PORT)
    host, port = httpd.server_address[:2]
    print(f"Serving on http://{host}:{port} (Ctrl+C to stop)", file=sys.stderr)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
