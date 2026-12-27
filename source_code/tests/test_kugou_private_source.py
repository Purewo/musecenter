"""Private KuGou requests against synthetic loopback and media fixtures."""

from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
import socket
import threading
from urllib.parse import urlsplit

import pytest
import requests

from app.models.external_source import ExternalSourceConfig
from app.models.user import User
from app.services import kugou_client


@pytest.mark.parametrize(("configured", "submitted", "pinned"), [
    ("127.0.0.1", "127.0.0.1", "127.0.0.1"),
    ("localhost", "localhost", "127.0.0.1"),
    ("[::1]", "localhost", "::1"),
    ("[::1]", "[::1]", "::1"),
])
def test_real_loopback_binding(kugou_owner, app, client, db, admin_headers, auth_headers,
                               make_token, tmp_path, monkeypatch, configured, submitted, pinned):
    calls = []
    state = {"redirect": False}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            calls.append((self.path, self.headers.get("Host"), self.headers.get("Cookie")))
            if state["redirect"]:
                self.send_response(302)
                self.send_header("Location", "/unexpected-operation")
                self.end_headers()
                return
            payload = json.dumps({"status": 1, "data": {"total": 0, "lists": []}}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args):
            pass

    class LoopbackServer(HTTPServer):
        address_family = socket.AF_INET6 if pinned == "::1" else socket.AF_INET
        allow_reuse_address = os.name != "nt"

    cookie = tmp_path / "synthetic-cookies.txt"
    cookie.write_text("# Netscape HTTP Cookie File\nlocalhost\tFALSE\t/\tFALSE\t4102444800\tsynthetic\tprivate-fixture\n")
    monkeypatch.setitem(app.config, "KUGOU_API_BASE_URL", f"http://{configured}:24689")
    monkeypatch.setitem(app.config, "KUGOU_COOKIES_FILE", str(cookie))
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:24689")
    monkeypatch.setenv("NO_PROXY", "")

    real_connect = socket.socket.connect

    def connect(sock, address):
        assert address[0] == pinned and address[1] == 24689
        return real_connect(sock, address)

    real_getaddrinfo = socket.getaddrinfo

    def getaddrinfo(host, port, *args, **kwargs):
        assert host == pinned and port == 24689
        return real_getaddrinfo(host, port, *args, **kwargs)

    monkeypatch.setattr(socket.socket, "connect", connect)
    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)

    with LoopbackServer((pinned, 24689), Handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            route = "/api/external-sources/kugou"
            search = "/api/kugou/search?q=fixture"
            data = {"baseUrl": f"http://{submitted}:24689/"}
            db.session.add(User(id="other-admin", role="admin"))
            db.session.commit()
            other_admin = {"Authorization": "Bearer " + make_token("other-admin", "admin")}
            for headers, status in [({}, 401), (auth_headers, 403), (other_admin, 403)]:
                assert client.post(route + "/test", headers=headers, json=data).status_code == status
                assert client.put(route, headers=headers, json=data).status_code == status
                assert client.delete(route, headers=headers).status_code == status
                assert client.get(search, headers=headers).status_code == status
            assert client.get(search, headers=admin_headers).json["data"]["list"] == []
            assert db.session.get(ExternalSourceConfig, "kugou") is None
            for bad in ("http://localhost:24690", "http://localhost", "http://127.0.0.2:24689",
                        "http://user:pwd@localhost:24689", "http://localhost:24689?x=y",
                        "http://localhost:24689/search", "http://localhost:24689#x",
                        "http://localhost:24689\\bad", "https://localhost:24689",
                        "http://[::1]:24689" if pinned != "::1" else "http://127.0.0.1:24689"):
                for method, path in [(client.post, route + "/test"), (client.put, route)]:
                    assert method(path, headers=admin_headers, json={"baseUrl": bad}).status_code == 400
            assert calls == []

            address = "[::1]:24689" if pinned == "::1" else "127.0.0.1:24689"
            probe = client.post(route + "/test", headers=admin_headers, json=data)
            assert probe.json["data"]["online"] is True
            bind = client.put(route, headers=admin_headers, json=data)
            assert bind.json["data"]["bound"] is True
            assert bind.json["data"]["baseUrl"] == "http://" + address
            assert bind.headers["Cache-Control"] == "no-store"
            assert db.session.get(ExternalSourceConfig, "kugou", populate_existing=True).base_url == "http://" + address
            response = client.get(search, headers=admin_headers)
            assert response.status_code == 200
            assert calls == [("/search/hot", address, None), ("/search/hot", address, None),
                             ("/search?keywords=fixture&page=1&pagesize=20", address, "synthetic=private-fixture")]
            for response in [probe, bind, response]:
                assert b"private-fixture" not in response.data
                assert b"synthetic-cookies.txt" not in response.data

            state["redirect"] = True
            response = client.post(route + "/test", headers=admin_headers, json=data)
            assert response.json["data"]["online"] is False
            assert "unexpected-operation" not in response.get_data(as_text=True)
            assert client.get(search, headers=admin_headers).status_code == 502
            assert all(urlsplit(path).path in ("/search/hot", "/search") for path, _, _ in calls)

            assert client.delete(route, headers=admin_headers).status_code == 200
            count = len(calls)
            assert client.get(search, headers=admin_headers).json["data"]["list"] == []
            assert client.get("/api/external-sources", headers=other_admin).json["data"]["list"] == []
            assert len(calls) == count
        finally:
            server.shutdown()
            thread.join()


def test_media_reference_reauthorizes_and_filters(kugou_bound, client, app, admin_headers,
                                                  auth_headers, db, monkeypatch):
    monkeypatch.setitem(app.config, "KUGOU_MEDIA_ORIGINS", ["https://media.example"])
    approved_url = "https://media.example/fixture?opaque=synthetic-upstream"
    monkeypatch.setattr(kugou_client, "_kugou_get", lambda *args, **kwargs: {
        "status": 1, "url": [approved_url], "extName": "mp3", "timeLength": 180,
        "backupUrl": ["https://other.example/secret", "http://127.0.0.1:24689/private"],
    })
    upstream = {"status": 206}
    calls = []

    def get(session, url, **options):
        assert session.trust_env is False
        assert url == approved_url
        assert options["headers"] == {"Range": "bytes=1-3", "Accept-Encoding": "identity"}
        assert options["allow_redirects"] is False
        calls.append(url)
        response = requests.Response()
        response.status_code = upstream["status"]
        response.headers.update({"Content-Type": "audio/mpeg", "Content-Length": "3",
                                 "Content-Range": "bytes 1-3/4", "Location": "https://other.example/private",
                                 "Set-Cookie": "synthetic=upstream-cookie"})
        response._content = b"bcd"
        response._content_consumed = True
        return response

    monkeypatch.setattr(requests.Session, "get", get)
    preview = client.get("/api/kugou/preview?hash=fixture", headers=admin_headers)
    assert preview.status_code == 200
    descriptor = preview.json["data"]
    path = descriptor["url"]
    assert path.startswith("/api/kugou/media/")
    assert descriptor["backupUrls"] == []
    assert approved_url not in preview.get_data(as_text=True)
    assert client.get(path).status_code == 401
    assert client.get(path, headers=auth_headers).status_code == 403
    assert client.get(path + "?url=https://other.example", headers=admin_headers).status_code == 400
    assert client.get(path + "invalid", headers=admin_headers).status_code == 404
    assert not calls

    headers = {**admin_headers, "Range": "bytes=1-3"}
    result = client.get(path, headers=headers)
    assert result.status_code == 206
    assert result.data == b"bcd"
    assert result.headers["Cache-Control"] == "no-store"
    assert result.headers["Content-Range"] == "bytes 1-3/4"
    assert "Location" not in result.headers and "Set-Cookie" not in result.headers
    upstream["status"] = 302
    assert client.get(path, headers=headers).status_code == 502
    kugou_bound.enabled = False
    db.session.commit()
    assert client.get(path, headers=headers).status_code == 404
    assert len(calls) == 2


def test_default_denied_even_with_saved_binding(kugou_bound, client, app, admin_headers, monkeypatch):
    monkeypatch.setitem(app.config, "KUGOU_OWNER_USER_ID", "")
    monkeypatch.setattr(requests.Session, "get", lambda *a, **kw: pytest.fail("unexpected upstream request"))
    assert client.get("/api/kugou/search?q=fixture", headers=admin_headers).status_code == 403
    assert client.get("/api/kugou/status", headers=admin_headers).json["data"]["bound"] is False
    assert client.get("/api/external-sources", headers=admin_headers).json["data"]["list"] == []


def test_media_audio_redirect_mode_skips_server_proxy(kugou_bound, client, app, admin_headers,
                                                      auth_headers, db, monkeypatch):
    monkeypatch.setitem(app.config, "KUGOU_MEDIA_ORIGINS", ["https://media.example"])
    approved_url = "https://media.example/track.mp3?key=direct"
    monkeypatch.setattr(kugou_client, "_kugou_get", lambda *args, **kwargs: {
        "status": 1, "url": [approved_url], "extName": "mp3", "timeLength": 210, "backupUrl": [],
    })
    monkeypatch.setattr(requests.Session, "get", lambda *a, **kw: pytest.fail("302 redirect must not proxy audio"))

    preview = client.get("/api/kugou/preview?hash=fixture", headers=admin_headers)
    assert preview.status_code == 200
    path = preview.json["data"]["url"]
    assert path.startswith("/api/kugou/media/")

    # Still enforces auth & owner checks
    assert client.get(path, headers={"X-Muse-Redirect": "1"}).status_code == 401
    assert client.get(path, headers={**auth_headers, "X-Muse-Redirect": "1"}).status_code == 403

    # Owner with X-Muse-Redirect: 1 receives a 302 directly to approved CDN URL (0 proxy bytes)
    redir = client.get(path, headers={**admin_headers, "X-Muse-Redirect": "1"})
    assert redir.status_code == 302
    assert redir.headers["Location"] == approved_url
    assert redir.headers["Cache-Control"] == "no-store"
    assert redir.headers["Referrer-Policy"] == "no-referrer"

    # Revoking binding immediately invalidates redirect too
    kugou_bound.enabled = False
    db.session.commit()
    assert client.get(path, headers={**admin_headers, "X-Muse-Redirect": "1"}).status_code == 404


def test_media_audio_resolve_json_mode_returns_https_direct_url(kugou_bound, client, app, admin_headers,
                                                                auth_headers, db, monkeypatch):
    monkeypatch.setitem(app.config, "KUGOU_MEDIA_ORIGINS", ["http://*.kugou.com", "https://*.kugou.com"])
    approved_http_url = "http://fsandroid.tx.kugou.com/track.flac?key=direct"
    monkeypatch.setattr(kugou_client, "_kugou_get", lambda *args, **kwargs: {
        "status": 1, "url": [approved_http_url], "extName": "flac", "timeLength": 240, "backupUrl": [],
    })
    monkeypatch.setattr(requests.Session, "get", lambda *a, **kw: pytest.fail("X-Muse-Resolve must not proxy audio"))

    preview = client.get("/api/kugou/preview?hash=fixture", headers=admin_headers)
    assert preview.status_code == 200
    path = preview.json["data"]["url"]
    assert path.startswith("/api/kugou/media/")

    assert client.get(path, headers={"X-Muse-Resolve": "1"}).status_code == 401
    assert client.get(path, headers={**auth_headers, "X-Muse-Resolve": "1"}).status_code == 403

    resolved = client.get(path, headers={**admin_headers, "X-Muse-Resolve": "1"})
    assert resolved.status_code == 200
    assert resolved.json["data"]["url"] == "https://fsandroid.tx.kugou.com/track.flac?key=direct"
    assert resolved.headers["Cache-Control"] == "no-store"

    # Revoking binding immediately invalidates direct URL resolution too
    kugou_bound.enabled = False
    db.session.commit()
    assert client.get(path, headers={**admin_headers, "X-Muse-Resolve": "1"}).status_code == 404


def test_wildcard_kugou_media_origins_allow_kugou_subdomains_and_block_others(app, monkeypatch):
    monkeypatch.setitem(
        app.config,
        "KUGOU_MEDIA_ORIGINS",
        ["https://*.kugou.com", "http://*.kugou.com", "https://*.kgimg.com"],
    )
    with app.app_context():
        assert kugou_client.media_configured() is True
        assert kugou_client.is_approved_media_url("https://imge.kugou.com/kugouicon/165/a.jpg") is True
        assert kugou_client.is_approved_media_url("http://webimg.bssdl.kugou.com/c76d.jpg") is True
        assert kugou_client.is_approved_media_url("https://webfs.tx.kugou.com/song.mkv") is True
        assert kugou_client.is_approved_media_url("https://p3fx.kgimg.com/cover.jpg") is True
        assert kugou_client.is_approved_media_url("https://evil-kugou.com/x.jpg") is False
        assert kugou_client.is_approved_media_url("http://127.0.0.1:13500/secret") is False
        assert kugou_client.is_approved_media_url("https://other.example/x.mp3") is False
