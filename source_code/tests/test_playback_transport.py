"""Controlled HTTP response source, all sockets forbidden, synthetic local audio."""
import io
import socket
from types import SimpleNamespace
from unittest.mock import Mock
import wave
import pytest
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.services import health_monitor
from app.services import song_share_media as transport


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    monkeypatch.setattr(socket.socket, 'connect', lambda *a, **kw: pytest.fail('private network forbidden'))


@pytest.fixture
def song(db, tmp_path):
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(8000); f.writeframes(b'\x00\x01' * 128)
    (tmp_path / 'test.wav').write_bytes(buf.getvalue())
    source = StorageSource(id='fixture', name='Fixture', type='local', status='connected')
    source.config = {'path': str(tmp_path)}
    media = MediaFile(source_id=source.id, file_path='/test.wav', mime_type='audio/wav', file_size=300)
    db.session.add_all([source, media]); db.session.commit()
    return media


def test_local_complete_and_seek(client, song):
    data = client.get(f'/api/player/transport?id={song.id}').json['data']
    other = client.get(f'/api/player/transport?id={song.id}').json['data']
    assert data['playbackUrl'] != other['playbackUrl'] and data['maxCacheBytes'] == 268435456
    for path, headers, status, length in [(data['completeUrl'], {}, 200, 300),
            (data['playbackUrl'], {'Range':'bytes=2-5'}, 206, 4),
            (data['playbackUrl'], {'Range':'bytes=300-'}, 416, 0)]:
        r = client.get(path, headers=headers)
        assert r.status_code == status and len(r.data) == length
        assert r.headers['Cache-Control'] == 'no-store'
        r.close()
    assert client.get(data['completeUrl'], headers={'Range':'bytes=0-1'}).status_code == 400


class HTTPSource:
    """Scripted HTTP source; never contacts an actual song host."""
    def __init__(self, status=200, headers=None, chunks=None):
        self.status_code = status
        self.headers = headers if headers is not None else {'Content-Length':'4'}
        self.chunks = chunks if chunks is not None else [b'RIFF']
        self.closed = False
    def close(self): self.closed = True
    def iter_content(self, chunk_size):
        for chunk in self.chunks:
            if isinstance(chunk, Exception): raise chunk
            yield chunk


def install(monkeypatch, replies):
    adapter = Mock(spec=['get_stream_response'])
    adapter.get_stream_response.side_effect = replies
    monkeypatch.setattr(transport.StorageEngine, 'get_adapter', lambda *a: adapter)
    return adapter


@pytest.mark.parametrize('status,expected', [(401,502),(403,502),(404,404),(503,503),(204,502)])
def test_failure_is_never_empty_success(client, song, monkeypatch, status, expected):
    reply = HTTPSource(status)
    install(monkeypatch, [reply])
    r = client.get(f'/api/player/stream?id={song.id}&mode=proxy&complete=1')
    assert r.status_code == expected and r.json['data'] is None and reply.closed


def test_expired_address_then_new_resolution(client, song, monkeypatch):
    expired, fresh = HTTPSource(403), HTTPSource()
    adapter = install(monkeypatch, [expired, fresh])
    one = client.get(f'/api/player/transport?id={song.id}').json['data']
    assert client.get(one['completeUrl']).status_code == 502
    two = client.get(f'/api/player/transport?id={song.id}').json['data']
    assert one['completeUrl'] != two['completeUrl']
    response = client.get(two['completeUrl'])
    assert response.status_code == 200 and response.data == b'RIFF'
    response.close()
    assert adapter.get_stream_response.call_count == 2 and expired.closed and fresh.closed


@pytest.mark.parametrize('chunks', [[b'RIFF'], [b'RIFF', OSError('private upstream credential')]])
def test_truncation_or_disconnect_is_read_failure(client, song, monkeypatch, chunks):
    reply = HTTPSource(headers={'Content-Length':'8'}, chunks=chunks)
    install(monkeypatch, [reply])
    r = client.get(f'/api/player/stream?id={song.id}&mode=proxy&complete=1')
    try:
        with pytest.raises(OSError, match='Media transfer interrupted'):
            _ = r.data
    finally: r.close()
    assert reply.closed


@pytest.mark.parametrize('headers,status', [({},422),({'Content-Length':'0'},422),
    ({'Content-Length':str(268435457)},413),({'Content-Length':'garbage'},502)])
def test_complete_cache_limits(client, song, monkeypatch, headers, status):
    reply = HTTPSource(headers=headers)
    install(monkeypatch, [reply])
    r = client.get(f'/api/player/stream?id={song.id}&mode=proxy&complete=1')
    assert r.status_code == status and reply.closed


def test_upstream_ignores_range(client, song, monkeypatch):
    reply = HTTPSource()
    install(monkeypatch, [reply])
    r = client.get(f'/api/player/stream?id={song.id}&mode=proxy', headers={'Range':'bytes=2-3'})
    assert r.status_code == 200 and r.data == b'RIFF' and 'Accept-Ranges' not in r.headers
    r.close()


