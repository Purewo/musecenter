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
