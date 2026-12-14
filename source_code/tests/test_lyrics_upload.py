"""Lyrics upload/delete API tests (pytest + JWT-aware)."""

import io

import pytest

from app.extensions import db
from app.models.media import MediaFile
from app.utils.cache import read_lyrics_file

SAMPLE_LRC = """[00:00.00] Test Song
[00:05.00] First line of lyrics
[00:10.00] Second line of lyrics
"""


@pytest.fixture(autouse=True)
def isolated_lyrics_cache(app, tmp_path, monkeypatch):
    monkeypatch.setitem(app.config, 'CACHE_DIR', str(tmp_path))
    monkeypatch.setattr('app.services.lyrics_service.syncedlyrics.search',
                        lambda *args, **kwargs: (_ for _ in ()).throw(AssertionError('No network allowed')))


@pytest.fixture
def media_id(default_user):
    media = MediaFile(
        source_id='src-1',
        file_path='/music/lyrics-test.mp3',
        file_name='lyrics-test.mp3',
        title='Lyrics Test Song',
        artist='Test Artist',
    )
    db.session.add(media)
    db.session.commit()
    return media.id


def test_upload_lyrics_json(client, media_id, admin_headers):
    resp = client.post(
        f'/api/library/songs/{media_id}/lyrics',
        json={'lrcContent': SAMPLE_LRC},
        headers=admin_headers,
    )
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['lyricsSource'] == 'manual'
    assert body['data']['lyricsId'] is not None

    media = db.session.get(MediaFile, media_id)
    assert media.manual_lyrics_id is not None
    assert media.lyrics_source == 'manual'


