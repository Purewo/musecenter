"""Player streaming API tests (pytest + JWT-aware)."""

from unittest.mock import patch, Mock

import pytest

from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource


class FakeRequestsResponse:
    def __init__(self, status_code=200, headers=None, chunks=None, text=''):
        self.status_code = status_code
        self.headers = headers or {}
        self._chunks = chunks or [b'test-audio-bytes']
        self.text = text
        self.closed = False

    def iter_content(self, chunk_size=8192):
        for chunk in self._chunks:
            yield chunk

    def close(self):
        self.closed = True


class FakeAdapter:
    def __init__(self, upstream):
        self.upstream = upstream

    def get_stream_response(self, path, range_header=None):
        return self.upstream


@pytest.fixture
def media_id():
    source = StorageSource(
        id='src-1', name='Test Source', type='webdav', status='connected',
    )
    source.config = {
        'host': 'example.com', 'port': 80, 'secure': False,
        'username': 'fixture-user', 'password': 'fixture-password', 'root': '/', 'path': '/',
    }
    db.session.add(source)

    media = MediaFile(
        source_id='src-1',
        file_path='webdav://example.com/test.flac',
        file_name='test.flac',
        title='Test Song',
        mime_type='audio/x-flac',
    )
    db.session.add(media)
    db.session.commit()
    return media.id


def _patch_adapter(upstream):
    return patch(
        'app.services.player_service.StorageEngine.get_adapter',
        return_value=FakeAdapter(upstream),
    )


def test_proxy_stream_returns_audio_bytes(client, media_id):
    upstream = FakeRequestsResponse(
        status_code=200,
        headers={'Content-Type': 'audio/x-flac', 'Content-Length': '8', 'Accept-Ranges': 'bytes'},
        chunks=[b'fLaC1234'],
    )
    with _patch_adapter(upstream):
        resp = client.get(f'/api/player/stream?id={media_id}&mode=proxy')

    assert resp.status_code == 200
    assert resp.headers['Content-Type'].startswith('audio/x-flac')
    assert resp.data.startswith(b'fLaC')


def test_redirect_mode_returns_302_when_upstream_redirects(client, media_id, monkeypatch):
    upstream = FakeRequestsResponse(
        status_code=302,
        headers={'Location': 'https://cdn.example.com/test.flac'},
    )
    upstream.url = 'https://storage.example.com/music'
    final = FakeRequestsResponse(headers={'Content-Length': '8'}, chunks=[b'fLaC1234'])
    final.url = 'https://cdn.example.com/test.flac'
    from app.services import song_share_media
    session = Mock()
    session.get.return_value = final
    monkeypatch.setattr(song_share_media.requests, 'Session', lambda: session)
    monkeypatch.setattr(song_share_media.socket, 'getaddrinfo', lambda *a, **kw: [(2, 1, 6, '', ('8.8.8.8', 443))])
    with _patch_adapter(upstream):
        resp = client.get(
            f'/api/player/stream?id={media_id}&mode=redirect',
            follow_redirects=False,
        )
    assert resp.status_code == 302
    assert resp.headers['Location'] == 'https://cdn.example.com/test.flac'


def test_redirect_mode_proxies_when_upstream_is_200(client, media_id):
    upstream = FakeRequestsResponse(
        status_code=200,
        headers={'Content-Type': 'audio/x-flac'},
        chunks=[b'fLaC5678'],
    )
    with _patch_adapter(upstream):
        resp = client.get(f'/api/player/stream?id={media_id}&mode=redirect')

    assert resp.status_code == 200
    assert resp.data.startswith(b'fLaC')


def test_proxy_range_preserves_partial_response(client, media_id):
    upstream = FakeRequestsResponse(
        status_code=206,
        headers={'Content-Type': 'audio/x-flac', 'Content-Length': '4',
                 'Content-Range': 'bytes 2-5/16', 'Accept-Ranges': 'bytes'},
        chunks=[b'aC12'],
    )
    with patch('app.services.player_service.StorageEngine.get_adapter') as factory:
        adapter = factory.return_value
        adapter.get_stream_response.return_value = upstream
        response = client.get(f'/api/player/stream?id={media_id}&mode=proxy',
                              headers={'Range': 'bytes=2-5'})
        assert response.status_code == 206 and response.data == b'aC12'
        assert response.headers['Content-Range'] == 'bytes 2-5/16'
        assert response.headers['Content-Length'] == '4'
        adapter.get_stream_response.assert_called_once_with('webdav://example.com/test.flac', 'bytes=2-5')


def test_local_range_uses_only_synthetic_file(client, tmp_path, db):
    fixture = tmp_path / 'synthetic.flac'
    fixture.write_bytes(b'fLaC123456789abc')
    source = StorageSource(id='synthetic-local', name='Synthetic only', type='local', status='connected')
    source.config = {'path': str(tmp_path)}
    db.session.add(source)
    media = MediaFile(source_id=source.id, file_path='/synthetic.flac', file_name='synthetic.flac',
                      mime_type='audio/x-flac')
    db.session.add(media)
    db.session.commit()
    response = client.get(f'/api/player/stream?id={media.id}&mode=proxy', headers={'Range': 'bytes=2-5'})
    assert response.status_code == 206 and response.data == b'aC12'
    assert response.headers['Content-Range'] == 'bytes 2-5/16'
    assert response.headers['Content-Length'] == '4'
