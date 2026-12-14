"""Synthetic media only; no private storage, socket connection or browser."""
import io
import socket
import wave
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from flask import Response

from app.extensions import db
from app.models.media import MediaFile
from app.models.song_share import SongShare
from app.models.storage import StorageSource
from app.services import song_share_service as shares
from app.services import song_share_media as media_service
from app.services.storage_engine import SMBAdapter, SFTPAdapter, WebDAVAdapter


@pytest.fixture(autouse=True)
def isolated(monkeypatch, app, tmp_path):
    clock = {'now': 1800000000}
    monkeypatch.setattr(shares, 'now_epoch', lambda: clock['now'])
    monkeypatch.setattr(socket.socket, 'connect', lambda *a, **kw: pytest.fail('network forbidden'))
    monkeypatch.setitem(app.config, 'CACHE_DIR', str(tmp_path / 'cache'))
    return clock


@pytest.fixture
def make_share(client, auth_headers, tmp_path):
    def make(source_type='local', path=None):
        out = io.BytesIO()
        with wave.open(out, 'wb') as audio:
            audio.setnchannels(1)
            audio.setsampwidth(2)
            audio.setframerate(8000)
            audio.writeframes(b'\x00\x01' * 128)
        raw = out.getvalue()
        fixture = tmp_path / 'synthetic.wav'
        fixture.write_bytes(raw)
        source = StorageSource(id='media-fixture', name='Never external', type=source_type, status='connected')
        source.config = {'path': str(tmp_path)} if source_type == 'local' else {
            'host': 'storage.example', 'root': '/dav', 'path': '/music',
            'username': 'fixture-storage-user', 'password': 'fixture-storage-password',
        }
        song = MediaFile(source_id=source.id, file_path=path or '/synthetic.wav',
                         title='Synthetic', artist='Fixture', mime_type='audio/wav', file_size=len(raw))
        db.session.add_all([source, song])
        db.session.commit()
        created = client.post('/api/shares', headers=auth_headers, json={'songId': str(song.id)}).json['data']
        return SimpleNamespace(source=source, song=song, raw=raw, fixture=fixture,
                               created=created, token=created['shareToken'],
                               route='/api/shares/' + created['shareToken'] + '/stream')
    return make


def safe_headers(response):
    assert response.headers['Cache-Control'] == 'no-store'
    assert response.headers['Referrer-Policy'] == 'no-referrer'
    assert response.headers['X-Content-Type-Options'] == 'nosniff'
    for name in ['Location', 'Set-Cookie', 'Content-Disposition', 'ETag', 'Last-Modified', 'Server', 'X-Storage']:
        assert name not in response.headers


@pytest.mark.parametrize('header,status,start,end', [
    (None, 200, 0, 300), ('bytes=0-0', 206, 0, 1), ('bytes=2-5', 206, 2, 6),
    ('bytes=10-', 206, 10, 300), ('bytes=-10', 206, 290, 300), ('bytes=-900', 206, 0, 300),
    ('bytes=299-999', 206, 299, 300), ('bytes=300-', 416, 0, 0), ('bytes=999-1000', 416, 0, 0),
    ('bytes=-0', 416, 0, 0), ('bytes=5-2', 200, 0, 300), ('bad-range', 200, 0, 300),
    ('bytes=0-1,4-5', 200, 0, 300), ('items=0-1', 200, 0, 300),
])
def test_real_local_audio_ranges(client, make_share, header, status, start, end):
    grant = make_share()
    assert len(grant.raw) == 300
    response = client.get(grant.route, headers={'Range': header} if header else {})
    assert response.status_code == status
    assert response.data == grant.raw[start:end]
    assert response.headers['Content-Length'] == str(end - start)
    assert response.headers['Accept-Ranges'] == 'bytes'
    if status == 206:
        assert response.headers['Content-Range'] == f'bytes {start}-{end - 1}/300'
    elif status == 416:
        assert response.headers['Content-Range'] == 'bytes */300'
    else:
        assert 'Content-Range' not in response.headers
    safe_headers(response)
    response.close()


