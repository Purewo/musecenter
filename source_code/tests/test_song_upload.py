"""Song upload API tests."""

import io
import os
import struct

import pytest

from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.upload_history import UploadHistory


def _make_minimal_mp3():
    """Create a minimal valid MP3 frame (silence, for testing only)."""
    # MPEG1 Layer3 128kbps 44100Hz stereo frame header: 0xFFFB9004
    header = b'\xff\xfb\x90\x04'
    # Frame size for 128kbps @ 44100Hz = 417 bytes (including header)
    padding = b'\x00' * 413
    return header + padding


@pytest.fixture
def local_source(tmp_path, db):
    src = StorageSource(
        id='src-local-upload',
        name='Local Upload Test',
        type='local',
        status='connected',
        config_json=f'{{"path": "{tmp_path.as_posix()}"}}',
    )
    db.session.add(src)
    db.session.commit()
    return src, tmp_path


@pytest.fixture
def webdav_source(db):
    src = StorageSource(
        id='src-webdav-upload',
        name='WebDAV Upload Test',
        type='webdav',
        status='connected',
        config_json='{"host":"localhost","port":80,"secure":false,"username":"u","password":"p","path":"/"}',
    )
    db.session.add(src)
    db.session.commit()
    return src


def test_upload_song_to_local(client, local_source, admin_headers):
    src, tmp_path = local_source
    mp3_data = _make_minimal_mp3()

    resp = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(mp3_data), 'test-song.mp3'),
            'sourceId': src.id,
            'path': '/',
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 200
    body = resp.get_json()
    assert type(body['code']) is int and body['code'] == 20000
    assert body['data']['sourceId'] == src.id
    assert body['data']['filePath'] == '/test-song.mp3'

    # File actually written to disk
    assert os.path.exists(tmp_path / 'test-song.mp3')

    # MediaFile record created
    media = MediaFile.query.filter_by(source_id=src.id, file_path='/test-song.mp3').first()
    assert media is not None
    assert media.file_size == len(mp3_data)


def test_upload_write_failure_returns_explicit_failure_contract(
    client, local_source, admin_headers, monkeypatch
):
    src, _ = local_source

    class FailingAdapter:
        def write_file(self, path, data):
            return False, 'simulated remote failure'

    monkeypatch.setattr(
        'app.services.library_uploads.StorageEngine.get_adapter',
        lambda *_args: FailingAdapter(),
    )

    resp = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(_make_minimal_mp3()), 'remote-failure.mp3'),
            'sourceId': src.id,
            'path': '/',
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )

    body = resp.get_json()
    assert resp.status_code == 400
    assert type(body['code']) is int and body['code'] == 50001
    assert body['data'] is None
    assert body['message'] == 'write failed: simulated remote failure'
    assert MediaFile.query.filter_by(
        source_id=src.id, file_path='/remote-failure.mp3'
    ).first() is None
    history = UploadHistory.query.one()
    assert history.status == 'failed' and history.song_id is None
    assert history.error == body['message']


def test_upload_rejects_unsupported_format(client, local_source, admin_headers):
    src, _ = local_source
    resp = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(b'not audio'), 'file.exe'),
            'sourceId': src.id,
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 400
    assert resp.get_json()['code'] == 40001


def test_upload_rejects_missing_source(client, admin_headers):
    mp3_data = _make_minimal_mp3()
    resp = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(mp3_data), 'test.mp3'),
            'sourceId': 'nonexistent',
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 404
    assert resp.get_json()['code'] == 40002


def test_upload_rejects_unsupported_source_type(client, admin_headers, db):
    src = StorageSource(
        id='src-smb-nope',
        name='SMB Source',
        type='smb',
        status='connected',
        config_json='{}',
    )
    db.session.add(src)
    db.session.commit()

    mp3_data = _make_minimal_mp3()
    resp = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(mp3_data), 'test.mp3'),
            'sourceId': 'src-smb-nope',
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 400
    assert resp.get_json()['code'] == 50001


def test_upload_requires_admin(client, local_source, auth_headers):
    src, _ = local_source
    mp3_data = _make_minimal_mp3()
    resp = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(mp3_data), 'test.mp3'),
            'sourceId': src.id,
        },
        content_type='multipart/form-data',
        headers=auth_headers,
    )
    assert resp.status_code == 403
    assert resp.get_json()['code'] == 41003