def test_transport_rejects_unknown_input_and_unavailable(client, song, db):
    assert client.get(f'/api/player/transport?id={song.id}&url=http://private.invalid').status_code == 400
    assert client.get('/api/player/transport?id=bad').status_code == 400
    assert client.get('/api/player/transport?id=999999').status_code == 404
    db.session.get(StorageSource, song.source_id).status = 'offline'; db.session.commit()
    assert client.get(f'/api/player/transport?id={song.id}').status_code == 503


def test_transient_health_failure_grace_preserves_playback_then_fails_closed_and_recovers(
        app, client, song, db, monkeypatch):
    source = db.session.get(StorageSource, song.source_id)
    source.type = 'webdav'
    source.config = {'host': 'fixture.example', 'username': 'user', 'password': 'secret'}
    db.session.commit()

    transient_failure = (
        False, 1, 'RemoteDisconnected',
        {'attempts': 2, 'retryable': True, 'error_kind': 'RemoteDisconnected'},
    )
    recovered = (True, 1, 'Connected', {'attempts': 1, 'retryable': False})
    adapter = Mock(spec=['check_health'])
    adapter.check_health.side_effect = [transient_failure, transient_failure, recovered]
    monkeypatch.setattr(health_monitor.StorageEngine, 'get_adapter', lambda *_: adapter)

    def persisted_status():
        with app.app_context():
            return db.session.get(StorageSource, source.id, populate_existing=True).status

    health_monitor.check_all_sources(app)  # first failed health cycle: grace
    assert persisted_status() == 'connected'
    db.session.expire(source)
    assert client.get(f'/api/player/transport?id={song.id}').status_code == 200

    health_monitor.check_all_sources(app)  # second consecutive failed cycle: offline
    assert persisted_status() == 'disconnected'
    db.session.expire(source)
    assert client.get(f'/api/player/transport?id={song.id}').status_code == 503

    health_monitor.check_all_sources(app)  # a later success restores service
    assert persisted_status() == 'connected'
    db.session.expire(source)
    assert client.get(f'/api/player/transport?id={song.id}').status_code == 200
    assert adapter.check_health.call_count == 3  # transport never probes storage


def test_prefetch_does_not_report_play_events(client, song, monkeypatch):
    from app.services import user_service
    spy = Mock(side_effect=AssertionError('prefetch must not count a play'))
    monkeypatch.setattr(user_service, 'add_play_history', spy)
    r = client.get(f'/api/player/stream?id={song.id}&mode=proxy&complete=1')
    assert r.status_code == 200 and len(r.data) == 300
    r.close()
    assert not spy.called
    assert client.post('/api/player/interactions/play', json={'id':str(song.id)}).status_code == 401


def test_expired_redirect_target_is_replaced_on_next_request(client, song, monkeypatch):
    redirects = [HTTPSource(302, {'Location':'/expired'}), HTTPSource(302, {'Location':'/fresh'})]
    for r in redirects: r.url = 'https://fixture.example/media'
    adapter = install(monkeypatch, redirects)
    expired, fresh = HTTPSource(403), HTTPSource()
    session = Mock()
    session.get.side_effect = [expired, fresh]
    monkeypatch.setattr(transport.requests, 'Session', lambda: session)
    path = f'/api/player/stream?id={song.id}&mode=proxy&complete=1'
    assert client.get(path).status_code == 502
    r = client.get(path + '&request=new')
    assert r.status_code == 200 and r.data == b'RIFF'
    r.close()
    assert [c.args[0] for c in session.get.call_args_list] == ['https://fixture.example/expired', 'https://fixture.example/fresh']
    assert adapter.get_stream_response.call_count == 2
    assert all(r.closed for r in [*redirects, expired, fresh])

@pytest.mark.parametrize('mode', ['', '&mode=proxy', '&mode=redirect'])
def test_mode_default_and_local_fallback(client, song, mode):
    data = client.get(f'/api/player/transport?id={song.id}{mode}').json['data']
    assert data['requestedMode'] == ('redirect' if mode.endswith('redirect') else 'proxy')
    assert data['actualMode'] is None and 'mode=proxy' in data['completeUrl']
    r = client.get(data['playbackUrl'])
    assert r.status_code == 200 and len(r.data) == 300
    assert r.headers['X-Playback-Mode'] == 'proxy'
    if mode.endswith('redirect'):
        assert r.headers['X-Playback-Fallback'] == 'direct-unavailable'
    r.close()


@pytest.mark.parametrize('suffix', ['&mode=auto', '&mode=', '&mode=proxy&mode=redirect', '&id=1'])
@pytest.mark.parametrize('endpoint', ['transport', 'stream'])
def test_invalid_modes_before_io(client, song, monkeypatch, suffix, endpoint):
    factory = Mock(side_effect=AssertionError('invalid input opened storage'))
    monkeypatch.setattr(transport.StorageEngine, 'get_adapter', factory)
    assert client.get(f'/api/player/{endpoint}?id={song.id}{suffix}').status_code == 400
    assert not factory.called


