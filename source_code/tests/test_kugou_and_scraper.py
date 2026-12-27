"""Unit & integration tests for Kugou search/transfer and single/directory metadata scraping."""

import io
import os
import time
from PIL import Image

from app.extensions import db
from app.models.media import MediaFile
from app.models.metadata_audit import MetadataEditAudit
from app.models.storage import StorageSource
from app.services import kugou_client, metadata_scraper
from app.services.kugou_access import worker_actor


def _make_jpeg_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=(80, 140, 230)).save(buf, format="JPEG")
    return buf.getvalue()


def test_quality_fallback_excludes_viper_tape():
    assert "viper_tape" not in kugou_client.QUALITY_FALLBACK_CHAIN
    assert kugou_client.build_quality_chain("viper_clear") == ["viper_clear", "high", "flac", "320", "128"]
    assert kugou_client.build_quality_chain("viper_tape") == ["viper_clear", "high", "flac", "320", "128"]
    assert kugou_client.build_quality_chain("flac") == ["flac", "320", "128"]


def test_resolve_song_url_falls_back_from_viper_clear_to_high(monkeypatch):
    calls = []

    def fake_get(path, params=None, timeout=15, with_cookie=True):
        q = params["quality"]
        calls.append(q)
        if q == "viper_clear":
            return {"status": 0, "errcode": 1001}
        return {
            "status": 1,
            "extName": "flac",
            "url": ["https://cdn.example.com/song.flac"],
            "backupUrl": [],
            "fileSize": 50_000_000,
            "bitRate": 1411000,
            "timeLength": 240,
        }

    monkeypatch.setattr(kugou_client, "_kugou_get", fake_get)
    res = kugou_client.resolve_song_url("abc123", preferred_quality="viper_clear", expected_duration=240)
    assert calls == ["viper_clear", "high"]
    assert res["quality"] == "high"
    assert res["ext"] == "flac"


def test_single_song_scrape_preview_and_apply(kugou_bound, app, client, admin_headers, monkeypatch):
    monkeypatch.setitem(app.config, "KUGOU_MEDIA_ORIGINS", ["https://img.example.com"])
    jpeg = _make_jpeg_bytes()
    with app.app_context():
        song = MediaFile(
            file_path="/music/pop/01. 晴天 - 周杰伦 [FLAC].flac",
            file_name="01. 晴天 - 周杰伦 [FLAC].flac",
            source_id="src-1",
            title="01. 晴天 - 周杰伦 [FLAC].flac",
            artist="Unknown Artist",
            album="Unknown Album",
            duration=269,
        )
        db.session.add(song)
        db.session.commit()
        song_id = song.id

    monkeypatch.setattr(
        kugou_client,
        "search_songs",
        lambda q, page=1, page_size=8: {
            "list": [
                {
                    "hash": "HASH1",
                    "albumId": "966846",
                    "title": "晴天",
                    "artist": "周杰伦",
                    "album": "叶惠美",
                    "duration": 269,
                    "year": "2003",
                    "coverUrl": "https://img.example.com/480.jpg",
                    "coverUrlHd": "https://img.example.com/800.jpg",
                }
            ]
        },
    )
    monkeypatch.setattr(
        kugou_client,
        "get_album_detail",
        lambda aid: {"albumName": "叶惠美", "year": "2003", "genre": "Pop", "coverUrl": "https://img.example.com/800.jpg"},
    )
    monkeypatch.setattr(kugou_client, "download_image_bytes", lambda url: (jpeg, "image/jpeg"))

    # Dry-run preview does not mutate DB
    r1 = client.post(f"/api/library/songs/{song_id}/scrape", json={"dryRun": True}, headers=admin_headers)
    assert r1.status_code == 200
    d1 = r1.get_json()["data"]
    assert d1["status"] == "preview"
    assert d1["previewPatch"]["title"] == "晴天"
    assert d1["previewPatch"]["artist"] == "周杰伦"
    assert d1["previewPatch"]["album"] == "叶惠美"

    # Apply scrape updates song + cover + writes audit log
    r2 = client.post(f"/api/library/songs/{song_id}/scrape", json={"dryRun": False, "mode": "fill_missing"}, headers=admin_headers)
    assert r2.status_code == 200
    d2 = r2.get_json()["data"]
    assert d2["status"] == "updated"
    assert d2["coverUpdated"] is True
    assert d2["song"]["title"] == "晴天"
    assert d2["song"]["artist"] == "周杰伦"
    assert d2["song"]["album"] == "叶惠美"
    assert d2["song"]["year"] == "2003"
    assert d2["auditId"] is not None

    with app.app_context():
        audit = db.session.get(MetadataEditAudit, d2["auditId"])
        assert audit is not None
        assert audit.mode == "scrape_db_only"


