import json
import threading
import urllib.error
import urllib.request
from collections.abc import Iterator
from http.server import ThreadingHTTPServer

import pytest

from webserver.server import create_server


@pytest.fixture
def server() -> Iterator[ThreadingHTTPServer]:
    httpd = create_server("127.0.0.1", 0)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield httpd
    finally:
        httpd.shutdown()
        httpd.server_close()


def _base_url(httpd: ThreadingHTTPServer) -> str:
    host, port = httpd.server_address[:2]
    return f"http://{host}:{port}"


def _request(url: str, method: str = "GET") -> tuple[int, str, str]:
    request = urllib.request.Request(url, method=method)
    try:
        with urllib.request.urlopen(request) as response:
            body = response.read().decode("utf-8")
            return response.status, response.headers["Content-Type"], body
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8")
        return error.code, error.headers["Content-Type"], body


def test_root_returns_greeting_as_plain_text(server: ThreadingHTTPServer) -> None:
    # Arrange
    url = _base_url(server) + "/"

    # Act
    status, content_type, body = _request(url)

    # Assert
    assert status == 200
    assert content_type.startswith("text/plain")
    assert body == "Hello, World!\n"


def test_health_returns_ok_as_json(server: ThreadingHTTPServer) -> None:
    # Arrange
    url = _base_url(server) + "/health"

    # Act
    status, content_type, body = _request(url)

    # Assert
    assert status == 200
    assert content_type.startswith("application/json")
    assert json.loads(body) == {"status": "ok"}


def test_unknown_path_returns_404_json(server: ThreadingHTTPServer) -> None:
    # Arrange
    url = _base_url(server) + "/missing"

    # Act
    status, content_type, body = _request(url)

    # Assert
    assert status == 404
    assert content_type.startswith("application/json")
    assert json.loads(body) == {"error": "not found"}


def test_post_returns_405_as_json(server: ThreadingHTTPServer) -> None:
    # Arrange
    url = _base_url(server) + "/"

    # Act
    status, content_type, body = _request(url, method="POST")

    # Assert
    assert status == 405
    assert content_type.startswith("application/json")
    assert json.loads(body) == {"error": "method not allowed"}