def test_head_and_conditionals_revalidate_without_cached_bypass(client, make_share, isolated):
    grant = make_share()
    response = client.head(grant.route, headers={'Range': 'bytes=0-1'})
    assert response.status_code == 200 and response.data == b''
    assert response.headers['Content-Length'] == '300'
    response.close()
    full = client.get(grant.route, headers={'Range': 'bytes=0-1', 'If-Range': 'old-etag', 'If-None-Match': '*'})
    assert full.status_code == 200 and full.data == grant.raw
    full.close()
    isolated['now'] = grant.created['expiresAt']
    for method in ['GET', 'HEAD']:
        expired = client.open(grant.route, method=method, headers={'If-None-Match': '*', 'Range': 'bytes=2-'})
        assert expired.status_code == 410
        safe_headers(expired)


@pytest.mark.parametrize('kind,status', [('tampered', 403), ('wrong_token_song', 403), ('unknown', 404),
    ('cross_song', 403), ('bad_song', 400), ('duplicate', 400), ('mode', 400), ('path', 400),
    ('expired', 410), ('before_creation', 403), ('disabled', 410), ('deleted_song', 404),
    ('offline', 503), ('repointed', 403), ('oversized_range', 400)])
def test_rejected_before_storage_io(client, make_share, isolated, default_user, monkeypatch, kind, status):
    grant = make_share()
    route = grant.route
    headers = {'Range': 'bytes=2-5'}
    if kind == 'tampered':
        route = route.replace(grant.token, grant.token + 'tampered')
    elif kind in {'wrong_token_song', 'unknown'}:
        token = shares._serializer().dumps({'v': 1, 'shareId': grant.created['shareId'] if kind == 'wrong_token_song' else 'e' * 32,
                                           'songId': str(grant.song.id + (kind == 'wrong_token_song'))})
        route = route.replace(grant.token, token)
    elif kind == 'cross_song':
        route += '?songId=' + str(grant.song.id + 1)
    elif kind == 'bad_song':
        route += '?songId=bad'
    elif kind == 'duplicate':
        route += '?songId=1&songId=1'
    elif kind == 'mode':
        route += '?mode=redirect'
    elif kind == 'path':
        route += '?path=/another.wav'
    elif kind == 'expired':
        isolated['now'] = grant.created['expiresAt']
    elif kind == 'before_creation':
        isolated['now'] -= 1
    elif kind == 'disabled':
        default_user.is_active = False
    elif kind == 'deleted_song':
        db.session.delete(grant.song)
    elif kind == 'offline':
        grant.source.status = 'offline'
    elif kind == 'repointed':
        grant.song.file_path = '/another.wav'
    elif kind == 'oversized_range':
        headers['Range'] = 'bytes=' + '9' * 4100 + '-'
    db.session.commit()
    factory = Mock(side_effect=AssertionError('rejected grant must not open storage'))
    monkeypatch.setattr(media_service.StorageEngine, 'get_adapter', factory)
    response = client.get(route, headers=headers)
    assert response.status_code == status and response.json['data'] is None
    assert not factory.called
    safe_headers(response)


def test_no_renewal_on_open_refresh_range_and_exact_expiry(client, make_share, isolated):
    grant = make_share()
    for epoch in [grant.created['createdAt'], grant.created['expiresAt'] - 1, grant.created['expiresAt']]:
        isolated['now'] = epoch
        for _ in range(2):
            response = client.get(grant.route + '?songId=' + str(grant.song.id), headers={'Range': 'bytes=0-1'})
            assert response.status_code == (206 if epoch < grant.created['expiresAt'] else 410)
            response.close()
            row = db.session.get(SongShare, grant.created['shareId'])
            assert row.created_at == grant.created['createdAt'] and row.expires_at == grant.created['expiresAt']
            assert SongShare.query.count() == 1


def test_missing_local_media_is_sanitized(client, make_share):
    grant = make_share()
    grant.fixture.unlink()
    response = client.get(grant.route)
    assert response.status_code == 404 and response.json == {'code': 40401, 'message': '歌曲不可用', 'data': None}
    assert str(grant.fixture) not in response.get_data(as_text=True)