def test_directory_list_and_kugou_transfer_pipeline(kugou_bound, app, client, admin_headers, tmp_path, monkeypatch):
    monkeypatch.setitem(app.config, "KUGOU_ALLOW_TRANSFER", True)
    monkeypatch.setitem(app.config, "KUGOU_MEDIA_ORIGINS", ["https://cdn.example.com"])
    jpeg = _make_jpeg_bytes()
    music_dir = tmp_path / "cloud_root"
    music_dir.mkdir()
    with app.app_context():
        src = StorageSource(id="src-local-test", name="本地测试盘", type="local", status="connected")
        src.config = {"path": str(music_dir)}
        db.session.add(src)
        db.session.flush()
        source_id = src.id
        db.session.add(
            MediaFile(
                file_path="/华语/经典/test.mp3",
                file_name="test.mp3",
                source_id=source_id,
                title="test",
                artist="Unknown Artist",
            )
        )
        db.session.commit()

    # Directory listing
    r_dirs = client.get(f"/api/library/scrape/directories?sourceId={source_id}", headers=admin_headers)
    assert r_dirs.status_code == 200
    dirs = r_dirs.get_json()["data"]["list"]
    assert len(dirs) == 1
    assert dirs[0]["path"] == "/华语/经典"
    assert dirs[0]["missingMetaCount"] == 1

    # Kugou transfer pipeline (mock upstream URL + audio bytes)
    fake_audio = b"ID3" + b"\x00" * 8192
    monkeypatch.setattr(
        kugou_client,
        "_kugou_get",
        lambda *args, **kw: {
            "status": 1,
            "url": ["https://cdn.example.com/song.mp3"],
            "extName": "mp3",
            "downloadAllowed": True,
            "fileSize": len(fake_audio),
            "bitRate": 320000,
            "timeLength": 210,
        },
    )
    monkeypatch.setattr(kugou_client, "download_audio_bytes", lambda url, backup_urls=None, progress_cb=None: fake_audio)
    monkeypatch.setattr(kugou_client, "get_album_detail", lambda aid: {"albumName": "叶惠美", "year": "2003", "coverUrl": "https://img/c.jpg"})
    monkeypatch.setattr(kugou_client, "download_image_bytes", lambda url: (jpeg, "image/jpeg"))
    monkeypatch.setattr(kugou_client, "fetch_kugou_lyrics", lambda h, kw="": "[00:00.00]晴天")

    r_tr = client.post(
        "/api/kugou/transfer",
        json={
            "hash": "HASH_TEST",
            "title": "晴天",
            "artist": "周杰伦",
            "album": "叶惠美",
            "albumId": "966846",
            "sourceId": source_id,
            "targetPath": "/酷狗转存",
        },
        headers=admin_headers,
    )
    assert r_tr.status_code == 200
    task_id = r_tr.get_json()["data"]["id"]

    # Wait briefly for background transfer thread to complete
    final = None
    for _ in range(30):
        r_list = client.get("/api/kugou/transfers", headers=admin_headers)
        tasks = r_list.get_json()["data"]["list"]
        final = next((t for t in tasks if t["id"] == task_id), None)
        if final and final["status"] in ("completed", "failed"):
            break
        time.sleep(0.1)

    assert final is not None
    assert final["status"] == "completed", f"unexpected error: {final.get('error')}"
    assert final["resolvedQuality"] == "viper_clear"
    assert final["songId"] is not None
    saved_file = music_dir / "酷狗转存" / "周杰伦 - 晴天.mp3"
    assert saved_file.exists() and saved_file.stat().st_size > 4096


