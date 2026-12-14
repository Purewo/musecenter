"""Upload history API tests."""

import io

import pytest

from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.upload_history import UploadHistory


def _make_minimal_mp3():
    header = b'\xff\xfb\x90\x04'
    padding = b'\x00' * 413
    return header + padding


@pytest.fixture
def local_source(tmp_path, db):
    src = StorageSource(
        id='src-local-history',
        name='Local Upload History',
        type='local',
        status='connected',
        config_json=f'{{"path": "{tmp_path.as_posix()}"}}',
    )
    db.session.add(src)
    db.session.commit()
    return src, tmp_path


@pytest.fixture
def media_row(db):
    src = StorageSource(
        id='src-history-media',
        name='Local Media',
        type='local',
        status='connected',
        config_json='{"path": "/tmp"}',
    )
    db.session.add(src)
    db.session.flush()
    m = MediaFile(file_path='/m.mp3', source_id=src.id, file_name='m.mp3', title='M')
    db.session.add(m)
    db.session.commit()
    return m


def test_song_upload_success_records_history(client, local_source, admin_headers, db):
    src, _ = local_source
    resp = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(_make_minimal_mp3()), 'ok.mp3'),
            'sourceId': src.id,
            'path': '/',
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 200

    rows = UploadHistory.query.all()
    assert len(rows) == 1
    h = rows[0]
    assert h.kind == 'song'
    assert h.status == 'success'
    assert h.filename == 'ok.mp3'
    assert h.song_id is not None
    assert h.source_id == src.id
    assert h.target_path == '/ok.mp3'
    assert h.error is None


def test_song_upload_failure_records_history(client, local_source, admin_headers):
    src, _ = local_source
    resp = client.post(
        '/api/library/songs/upload',
        data={
            'file': (io.BytesIO(b'x'), 'bad.exe'),
            'sourceId': src.id,
        },
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 400

    rows = UploadHistory.query.all()
    assert len(rows) == 1
    assert rows[0].kind == 'song'
    assert rows[0].status == 'failed'
    assert rows[0].filename == 'bad.exe'
    assert 'unsupported format' in (rows[0].error or '')


def test_lyrics_upload_success_records_history(client, media_row, admin_headers):
    resp = client.post(
        f'/api/library/songs/{media_row.id}/lyrics',
        json={'lrcContent': '[00:00.00]hello\n'},
        headers=admin_headers,
    )
    assert resp.status_code == 200

    rows = UploadHistory.query.filter_by(kind='lyrics').all()
    assert len(rows) == 1
    assert rows[0].status == 'success'
    assert rows[0].song_id == media_row.id
    assert rows[0].file_size > 0


def test_lyrics_upload_failure_records_history(client, media_row, admin_headers):
    resp = client.post(
        f'/api/library/songs/{media_row.id}/lyrics',
        json={'lrcContent': '   '},
        headers=admin_headers,
    )
    assert resp.status_code == 400

    rows = UploadHistory.query.filter_by(kind='lyrics').all()
    assert len(rows) == 1
    assert rows[0].status == 'failed'
    assert 'empty' in (rows[0].error or '')


def test_list_history_filters_and_paginates(client, admin_headers, db):
    for i in range(3):
        db.session.add(UploadHistory(kind='song', status='success', filename=f's{i}.mp3'))
    for i in range(2):
        db.session.add(UploadHistory(kind='lyrics', status='failed', filename=f'l{i}.lrc', error='boom'))
    db.session.commit()

    resp = client.get('/api/library/uploads', headers=admin_headers)
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['total'] == 5

    resp = client.get('/api/library/uploads?kind=song', headers=admin_headers)
    body = resp.get_json()
    assert body['data']['total'] == 3
    assert all(r['kind'] == 'song' for r in body['data']['items'])

    resp = client.get('/api/library/uploads?status=failed', headers=admin_headers)
    body = resp.get_json()
    assert body['data']['total'] == 2

    resp = client.get('/api/library/uploads?pageSize=2&page=1', headers=admin_headers)
    body = resp.get_json()
    assert len(body['data']['items']) == 2


def test_delete_single_history_keeps_song(client, admin_headers, db, media_row):
    h = UploadHistory(kind='song', status='success', filename='keep.mp3', song_id=media_row.id)
    db.session.add(h)
    db.session.commit()
    hid = h.id

    resp = client.delete(f'/api/library/uploads/{hid}', headers=admin_headers)
    assert resp.status_code == 200
    assert UploadHistory.query.get(hid) is None
    assert db.session.get(MediaFile, media_row.id) is not None


def test_delete_history_404(client, admin_headers):
    resp = client.delete('/api/library/uploads/9999', headers=admin_headers)
    assert resp.status_code == 404


def test_clear_all_history(client, admin_headers, db):
    for i in range(3):
        db.session.add(UploadHistory(kind='song', status='success', filename=f's{i}.mp3'))
    db.session.commit()

    resp = client.delete('/api/library/uploads', headers=admin_headers)
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['deleted'] == 3
    assert UploadHistory.query.count() == 0


def test_clear_history_with_filter(client, admin_headers, db):
    db.session.add(UploadHistory(kind='song', status='success', filename='s.mp3'))
    db.session.add(UploadHistory(kind='lyrics', status='failed', filename='l.lrc', error='e'))
    db.session.commit()

    resp = client.delete('/api/library/uploads?kind=lyrics', headers=admin_headers)
    body = resp.get_json()
    assert body['data']['deleted'] == 1
    remaining = UploadHistory.query.all()
    assert len(remaining) == 1
    assert remaining[0].kind == 'song'


def test_history_endpoints_require_admin(client, auth_headers):
    assert client.get('/api/library/uploads', headers=auth_headers).status_code == 403
    assert client.delete('/api/library/uploads', headers=auth_headers).status_code == 403
    assert client.delete('/api/library/uploads/1', headers=auth_headers).status_code == 403