def test_upload_lyrics_multipart(client, media_id, admin_headers):
    resp = client.post(
        f'/api/library/songs/{media_id}/lyrics',
        data={'lyrics': (io.BytesIO(SAMPLE_LRC.encode()), 'song.lrc')},
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['lyricsSource'] == 'manual'


def test_upload_lyrics_rejects_invalid_extension(client, media_id, admin_headers):
    resp = client.post(
        f'/api/library/songs/{media_id}/lyrics',
        data={'lyrics': (io.BytesIO(b'content'), 'song.mp3')},
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 400
    assert resp.get_json()['code'] == 40001


def test_upload_lyrics_rejects_empty_content(client, media_id, admin_headers):
    resp = client.post(
        f'/api/library/songs/{media_id}/lyrics',
        json={'lrcContent': ''},
        headers=admin_headers,
    )
    assert resp.status_code == 400
    assert resp.get_json()['code'] == 40001


def test_delete_lyrics(client, media_id, admin_headers):
    # Upload first
    client.post(
        f'/api/library/songs/{media_id}/lyrics',
        json={'lrcContent': SAMPLE_LRC},
        headers=admin_headers,
    )

    # Delete
    resp = client.delete(
        f'/api/library/songs/{media_id}/lyrics',
        headers=admin_headers,
    )
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['removedManualLyrics'] is True
    assert body['data']['lyricsSource'] == 'none'

    media = db.session.get(MediaFile, media_id)
    assert media.manual_lyrics_id is None


def test_fetch_returns_manual_lyrics(client, media_id, admin_headers):
    # Upload lyrics
    client.post(
        f'/api/library/songs/{media_id}/lyrics',
        json={'lrcContent': SAMPLE_LRC},
        headers=admin_headers,
    )

    # Fetch should return manual lyrics without hitting external sources
    resp = client.get(f'/api/lyrics/fetch?trackId={media_id}')
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['data']['status'] == 'found'
    assert body['data']['source'] == 'Manual'
    assert 'First line of lyrics' in body['data']['lrcContent']


def test_upload_requires_admin(client, media_id, auth_headers):
    resp = client.post(
        f'/api/library/songs/{media_id}/lyrics',
        json={'lrcContent': SAMPLE_LRC},
        headers=auth_headers,
    )
    assert resp.status_code == 403
    assert resp.get_json()['code'] == 41003


def test_upload_requires_authentication(client, media_id):
    resp = client.post(
        f'/api/library/songs/{media_id}/lyrics',
        json={'lrcContent': SAMPLE_LRC},
    )
    assert resp.status_code == 401
    assert resp.get_json()['code'] == 41001


@pytest.mark.parametrize('content', [SAMPLE_LRC, '  Plain lyrics\nwww. legal line\n????  ', 'a' * (500 * 1024)], ids=['lrc', 'plain', 'limit'])
@pytest.mark.parametrize('file_upload', [False, True])
def test_round_trip_exact_text(client, media_id, admin_headers, content, file_upload):
    kwargs = {'data': {'lyrics': (io.BytesIO(content.encode('utf-8')), 'song.txt')}} if file_upload else {'json': {'lrcContent': content}}
    response = client.post(f'/api/library/songs/{media_id}/lyrics', headers=admin_headers, **kwargs)
    assert response.status_code == 200
    db.session.remove()  # force read from committed DB, not the previous ORM identity
    result = client.get(f'/api/lyrics/fetch?trackId={media_id}').get_json()['data']
    assert result['lrcContent'] == content
    assert result['source'] == 'Manual'
    assert result['format'] == ('lrc' if content == SAMPLE_LRC else 'text')


@pytest.mark.parametrize('payload', [[], ['x'], {'lrcContent': 42}, {'lrcContent': True}, {'lrcContent': {}}, {'lrcContent': None}, {'lrcContent': '  '}, {'lrcContent': 'x' * (500 * 1024 + 1)}, {'lrcContent': '\u6b4c' * 170667}, {'lrcContent': '\ud800'}, {'lrcContent': 'x\x00y'}])
def test_invalid_json_preserves_old(client, media_id, admin_headers, payload):
    url = f'/api/library/songs/{media_id}/lyrics'
    assert client.post(url, json={'lrcContent': SAMPLE_LRC}, headers=admin_headers).status_code == 200
    response = client.post(url, json=payload, headers=admin_headers)
    assert response.status_code == 400
    assert response.get_json()['code'] == 40001
    assert client.get(f'/api/lyrics/fetch?trackId={media_id}').get_json()['data']['lrcContent'] == SAMPLE_LRC


@pytest.mark.parametrize('raw,filename', [(b'\xff\xfeoops', 'x.txt'), (b'\x00text', 'x.txt'), (b' ', 'x.lrc'), (b'a' * 512001, 'x.lrc'), (b'text', 'x.exe'), (b'', 'x.txt')], ids=['encoding', 'nul', 'blank', 'size', 'extension', 'empty'])
def test_invalid_files(client, media_id, admin_headers, raw, filename):
    response = client.post(f'/api/library/songs/{media_id}/lyrics', headers=admin_headers,
                           data={'lyrics': (io.BytesIO(raw), filename)})
    assert response.status_code == 400
    assert response.get_json()['code'] == 40001
    assert db.session.get(MediaFile, media_id).manual_lyrics_id is None


@pytest.mark.parametrize('failure', ['file', 'none', 'commit'])
def test_save_failure_preserves_old(client, media_id, admin_headers, monkeypatch, failure):
    url = f'/api/library/songs/{media_id}/lyrics'
    client.post(url, json={'lrcContent': SAMPLE_LRC}, headers=admin_headers)
    def fail(*args, **kwargs):
        raise OSError('injected failure')
    if failure == 'commit':
        monkeypatch.setattr(db.session, 'commit', fail)
    else:
        monkeypatch.setattr('app.api.library.save_lyrics_file', fail if failure == 'file' else lambda _: None)
    response = client.post(url, json={'lrcContent': 'replacement'}, headers=admin_headers)
    assert response.status_code == 500
    assert response.get_json()['code'] == 50000
    assert client.get(f'/api/lyrics/fetch?trackId={media_id}').get_json()['data']['lrcContent'] == SAMPLE_LRC


def test_delete_failure_preserves_old(client, media_id, admin_headers, monkeypatch):
    url = f'/api/library/songs/{media_id}/lyrics'
    client.post(url, json={'lrcContent': SAMPLE_LRC}, headers=admin_headers)
    def fail():
        raise RuntimeError('injected commit failure')
    monkeypatch.setattr(db.session, 'commit', fail)
    assert client.delete(url, headers=admin_headers).status_code == 500
    assert client.get(f'/api/lyrics/fetch?trackId={media_id}').get_json()['data']['lrcContent'] == SAMPLE_LRC


@pytest.mark.parametrize('headers_fixture,status', [('anon_headers', 401), ('auth_headers', 403)])
def test_delete_permission(client, media_id, headers_fixture, status, request):
    assert client.delete(f'/api/library/songs/{media_id}/lyrics', headers=request.getfixturevalue(headers_fixture)).status_code == status


def test_atomic_file_failure(app, monkeypatch):
    from app.utils.cache import save_lyrics_file
    lyric_id = save_lyrics_file('existing')
    def fail(*args):
        raise OSError('injected replace failure')
    monkeypatch.setattr('app.utils.cache.os.replace', fail)
    with pytest.raises(OSError):
        save_lyrics_file('existing')
    assert read_lyrics_file(lyric_id) == 'existing'
    from pathlib import Path
    assert len(list(Path(app.config['CACHE_DIR']).rglob('*.*'))) == 1


def test_bom_and_missing_song(client, media_id, admin_headers):
    response = client.post(f'/api/library/songs/{media_id}/lyrics', headers=admin_headers,
                           data={'lyrics': (io.BytesIO(b'\xef\xbb\xbf' + SAMPLE_LRC.encode()), 'song.LRC')})
    assert response.status_code == 200
    assert client.get(f'/api/lyrics/fetch?trackId={media_id}').json['data']['lrcContent'] == SAMPLE_LRC
    assert client.post('/api/library/songs/999999/lyrics', json={'lrcContent': 'x'}, headers=admin_headers).status_code == 404


def test_application_recreation_reads_committed_lyrics(tmp_path):
    from app import create_app
    from config import Config
    from app.models.user import User
    from app.utils.jwt import encode_token
    class PersistentTestConfig(Config):
        TESTING = True
        HEALTH_MONITOR_ENABLED = False
        RATELIMIT_ENABLED = False
        SECRET_KEY = JWT_SECRET_KEY = 'isolated-test-secret'
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'restart.db').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')
    first = create_app(PersistentTestConfig)
    with first.app_context():
        db.session.add(User(id='restart-admin', username='restart-admin', role='admin'))
        song = MediaFile(source_id='isolated', file_path='/fake/song.mp3', file_name='song.mp3', title='Restart')
        db.session.add(song)
        db.session.commit()
        song_id = song.id
        token = encode_token('restart-admin', 'admin')
        response = first.test_client().post(f'/api/library/songs/{song_id}/lyrics', json={'lrcContent': SAMPLE_LRC}, headers={'Authorization': 'Bearer ' + token})
        assert response.status_code == 200
        db.session.remove()
        db.engine.dispose()
    second = create_app(PersistentTestConfig)
    response = second.test_client().get(f'/api/lyrics/fetch?trackId={song_id}')
    assert response.status_code == 200
    assert response.json['data']['lrcContent'] == SAMPLE_LRC
    with second.app_context():
        db.session.remove()
        db.engine.dispose()