def test_lyrics_kugou_first_then_fallback(kugou_bound, app, client, admin_headers, monkeypatch):
    from app.services import lyrics_service

    # 1. KuGou returns synced LRC -> should return source='KuGou' without calling syncedlyrics
    synced_called = {"count": 0}

    def fake_synced(*args, **kwargs):
        synced_called["count"] += 1
        return "[00:01.00]Fallback Line"

    monkeypatch.setattr(lyrics_service.syncedlyrics, "search", fake_synced)
    monkeypatch.setattr(
        kugou_client,
        "fetch_kugou_lyrics",
        lambda song_hash="", keyword="", duration_sec=0: "\ufeff[00:01.50]对这个世界",
    )

    r1 = client.get("/api/lyrics/search?trackName=稻香&artist=周杰伦", headers=admin_headers)
    assert r1.status_code == 200
    d1 = r1.get_json()["data"]
    assert d1["status"] == "found"
    assert d1["source"] == "KuGou"
    assert "[00:01.50]对这个世界" in d1["lrcContent"]
    assert synced_called["count"] == 0

    # 2. KuGou misses -> should seamlessly fall back to original syncedlyrics providers
    monkeypatch.setattr(
        kugou_client,
        "fetch_kugou_lyrics",
        lambda song_hash="", keyword="", duration_sec=0: None,
    )
    r2 = client.get("/api/lyrics/search?trackName=OnlyFallbackSong&artist=Indie")
    assert r2.status_code == 200
    d2 = r2.get_json()["data"]
    assert d2["status"] == "found"
    assert d2["source"] == "Aggregated"
    assert "[00:01.00]Fallback Line" in d2["lrcContent"]
    assert synced_called["count"] >= 1


def test_webdav_directory_and_target_path_sanitization(app):
    from app.services import kugou_transfer_service

    with app.app_context():
        src = StorageSource(id="src-wd-test", name="天翼云测试", type="webdav", status="connected")
        src.config = {
            "host": "gameuniverse.top",
            "port": 81,
            "root": "/dav",
            "path": "/天翼铂金18T/我的音乐/酷狗音乐",
        }
        db.session.add(src)
        db.session.add_all([
            MediaFile(
                file_path="webdav://gameuniverse.top/天翼铂金18T/我的音乐/酷狗音乐/周杰伦 - 稻香.flac",
                file_name="周杰伦 - 稻香.flac",
                source_id="src-wd-test",
                title="稻香",
                artist="周杰伦",
            ),
            MediaFile(
                file_path="webdav://gameuniverse.top/天翼铂金18T/我的音乐/酷狗音乐/华语/林俊杰 - 江南.flac",
                file_name="林俊杰 - 江南.flac",
                source_id="src-wd-test",
                title="江南",
                artist="林俊杰",
            ),
        ])
        db.session.commit()

        dirs = metadata_scraper.list_scrape_directories("src-wd-test")
        paths = [d["path"] for d in dirs]
        assert paths == ["/", "/华语"]

        assert kugou_transfer_service._sanitize_target_path(
            "/webdav://gameuniverse.top/天翼铂金18T/我的音乐/酷狗音乐", src
        ) == "/"
        assert kugou_transfer_service._sanitize_target_path(
            "/webdav://gameuniverse.top/天翼铂金18T/我的音乐/酷狗音乐/华语", src
        ) == "/华语"