class NetResponse:
    def __init__(self, status=200, headers=None, chunks=None, url='https://storage.example/dav/synthetic.wav'):
        self.status_code = status
        self.headers = headers or {}
        self.chunks = chunks if chunks is not None else [b'RIFF']
        self.url = url
        self.closed = False
        self.reads = 0

    def iter_content(self, chunk_size=65536):
        for chunk in self.chunks:
            self.reads += 1
            if isinstance(chunk, Exception):
                raise chunk
            yield chunk

    def close(self):
        self.closed = True


def patch_upstream(monkeypatch, upstream):
    adapter = Mock(spec=['get_stream_response'])
    adapter.get_stream_response.return_value = upstream
    monkeypatch.setattr(media_service.StorageEngine, 'get_adapter', Mock(return_value=adapter))
    return adapter


@pytest.mark.parametrize('status,headers,expected', [
    (200, {'Content-Length': '4'}, 200),
    (206, {'Content-Range': 'bytes 2-5/300', 'Content-Length': '4', 'Accept-Ranges': 'bytes'}, 206),
    (206, {'Content-Range': 'bytes 3-6/300', 'Content-Length': '4'}, 502),
    (206, {'Content-Range': 'bytes 2-5/300', 'Content-Length': '9'}, 502),
    (206, {'Content-Range': 'arbitrary-private-details'}, 502),
    (200, {'Content-Length': 'private-path'}, 502),
    (200, {'Content-Encoding': 'gzip'}, 502),
    (404, {'Location': 'https://private.invalid'}, 404),
    (401, {}, 502), (500, {}, 502), (501, {}, 503), (204, {}, 502),
])
def test_proxy_status_and_only_safe_headers(client, make_share, monkeypatch, status, headers, expected):
    grant = make_share('webdav')
    headers = {**headers, 'Set-Cookie': 'storage-secret', 'X-Storage': '/private/path',
               'Content-Disposition': 'attachment; filename="private.wav"', 'ETag': 'secret-storage-etag'}
    upstream = NetResponse(status, headers)
    adapter = patch_upstream(monkeypatch, upstream)
    response = client.get(grant.route, headers={'Range': 'bytes=2-5', 'Authorization': 'Bearer recipient-token', 'Cookie': 'recipient-cookie'})
    assert response.status_code == expected
    if expected in {200, 206}:
        assert response.data == b'RIFF'
    else:
        assert response.json['data'] is None
    assert b'private' not in response.data and b'secret' not in response.data
    safe_headers(response)
    adapter.get_stream_response.assert_called_once_with('/synthetic.wav', 'bytes=2-5')
    response.close()
    assert upstream.closed


def test_proxy_416_for_unsatisfiable_range(client, make_share, monkeypatch):
    grant = make_share('webdav')
    upstream = NetResponse(416, {'Content-Range': 'bytes */300'}, chunks=[b'private error body'])
    patch_upstream(monkeypatch, upstream)
    response = client.get(grant.route, headers={'Range': 'bytes=300-'})
    assert response.status_code == 416 and response.data == b''
    assert response.headers['Content-Range'] == 'bytes */300'
    assert upstream.reads == 0
    response.close()
    assert upstream.closed


def test_open_or_first_read_crossing_expiry_is_rejected(client, make_share, isolated, monkeypatch):
    grant = make_share('webdav')
    upstream = NetResponse(200, {'Content-Length': '4'})
    def slow_open(*args):
        isolated['now'] = grant.created['expiresAt']
        return upstream
    adapter = patch_upstream(monkeypatch, upstream)
    adapter.get_stream_response.side_effect = slow_open
    response = client.get(grant.route)
    assert response.status_code == 410 and upstream.closed
    assert response.json['code'] == 41000


def test_active_stream_stops_at_expiry_without_fetching_more(client, make_share, isolated, monkeypatch):
    grant = make_share('webdav')
    upstream = NetResponse(200, {'Content-Length': '8'}, chunks=[b'RIFF', b'next'])
    patch_upstream(monkeypatch, upstream)
    response = client.get(grant.route, buffered=False)
    reader = iter(response.response)
    assert next(reader) == b'RIFF'
    isolated['now'] = grant.created['expiresAt']
    with pytest.raises(OSError, match='Media transfer interrupted'):
        list(reader)
    assert upstream.reads == 1 and upstream.closed
    response.close()
    assert client.get(grant.route, headers={'Range': 'bytes=4-'}).status_code == 410


