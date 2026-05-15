"""Song cover upload/delete API tests (pytest + JWT-aware)."""

import base64
import io
import os

import pytest

from app.extensions import db
from app.models.media import MediaFile
from app.utils.cache import get_cache_path, save_cover_to_cache

PNG_BASE64 = (
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8'
    '/w8AAgMBgJ9l9Z8AAAAASUVORK5CYII='
)


@pytest.fixture
def fixtures(default_user):
    embedded_cover_data = f'data:image/png;base64,{PNG_BASE64}'
    embedded_cover_id = save_cover_to_cache(
        embedded_cover_data, source='embedded', entity='songs'
    )

    media = MediaFile(
        source_id='src-1',
        file_path='/music/test-song.mp3',
        file_name='test-song.mp3',
        title='Song With Cover',
        cover_id=embedded_cover_id,
        cover_source='embedded',
    )
    db.session.add(media)
    db.session.commit()

    return {'media_id': media.id, 'embedded_cover_id': embedded_cover_id}


def test_upload_song_cover_sets_manual_cover(app, client, fixtures, admin_headers):
    png_bytes = base64.b64decode(PNG_BASE64)
    media_id = fixtures['media_id']

    resp = client.post(
        f'/api/library/songs/{media_id}/cover',
        data={'cover': (io.BytesIO(png_bytes), 'cover.png')},
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['coverSource'] == 'manual'
    assert body['data']['coverUrl'].startswith('/api/library/covers/')

    media = db.session.get(MediaFile, media_id)
    assert media.manual_cover_id is not None
    assert media.cover_source == 'manual'

    manual_dir = get_cache_path('manual', 'songs')
    assert any(name.startswith(media.manual_cover_id) for name in os.listdir(manual_dir))


def test_delete_manual_cover_falls_back_to_embedded(client, fixtures, admin_headers):
    media_id = fixtures['media_id']
    media = db.session.get(MediaFile, media_id)
    media.manual_cover_id = 'manual-cover-id'
    media.cover_source = 'manual'
    db.session.commit()

    resp = client.delete(
        f'/api/library/songs/{media_id}/cover',
        headers=admin_headers,
    )
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['removedManualCover'] is True
    assert body['data']['coverSource'] == 'embedded'
    assert body['data']['coverUrl'] == f'/api/library/covers/{fixtures["embedded_cover_id"]}'


def test_upload_song_cover_rejects_non_image(client, fixtures, admin_headers):
    resp = client.post(
        f'/api/library/songs/{fixtures["media_id"]}/cover',
        data={'cover': (io.BytesIO(b'hello'), 'cover.txt')},
        content_type='multipart/form-data',
        headers=admin_headers,
    )
    assert resp.status_code == 400
    assert resp.get_json()['code'] == 40001


def test_upload_requires_admin(client, fixtures, auth_headers):
    png_bytes = base64.b64decode(PNG_BASE64)
    resp = client.post(
        f'/api/library/songs/{fixtures["media_id"]}/cover',
        data={'cover': (io.BytesIO(png_bytes), 'cover.png')},
        content_type='multipart/form-data',
        headers=auth_headers,
    )
    assert resp.status_code == 403
    assert resp.get_json()['code'] == 41003


def test_upload_requires_authentication(client, fixtures):
    png_bytes = base64.b64decode(PNG_BASE64)
    resp = client.post(
        f'/api/library/songs/{fixtures["media_id"]}/cover',
        data={'cover': (io.BytesIO(png_bytes), 'cover.png')},
        content_type='multipart/form-data',
    )
    assert resp.status_code == 401
    assert resp.get_json()['code'] == 41001