def test_kugou_accompany_dual_mkv_and_fallback(kugou_bound, app, client, admin_headers, monkeypatch):
    monkeypatch.setitem(app.config, "KUGOU_MEDIA_ORIGINS", ["https://cdn.example"])
    def fake_search(q, page=1, page_size=8):
        return {
            "list": [{
                "hash": "HASH_DEMO_01",
                "albumId": "493001",
                "albumAudioId": "40290044",
                "title": "忘记时间",
                "artist": "胡歌",
                "album": "蓝光",
                "duration": 272,
                "coverUrl": "https://img.example/cover.jpg",
            }]
        }

    def fake_get(path, params=None, timeout=15, with_cookie=True):
        if path == "/song/url" and (params or {}).get("quality") == "acappella":
            return {
                "status": 1,
                "url": ["https://cdn.example/dual.mkv"],
                "backupUrl": [],
                "extName": "mkv",
                "timeLength": 272,
                "fileSize": 13212788,
            }
        return {"status": 0}

    monkeypatch.setattr(kugou_client, "search_songs", fake_search)
    monkeypatch.setattr(kugou_client, "_kugou_get", fake_get)

    r = client.get("/api/kugou/accompany?title=忘记时间&artist=胡歌&duration=272", headers=admin_headers)
    assert r.status_code == 200
    d = r.get_json()["data"]
    assert d["mode"] == "dual_mkv"
    assert d["url"].startswith("/api/kugou/media/")
    assert d["accompanyTrackIndex"] == 0
    assert d["vocalTrackIndex"] == 1
    assert d["matched"]["hash"] == "HASH_DEMO_01"
    assert d["matched"]["coverUrl"] is None

    # Fallback to dsp_only when KuGou returns no stream
    monkeypatch.setattr(kugou_client, "_kugou_get", lambda *a, **kw: {"status": 0})
    r2 = client.get("/api/kugou/accompany?hash=UNKNOWN_HASH", headers=admin_headers)
    assert r2.status_code == 200
    assert r2.get_json()["data"]["mode"] == "dsp_only"


def test_kugou_comments_endpoint(kugou_bound, app, client, admin_headers, monkeypatch):
    monkeypatch.setitem(app.config, "KUGOU_MEDIA_ORIGINS", ["https://img.example"])
    monkeypatch.setattr(
        kugou_client,
        "search_songs",
        lambda q, page=1, page_size=5: {
            "list": [{"hash": "H1", "albumAudioId": "40290044", "title": "忘记时间", "artist": "胡歌"}]
        },
    )
    monkeypatch.setattr(
        kugou_client,
        "_kugou_get",
        lambda path, params=None, timeout=12, with_cookie=True: {
            "status": 1,
            "count": 202342,
            "str_count": "20w",
            "maxPage": 100,
            "list": [
                {
                    "id": 999,
                    "content": "经典永不过时",
                    "user_name": "乐迷",
                    "user_pic": "http://imge.kugou.com/a.jpg",
                    "like": {"count": 520},
                    "reply_num": 12,
                    "addtime": "2026-12-26 10:00:00",
                    "extdata": '{"city":"成都市"}',
                    "images": [
                        {"url": "http://img.example/pic.jpg"},
                        {"url": "http://webimg.bssdl.kugou.com/abc.jpg"},
                    ],
                }
            ],
        },
    )
    res = client.get("/api/kugou/comments?title=忘记时间&artist=胡歌&sort=hot", headers=admin_headers)
    assert res.status_code == 200
    d = res.get_json()["data"]
    assert d["count"] == 202342
    assert d["strCount"] == "20w"
    assert len(d["list"]) == 1
    assert d["list"][0]["content"] == "经典永不过时"
    assert d["list"][0]["location"] == "成都"
    assert d["list"][0]["likeCount"] == 520
    [image] = d["list"][0]["images"]
    assert image.startswith("/api/kugou/media/")
    assert d["list"][0]["userAvatar"] is None