def test_upload_requires_authentication(client, local_source):
    src, _ = local_source
    mp3_data = _make_minimal_mp3()
    resp = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(mp3_data), 'test.mp3'),
            'sourceId': src.id,
        },
        content_type='multipart/form-data',
    )
    assert resp.status_code == 401
    assert resp.get_json()['code'] == 41001


def test_upload_duplicate_file_rejected(client, local_source, admin_headers):
    src, tmp_path = local_source
    mp3_data = _make_minimal_mp3()

    # First upload
    resp1 = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(mp3_data), 'dup.mp3'),
            'sourceId': src.id,
            'path': '/',
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp1.status_code == 200

    # Second upload same filename → rejected (file exists)
    resp2 = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(mp3_data), 'dup.mp3'),
            'sourceId': src.id,
            'path': '/',
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp2.status_code == 400


def test_batch_upload_all_success(client, local_source, admin_headers):
    src, tmp_path = local_source
    mp3_data = _make_minimal_mp3()

    resp = client.post(
        '/api/library/songs/upload',
        data={
            'files': [
                (io.BytesIO(mp3_data), 'a.mp3'),
                (io.BytesIO(mp3_data), 'b.mp3'),
                (io.BytesIO(mp3_data), 'c.mp3'),
            ],
            'sourceId': src.id,
            'path': '/',
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    data = body['data']
    assert data['total'] == 3
    assert data['successCount'] == 3
    assert data['failedCount'] == 0
    assert len(data['ok']) == 3
    assert {item['filename'] for item in data['ok']} == {'a.mp3', 'b.mp3', 'c.mp3'}

    for name in ('a.mp3', 'b.mp3', 'c.mp3'):
        assert os.path.exists(tmp_path / name)


def test_batch_upload_partial_failure(client, local_source, admin_headers):
    """混合合法/非法格式：合法的应成功，非法的应在 failed 列表里，整体 200。"""
    src, tmp_path = local_source
    mp3_data = _make_minimal_mp3()

    resp = client.post(
        '/api/library/songs/upload',
        data={
            'files': [
                (io.BytesIO(mp3_data), 'good.mp3'),
                (io.BytesIO(b'nope'), 'bad.exe'),
            ],
            'sourceId': src.id,
            'path': '/',
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 200
    body = resp.get_json()
    assert type(body['code']) is int and body['code'] == 20000
    data = body['data']
    assert data['total'] == 2
    assert data['successCount'] == 1
    assert data['failedCount'] == 1
    assert data['ok'][0]['filename'] == 'good.mp3'
    assert data['failed'][0]['filename'] == 'bad.exe'
    assert 'unsupported format' in data['failed'][0]['error']

    from app.models.upload_history import UploadHistory
    rows = UploadHistory.query.order_by(UploadHistory.id).all()
    assert len(rows) == 2
    assert {r.status for r in rows} == {'success', 'failed'}


def test_batch_upload_missing_source_fails_all(client, admin_headers):
    """sourceId 缺失：整批失败，每个文件单独落一条 history。"""
    mp3_data = _make_minimal_mp3()
    resp = client.post(
        '/api/library/songs/upload',
        data={
            'files': [
                (io.BytesIO(mp3_data), 'x.mp3'),
                (io.BytesIO(mp3_data), 'y.mp3'),
            ],
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 400

    from app.models.upload_history import UploadHistory
    rows = UploadHistory.query.all()
    assert len(rows) == 2
    assert all(r.status == 'failed' for r in rows)
    assert {r.filename for r in rows} == {'x.mp3', 'y.mp3'}


def test_single_file_path_unchanged(client, local_source, admin_headers):
    """老的 file 字段路径返回结构必须保持向后兼容（无 ok/failed 包装）。"""
    src, _ = local_source
    resp = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(_make_minimal_mp3()), 'legacy.mp3'),
            'sourceId': src.id,
            'path': '/',
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 200
    data = resp.get_json()['data']
    assert 'id' in data
    assert 'ok' not in data
    assert 'failed' not in data
