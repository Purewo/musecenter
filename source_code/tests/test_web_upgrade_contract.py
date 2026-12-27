from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
import re

import pytest

from app.models.kugou_transfer import KugouTransferTask
from app.models.storage import StorageSource
from app.models.user import User
from app.services import kugou_client, kugou_transfer_service
from app.services.kugou_access import worker_actor
from app.services.storage_engine import StorageEngine


def test_revoked_accounts_and_roles_take_effect_on_existing_tokens(
    kugou_owner, client, db, admin_user, admin_headers, make_token
):
    url = "/api/kugou/transfers"
    assert client.get(url, headers=admin_headers).status_code == 200
    admin_user.role = "user"
    db.session.commit()
    assert client.get(url, headers=admin_headers).status_code == 403
    admin_user.is_active = False
    db.session.commit()
    assert client.get("/api/kugou/status", headers=admin_headers).status_code == 401
    missing = {"Authorization": "Bearer " + make_token("deleted-user", "admin")}
    assert client.get("/api/external-sources", headers=missing).status_code == 401


def test_transfer_capability_and_account_isolation(
    kugou_owner, app, client, db, admin_user, admin_headers, auth_headers, make_token, monkeypatch
):
    monkeypatch.setitem(app.config, "KUGOU_ALLOW_TRANSFER", False)
    assert client.get("/api/kugou/status", headers=auth_headers).json["data"]["capabilities"] == {
        "canPreview": False, "canTransfer": False, "transferReason": "ADMIN_REQUIRED",
    }
    response = client.post("/api/kugou/transfer", headers=admin_headers, json={"hash": "synthetic"})
    assert (response.status_code, response.json["message"]) == (403, "TRANSFER_DISABLED")
    assert KugouTransferTask.query.count() == 0

    db.session.add(User(id="other-admin", role="admin"))
    db.session.add(KugouTransferTask(
        id="synthetic-task", status="queued", song_hash="synthetic", source_id="mock",
        actor=admin_user.id,
    ))
    db.session.commit()
    other_headers = {"Authorization": "Bearer " + make_token("other-admin", "admin")}
    assert client.get("/api/kugou/transfers", headers=other_headers).status_code == 403
    assert client.delete("/api/kugou/transfers/synthetic-task", headers=other_headers).status_code == 403
    assert client.delete("/api/kugou/transfers/synthetic-task", headers=admin_headers).status_code == 409
    assert client.get("/api/kugou/transfers?limit=bad", headers=admin_headers).status_code == 400


@pytest.mark.parametrize("flags", [{}, {"downloadAllowed": "true"}, {"downloadAllowed": True, "isTrial": True}])
def test_worker_rejects_audio_without_an_explicit_full_track_grant(
    kugou_bound, app, db, admin_user, monkeypatch, tmp_path, flags
):
    monkeypatch.setitem(app.config, "KUGOU_ALLOW_TRANSFER", True)
    monkeypatch.setitem(app.config, "KUGOU_MEDIA_ORIGINS", ["https://media.example"])
    upstream = {"status": 1, "url": ["https://media.example/fixtures/synthetic.mp3"],
                "extName": "mp3", "timeLength": 120, **flags}
    monkeypatch.setattr(kugou_client, "_kugou_get", lambda *args, **kwargs: upstream)
    monkeypatch.setattr(kugou_client, "download_audio_bytes",
                        lambda *args, **kwargs: pytest.fail("unauthorized audio fetch"))
    monkeypatch.setattr(kugou_client, "download_image_bytes",
                        lambda *args, **kwargs: pytest.fail("unauthorized image fetch"))
    source = StorageSource(id="mock", type="local", name="Fixture")
    source.config = {"path": str(tmp_path)}
    db.session.add(source)
    db.session.add(KugouTransferTask(
        id="synthetic-task", song_hash="synthetic", duration=120, source_id=source.id,
        actor=admin_user.id,
    ))
    db.session.commit()

    preview = kugou_client.resolve_song_url("synthetic", expected_duration=120)
    assert preview["downloadAllowed"] is False
    with ThreadPoolExecutor(max_workers=1) as pool:
        pool.submit(kugou_transfer_service._run_transfer_worker, app, "synthetic-task").result()
    db.session.expire_all()
    task = db.session.get(KugouTransferTask, "synthetic-task")
    assert (task.status, task.error) == ("failed", "TRACK_DOWNLOAD_NOT_AUTHORIZED")
    assert list(tmp_path.iterdir()) == []