def test_kugou_comment_replies_endpoint(kugou_bound, app, client, admin_headers, monkeypatch):
    monkeypatch.setattr(
        kugou_client,
        "_kugou_get",
        lambda path, params=None, timeout=12, with_cookie=True: {
            "status": 1,
            "comments_num": 49,
            "list": [
                {
                    "id": 774884187,
                    "pid": 0,
                    "content": "胡歌已婚//@晴空万里:原文",
                    "user_name": "星辰",
                    "user_pic": "http://imge.kugou.com/u1.jpg",
                    "like": {"count": 405},
                    "addtime": "2026-09-18 09:35:30",
                    "location": "江西",
                    "images": "",
                },
                {
                    "id": 775683639,
                    "pid": 774884187,
                    "content": "几年前的老图了//@星辰:胡歌已婚",
                    "user_name": "Lonesomeboa",
                    "user_pic": "http://imge.kugou.com/u2.jpg",
                    "like": {"count": 32},
                    "addtime": "2026-09-30 14:59:55",
                    "location": "福建",
                    "images": "",
                },
            ],
        },
    )
    res = client.get("/api/kugou/comments/replies?specialId=244531&tid=1239390065", headers=admin_headers)
    assert res.status_code == 200
    d = res.get_json()["data"]
    assert d["count"] == 49
    assert d["hasMore"] is True
    assert len(d["list"]) == 2
    assert d["list"][0]["content"] == "胡歌已婚"
    assert d["list"][0]["replyToUser"] == ""
    assert d["list"][1]["content"] == "几年前的老图了"
    assert d["list"][1]["replyToUser"] == "星辰"
    assert d["list"][1]["replyToContent"] == "胡歌已婚"


def test_external_sources_bind_test_unbind_and_short_circuit(kugou_owner, app, client, admin_headers, auth_headers, monkeypatch):
    # Test endpoint validates URL and calls kugou_client.test_connection
    bad = client.post("/api/external-sources/kugou/test", json={"baseUrl": "ftp://bad"}, headers=admin_headers)
    assert bad.status_code == 400

    monkeypatch.setattr(
        kugou_client,
        "test_connection",
        lambda url: {
            "online": True,
            "hasSessionCookie": True,
            "latencyMs": 14,
            "baseUrl": url,
            "error": None,
        },
    )

    ok_test = client.post(
        "/api/external-sources/kugou/test",
        json={"baseUrl": "http://127.0.0.1:13500/"},
        headers=admin_headers,
    )
    assert ok_test.status_code == 200
    assert ok_test.get_json()["data"]["online"] is True
    assert ok_test.get_json()["data"]["latencyMs"] == 14

    # Bind KuGou external source
    put_res = client.put(
        "/api/external-sources/kugou",
        json={"enabled": True, "baseUrl": "http://127.0.0.1:13500"},
        headers=admin_headers,
    )
    assert put_res.status_code == 200
    bound = put_res.get_json()["data"]
    assert bound["bound"] is True
    assert bound["baseUrl"] == "http://127.0.0.1:13500"
    with worker_actor(kugou_owner.id):
        assert kugou_client.is_kugou_enabled() is True

    # Only administrators receive provider configuration.
    admin_list = client.get("/api/external-sources?probe=0", headers=admin_headers).get_json()["data"]["list"]
    assert admin_list[0]["baseUrl"] == "http://127.0.0.1:13500"
    assert client.get("/api/external-sources?probe=0").status_code == 401
    user_list = client.get("/api/external-sources?probe=0", headers=auth_headers).get_json()["data"]["list"]
    assert user_list == []

    # Unbind -> immediately short-circuits search/comments/accompany without any network call!
    del_res = client.delete("/api/external-sources/kugou", headers=admin_headers)
    assert del_res.status_code == 200
    assert del_res.get_json()["data"]["bound"] is False
    assert kugou_client.is_kugou_enabled() is False

    def _fail_if_called(*args, **kwargs):
        raise AssertionError("network should be short-circuited when unbound")

    monkeypatch.setattr(kugou_client, "_kugou_get", _fail_if_called)
    with worker_actor(kugou_owner.id):
        assert kugou_client.search_songs("周杰伦")["list"] == []
        assert kugou_client.fetch_kugou_lyrics(keyword="稻香") is None
        assert kugou_client.resolve_accompaniment(title="稻香")["mode"] == "dsp_only"
        assert kugou_client.fetch_song_comments(title="稻香")["list"] == []