@pytest.mark.parametrize('chunks,status', [([OSError('fixture-private-password')], 502),
                                         ([], 502), ([b'RIFF'], 200), ([b'RIFF', OSError('fixture-private-password')], 200)])
def test_read_errors_do_not_inject_private_details(client, make_share, monkeypatch, chunks, status):
    grant = make_share('webdav')
    upstream = NetResponse(200, {'Content-Length': '8'}, chunks=chunks)
    patch_upstream(monkeypatch, upstream)
    response = client.get(grant.route)
    assert response.status_code == status
    if status == 200:
        with pytest.raises(OSError, match='Media transfer interrupted'):
            _ = response.data
    else:
        assert b'fixture-private' not in response.data
    response.close()
    assert upstream.closed


def public_dns(*args, **kwargs):
    return [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('8.8.8.8', 443))]


def test_redirect_is_proxied_without_any_recipient_or_storage_credentials(client, make_share, monkeypatch):
    grant = make_share('webdav')
    initial = NetResponse(302, {'Location': 'https://cdn.example/audio?upstreamSignature=fixture'})
    final = NetResponse(206, {'Content-Range': 'bytes 2-5/300', 'Content-Length': '4',
                              'Location': 'https://private.invalid', 'Set-Cookie': 'fixture-storage-secret'})
    patch_upstream(monkeypatch, initial)
    monkeypatch.setattr(media_service.socket, 'getaddrinfo', public_dns)
    session = Mock()
    session.get.return_value = final
    monkeypatch.setattr(media_service.requests, 'Session', Mock(return_value=session))
    response = client.get(grant.route, headers={'Range': 'bytes=2-5', 'Authorization': 'Bearer recipient-login'})
    assert response.status_code == 206 and response.data == b'RIFF'
    assert session.trust_env is False
    session.cookies.clear.assert_called_once()
    session.get.assert_called_once_with('https://cdn.example/audio?upstreamSignature=fixture',
        headers={'Range': 'bytes=2-5', 'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache'}, stream=True, allow_redirects=False, timeout=(5, 15))
    safe_headers(response)
    response.close()
    assert initial.closed and final.closed and session.close.called


@pytest.mark.parametrize('target', [None, 'file:///private.wav', 'ftp://server/file',
    'http://cdn.example/audio', 'https://user:secret@cdn.example/audio',
    'https://localhost/audio', 'https://127.0.0.1/audio', 'https://169.254.169.254/audio',
    'https://cdn.example/audio\nLocation: secret', 'https://cdn.example:bad/audio',
    'https://cdn.example/audio#private'])
def test_unsafe_redirect_is_closed_and_sanitized(client, make_share, monkeypatch, target):
    grant = make_share('webdav')
    upstream = NetResponse(302, {'Location': target})
    patch_upstream(monkeypatch, upstream)
    monkeypatch.setattr(media_service.socket, 'getaddrinfo', lambda host, *a, **kw: [(socket.AF_INET, socket.SOCK_STREAM, 6, '', (host, 443))])
    session = Mock()
    monkeypatch.setattr(media_service.requests, 'Session', Mock(return_value=session))
    response = client.get(grant.route)
    assert response.status_code == 502 and response.json['data'] is None
    assert not session.get.called and upstream.closed and session.close.called
    safe_headers(response)


def test_finite_redirect_loop_and_closed_resources(client, make_share, monkeypatch):
    grant = make_share('webdav')
    initial = NetResponse(302, {'Location': '/again'})
    chain = [NetResponse(302, {'Location': '/again'}) for _ in range(3)]
    patch_upstream(monkeypatch, initial)
    session = Mock()
    session.get.side_effect = chain
    monkeypatch.setattr(media_service.requests, 'Session', Mock(return_value=session))
    response = client.get(grant.route)
    assert response.status_code == 502 and session.get.call_count == 3
    assert all(r.closed for r in [initial, *chain]) and session.close.called