def test_cover_and_audio_requests_stay_on_configured_origins(kugou_bound, app, monkeypatch):
    monkeypatch.setitem(app.config, "KUGOU_MEDIA_ORIGINS", ["https://media.example"])
    calls = []

    class RedirectResponse:
        status_code = 302

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

    def reply(session, url, **args):
        assert session.trust_env is False
        calls.append(url)
        assert args["allow_redirects"] is False
        return RedirectResponse()

    monkeypatch.setattr(kugou_client.requests.Session, "get", reply)
    def run():
        with app.app_context(), worker_actor("admin-user"):
            assert kugou_client.download_image_bytes("https://unlisted.example/cover") is None
            assert kugou_client.download_image_bytes("https://media.example/cover") is None
            with pytest.raises(RuntimeError, match="AUDIO_DOWNLOAD_FAILED"):
                kugou_client.download_audio_bytes("https://media.example/audio", ["https://unlisted.example/audio"])
            assert calls == ["https://media.example/cover", "https://media.example/audio"]

    with ThreadPoolExecutor(max_workers=1) as pool:
        pool.submit(run).result()


def test_browse_saved_webdav_with_no_configuration_exposed(
    client, db, admin_headers, auth_headers, monkeypatch
):
    source = StorageSource(id="dav", type="webdav", name="Fixture", last_error="private detail")
    source.config = {"host": "fixture.example", "path": "/fixture", "password": "synthetic"}
    db.session.add(source)
    db.session.commit()

    def adapter_for(source_type, config):
        assert source_type == "webdav"
        assert config["password"] == "synthetic"
        return SimpleNamespace(
            canonical_path=lambda path: f"webdav://fixture.example/fixture{path}",
            list_files=lambda path: [{"name": "Albums", "type": "dir", "path": path}],
        )

    monkeypatch.setattr(StorageEngine, "get_adapter", adapter_for)
    endpoint = "/api/storage/browse"
    request = {"sourceId": "dav", "targetPath": "/2026"}
    assert client.post(endpoint, json=request, headers=auth_headers).status_code == 403
    assert client.post(endpoint, json=request, headers=admin_headers).json["data"] == [
        {"name": "Albums", "path": "/2026/Albums", "type": "dir"},
    ]
    response = client.get("/api/storage/sources", headers=auth_headers)
    assert response.json["data"][0]["config"] == {}
    assert response.json["data"][0]["lastError"] is None


def test_cors_matches_explicit_origins_and_supports_file_headers(client, app, monkeypatch):
    monkeypatch.setitem(app.config, "CORS_ORIGINS", ["https://app.example"])
    allowed = client.options("/api/user/avatar", headers={
        "Origin": "https://app.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Authorization, Content-Type, Range",
    })
    assert allowed.headers["Access-Control-Allow-Origin"] == "https://app.example"
    assert "Range" in allowed.headers["Access-Control-Allow-Headers"]
    assert "HEAD" in allowed.headers["Access-Control-Allow-Methods"]
    assert "Access-Control-Allow-Credentials" not in allowed.headers
    denied = client.options("/api/user/avatar", headers={"Origin": "https://appXexample"})
    assert "Access-Control-Allow-Origin" not in denied.headers
    assert "Origin" in denied.vary


def test_openapi_companion_matches_registered_methods(client, app):
    spec = client.get("/api/openapi/json/web-upgrade").json
    assert spec["openapi"] == "3.1.0"
    router = app.url_map.bind("localhost")
    for path, methods in spec["paths"].items():
        sample = "/api" + re.sub(r"{[^}]+}", "1", path)
        for method in methods:
            assert router.match(sample, method=method.upper())[0]