def test_default_stream_head(client, song):
    r = client.head(f'/api/player/stream?id={song.id}', headers={'Range': 'bytes=0-1'})
    assert r.status_code == 200 and r.data == b'' and r.headers['Content-Length'] == '300'
    assert r.headers['X-Playback-Mode'] == 'proxy'
    r.close()


def direct_fixture(song, db, monkeypatch, target='https://cdn.example/audio?signature=fixture'):
    song_source = db.session.get(StorageSource, song.source_id)
    song_source.type = 'webdav'
    db.session.commit()
    initial = HTTPSource(302, {'Location': target})
    initial.url = 'https://storage.example/dav/audio'
    final = HTTPSource()
    final.url = target
    adapter = install(monkeypatch, [initial])
    session = Mock()
    session.get.return_value = final
    monkeypatch.setattr(transport.requests, 'Session', lambda: session)
    monkeypatch.setattr(socket, 'getaddrinfo', lambda *a, **kw: [(2, 1, 6, '', ('8.8.8.8', 443))])
    return initial, final, session, adapter


@pytest.mark.parametrize('method', ['GET', 'HEAD'])
def test_verified_redirect(client, song, db, monkeypatch, method):
    initial, final, session, adapter = direct_fixture(song, db, monkeypatch)
    r = client.open(f'/api/player/stream?id={song.id}&mode=redirect', method=method)
    assert r.status_code == 302 and r.headers['X-Playback-Mode'] == 'redirect'
    assert r.headers['Location'] == final.url and r.headers['Cache-Control'] == 'no-store'
    assert session.trust_env is False and 'Authorization' not in session.get.call_args.kwargs['headers']
    assert session.get.call_args.kwargs['allow_redirects'] is False
    assert initial.closed and final.closed and session.close.called


def test_same_origin_redirect_stays_proxy(client, song, db, monkeypatch):
    initial, final, session, adapter = direct_fixture(song, db, monkeypatch, 'https://storage.example/public')
    r = client.get(f'/api/player/stream?id={song.id}&mode=redirect')
    assert r.status_code == 200 and r.data == b'RIFF' and 'Location' not in r.headers
    assert r.headers['X-Playback-Fallback'] == 'direct-unavailable'
    r.close()


@pytest.mark.parametrize('target', ['http://cdn.example/audio', 'https://user:password@cdn.example/a',
                                   'https://127.0.0.1/a', 'https://cdn.example:bad/a'])
def test_unsafe_redirect_fails_closed(client, song, db, monkeypatch, target):
    initial, final, session, adapter = direct_fixture(song, db, monkeypatch, target)
    monkeypatch.setattr(socket, 'getaddrinfo', lambda *a, **kw: [(2, 1, 6, '', ('127.0.0.1', 443))])
    r = client.get(f'/api/player/stream?id={song.id}&mode=redirect')
    assert r.status_code == 502 and 'Location' not in r.headers
    assert not session.get.called and initial.closed


def test_library_public_policy_unchanged(client, song, auth_headers):
    # Reads were public before this preference; no new auth or URL grant is created.
    for headers in ({}, auth_headers, {'Authorization': 'Bearer invalid'}):
        assert client.get(f'/api/player/transport?id={song.id}&mode=redirect', headers=headers).status_code == 200
    assert client.post('/api/player/interactions/play', json={'id': str(song.id)}).status_code == 401


def test_configured_credentials_never_exported(client, song, db, monkeypatch):
    target = 'https://cdn.example/audio?key=fixture%2Dpassword'
    initial, final, session, adapter = direct_fixture(song, db, monkeypatch, target)
    source = db.session.get(StorageSource, song.source_id)
    source.config = {'password': 'fixture-password'}
    db.session.commit()
    r = client.get(f'/api/player/stream?id={song.id}&mode=redirect')
    assert r.status_code == 200 and r.data == b'RIFF' and 'Location' not in r.headers
    assert r.headers['X-Playback-Mode'] == 'proxy'
    r.close()


def test_direct_range_verification_and_complete_override(client, song, db, monkeypatch):
    initial, final, session, adapter = direct_fixture(song, db, monkeypatch)
    final.status_code = 206
    final.headers = {'Content-Length': '2', 'Content-Range': 'bytes 2-3/4'}
    final.chunks = [b'FF']
    r = client.get(f'/api/player/stream?id={song.id}&mode=redirect', headers={'Range': 'bytes=2-3'})
    assert r.status_code == 302
    assert session.get.call_args.kwargs['headers']['Range'] == 'bytes=2-3'
    initial, final, session, adapter = direct_fixture(song, db, monkeypatch)
    r = client.get(f'/api/player/stream?id={song.id}&mode=redirect&complete=1')
    assert r.status_code == 200 and r.data == b'RIFF'
    assert r.headers['X-Playback-Fallback'] == 'complete-requires-proxy'
    r.close()