def test_legacy_webdav_path_resolution_never_mutates_binding(client, make_share, monkeypatch):
    grant = make_share('webdav', '/legacy.wav')
    adapter = Mock()
    responses = [NetResponse(404), NetResponse(200, {'Content-Length': '4'})]
    adapter.get_stream_response.side_effect = lambda path, _: responses[0] if path == '/legacy.wav' else responses[1]
    adapter.canonical_path.return_value = 'webdav://storage.example/music/legacy.wav'
    monkeypatch.setattr(media_service.StorageEngine, 'get_adapter', Mock(return_value=adapter))
    commit = Mock(side_effect=AssertionError('media read must not commit'))
    monkeypatch.setattr(db.session, 'commit', commit)
    for _ in range(2):
        response = client.get(grant.route)
        assert response.status_code == 200 and response.data == b'RIFF'
        response.close()
        assert grant.song.file_path == '/legacy.wav'
        assert shares.resolve_song_share(grant.token).song.id == grant.song.id
    assert not commit.called


@pytest.mark.parametrize('protocol', ['smb', 'sftp'])
@pytest.mark.parametrize('header,status,start,end', [(None, 200, 0, 300), ('bytes=0-0', 206, 0, 1),
    ('bytes=-4', 206, 296, 300), ('bytes=3-6', 206, 3, 7), ('bytes=300-', 416, 0, 0)])
def test_protocol_adapters_reuse_real_range_logic_with_mocked_io(client, make_share, monkeypatch, protocol, header, status, start, end):
    grant = make_share(protocol)
    if protocol == 'smb':
        adapter = SMBAdapter({'host': 'fixture', 'share': 'music', 'path': '/', 'username': 'u', 'password': 'p'})
        connection = Mock()
        connection.getAttributes.return_value = SimpleNamespace(file_size=300, isDirectory=False)
        def retrieve(share, path, bio, offset, max_length, timeout):
            bio.write(grant.raw[offset:offset + max_length])
        connection.retrieveFileFromOffset.side_effect = retrieve
        monkeypatch.setattr(adapter, '_get_conn', lambda: connection)
        close = connection.close
    else:
        adapter = SFTPAdapter({'host': 'fixture', 'path': '/', 'username': 'u', 'password': 'p'})
        transport, sftp = Mock(), Mock()
        f = Mock(wraps=io.BytesIO(grant.raw))
        f.stat = Mock(return_value=SimpleNamespace(st_size=300))
        f.settimeout = Mock()
        sftp.open.return_value = f
        monkeypatch.setattr(adapter, '_create_stream_connection', lambda: (transport, sftp))
        close = transport.close
    monkeypatch.setattr(media_service.StorageEngine, 'get_adapter', lambda *args: adapter)
    response = client.get(grant.route, headers={'Range': header} if header else {})
    assert response.status_code == status and response.data == grant.raw[start:end]
    assert response.headers['Content-Length'] == str(end - start)
    response.close()
    close.assert_called_once()


@pytest.mark.parametrize('protocol', ['smb', 'sftp'])
def test_protocol_missing_file_fails_before_success(client, make_share, monkeypatch, protocol):
    grant = make_share(protocol)
    if protocol == 'smb':
        adapter = SMBAdapter({'host': 'fixture', 'share': 'music'})
        conn = Mock()
        conn.getAttributes.side_effect = OSError('private-smb-path')
        monkeypatch.setattr(adapter, '_get_conn', lambda: conn)
        close = conn.close
    else:
        adapter = SFTPAdapter({'host': 'fixture'})
        t, s = Mock(), Mock()
        s.open.side_effect = FileNotFoundError('private-sftp-path')
        monkeypatch.setattr(adapter, '_create_stream_connection', lambda: (t, s))
        close = t.close
    monkeypatch.setattr(media_service.StorageEngine, 'get_adapter', lambda *args: adapter)
    response = client.get(grant.route)
    assert response.status_code in {404, 502} and 'private-' not in response.get_data(as_text=True)
    close.assert_called_once()


def test_ftp_unimplemented_is_unavailable_not_empty_audio(client, make_share):
    grant = make_share('ftp')
    response = client.get(grant.route)
    assert response.status_code == 503 and response.json['code'] == 50300


def test_webdav_initial_stream_requests_identity_with_finite_timeout(monkeypatch):
    from app.services import webdav_client
    session = Mock()
    session.get.return_value = NetResponse(200, {'Content-Length': '4'})
    monkeypatch.setattr(webdav_client, '_get_session', lambda: session)
    adapter = WebDAVAdapter({'host': 'fixture.example', 'username': 'fixture-user', 'password': 'fixture-secret'})
    adapter.get_stream_response('/track.wav', 'bytes=0-3')
    kwargs = session.get.call_args.kwargs
    assert kwargs['headers'] == {'Range': 'bytes=0-3', 'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache'}
    assert kwargs['allow_redirects'] is False and kwargs['timeout'] == 20


def test_share_credential_does_not_authorize_normal_protected_apis(client, make_share, auth_headers):
    grant = make_share()
    bad = {'Authorization': 'Bearer ' + grant.token}
    for headers in [{}, bad]:
        assert client.get('/api/auth/me', headers=headers).status_code == 401
        assert client.post('/api/player/interactions/play', headers=headers, json={'id': str(grant.song.id)}).status_code == 401
    assert client.get('/api/auth/me', headers=auth_headers).status_code == 200
    normal = client.get('/api/player/stream?id=' + str(grant.song.id), headers={'Range': 'bytes=2-5'})
    assert normal.status_code == 206 and normal.data == grant.raw[2:6]
    normal.close()


def test_head_does_not_read_remote_body_and_closes_it(client, make_share, monkeypatch):
    grant = make_share('webdav')
    upstream = NetResponse(200, {'Content-Length': '300'}, chunks=[AssertionError('HEAD must not read body')])
    patch_upstream(monkeypatch, upstream)
    response = client.head(grant.route)
    assert response.status_code == 200 and response.data == b''
    assert response.headers['Content-Length'] == '300'
    assert upstream.reads == 0 and upstream.closed
    response.close()


def test_prefetch_can_cross_expiry_and_must_not_return_success(client, make_share, isolated, monkeypatch):
    grant = make_share('webdav')
    upstream = NetResponse(200, {'Content-Length': '4'})
    def slow_read(**kwargs):
        isolated['now'] = grant.created['expiresAt']
        yield b'RIFF'
    upstream.iter_content = slow_read
    patch_upstream(monkeypatch, upstream)
    response = client.get(grant.route)
    assert response.status_code == 410 and upstream.closed


def test_mixed_public_private_redirect_dns_is_rejected(client, make_share, monkeypatch):
    grant = make_share('webdav')
    initial = NetResponse(302, {'Location': 'https://cdn.example/audio'})
    patch_upstream(monkeypatch, initial)
    monkeypatch.setattr(media_service.socket, 'getaddrinfo', lambda *a, **kw: [
        (socket.AF_INET, socket.SOCK_STREAM, 6, '', ('8.8.8.8', 443)),
        (socket.AF_INET, socket.SOCK_STREAM, 6, '', ('10.0.0.1', 443))])
    session = Mock()
    monkeypatch.setattr(media_service.requests, 'Session', lambda: session)
    response = client.get(grant.route)
    assert response.status_code == 502 and not session.get.called and initial.closed


def test_proxy_never_emits_beyond_declared_range_length(client, make_share, monkeypatch):
    grant = make_share('webdav')
    upstream = NetResponse(206, {'Content-Range': 'bytes 2-5/300', 'Content-Length': '4'}, chunks=[b'RIFFextra', b'other'])
    patch_upstream(monkeypatch, upstream)
    response = client.get(grant.route, headers={'Range': 'bytes=2-5'})
    assert response.status_code == 206 and response.data == b'RIFF' and upstream.reads == 1
    response.close()
    assert upstream.closed


def test_416_cannot_disguise_a_satisfiable_range(client, make_share, monkeypatch):
    grant = make_share('webdav')
    upstream = NetResponse(416, {'Content-Range': 'bytes */300'})
    patch_upstream(monkeypatch, upstream)
    response = client.get(grant.route, headers={'Range': 'bytes=0-3'})
    assert response.status_code == 502 and upstream.closed


def test_abandoned_stream_closes_without_consuming_remaining_body(client, make_share, monkeypatch):
    grant = make_share('webdav')
    upstream = NetResponse(200, {'Content-Length': '8'}, chunks=[b'RIFF', b'next'])
    patch_upstream(monkeypatch, upstream)
    response = client.get(grant.route, buffered=False)
    response.close()
    assert upstream.closed and upstream.reads == 1
