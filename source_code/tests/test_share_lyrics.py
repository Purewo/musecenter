"""Scoped lyric HTTP tests: synthetic DB/cache only; network/adapters forbidden."""
import socket
from unittest.mock import Mock

import pytest

from app.extensions import db
from app.models.media import MediaFile
from app.models.song_share import SongShare
from app.models.storage import StorageSource
from app.services import lyrics_service as lyrics
from app.services import song_share_service as shares
from app.services.storage_engine import StorageEngine
from app.utils.cache import save_lyrics_file, get_lyrics_path


@pytest.fixture(autouse=True)
def isolated(monkeypatch, app, tmp_path):
    coordinator = lyrics.LyricsCoordinator()
    monkeypatch.setitem(app.extensions, 'lyrics_coordinator', coordinator)
    clock = {'now': 1800000000}
    monkeypatch.setattr(shares, 'now_epoch', lambda: clock['now'])
    def forbidden(*a, **kw):
        pytest.fail('No network or source adapter may be used by lyric tests')
    monkeypatch.setattr(socket.socket, 'connect', forbidden)
    monkeypatch.setattr(socket, 'getaddrinfo', forbidden)
    monkeypatch.setattr(StorageEngine, 'get_adapter', forbidden)
    monkeypatch.setitem(app.config, 'CACHE_DIR', str(tmp_path / 'cache'))
    monkeypatch.setattr(lyrics.kugou_client, 'fetch_kugou_lyrics', Mock(return_value=None))
    monkeypatch.setattr(lyrics.syncedlyrics, 'search', Mock(return_value=None))
    return clock


@pytest.fixture
def grant(client, auth_headers):
    source = StorageSource(id='lyrics-fixture', name='Fixture', type='local', status='connected',
                           config_json='{"path":"/fictional-private","password":"fixture-secret"}')
    song = MediaFile(source_id=source.id, file_path='/synthetic.mp3',
                     title='合成歌曲', artist='合成歌手', file_size=128)
    other = MediaFile(source_id=source.id, file_path='/other.mp3', title='Other')
    db.session.add_all([source, song, other])
    db.session.commit()
    created = client.post('/api/shares', headers=auth_headers, json={'songId': str(song.id)}).json['data']
    return song, other, created, '/api/shares/' + created['shareToken']


def manual(song, content):
    song.manual_lyrics_id = save_lyrics_file(content)
    song.lyrics_source = 'manual'
    db.session.commit()


def assert_headers(response):
    assert response.headers['Cache-Control'] == 'no-store'
    assert response.headers['Referrer-Policy'] == 'no-referrer'
    assert response.headers['X-Content-Type-Options'] == 'nosniff'
    assert response.content_type == 'application/json'


@pytest.mark.parametrize('content,kind', [
    ('[00:00.00] 起点\n[00:05.20] 第二行\n[00:05.20][00:10.30] 重复', 'lrc'),
    ('没有时间戳\n仍可显示纯文本', 'text'),
])
def test_anonymous_manual_real_cache_and_reload(client, grant, admin_headers, content, kind):
    song, _, created, route = grant
    manual(song, content)
    song_id = str(song.id)
    db.session.remove()
    for headers in ({}, admin_headers, {'Authorization': 'Bearer invalid'}):
        response = client.get(route + '/lyrics', headers=headers)
        assert response.status_code == 200
        assert response.json == {'code': 20000, 'message': 'success', 'data': {
            'status': 'found', 'trackId': song_id, 'lrcContent': content,
            'source': 'Manual', 'format': kind, 'timeUnit': 'seconds',
        }}
        assert_headers(response)
        assert b'fictional-private' not in response.data and b'fixture-secret' not in response.data
    lyrics.syncedlyrics.search.assert_not_called()
    saved = db.session.get(SongShare, created['shareId'])
    assert saved.created_at == created['createdAt'] and saved.expires_at == created['expiresAt']
    assert SongShare.query.count() == 1


@pytest.mark.parametrize('raw,expected,kind', [
    ('[00:01.25] 聽見\n[00:02.00] www.advert.test\n[00:03.00] 歌聲', '[00:01.25] 听见\n[00:03.00] 歌声', 'lrc'),
    ('聽見歌聲\n第二行', '听见歌声\n第二行', 'text'),
])
def test_bound_metadata_fallback_and_normalization(client, grant, raw, expected, kind):
    song, _, _, route = grant
    lyrics.syncedlyrics.search.side_effect = [None, raw]
    response = client.get(route + '/lyrics?songId=' + str(song.id))
    assert response.status_code == 200
    assert response.json['data']['lrcContent'] == expected
    assert response.json['data']['format'] == kind
    assert response.json['data']['source'] == 'Aggregated'
    assert [call.args[0] for call in lyrics.syncedlyrics.search.call_args_list] == ['合成歌曲 合成歌手', '合成歌曲']
    assert all(call.kwargs == {'providers': lyrics.PROVIDERS} for call in lyrics.syncedlyrics.search.call_args_list)


@pytest.mark.parametrize('missing_manual', [False, True])
def test_no_lyrics_is_success(client, grant, missing_manual):
    song, _, _, route = grant
    if missing_manual:
        song.manual_lyrics_id = 'a' * 32
        db.session.commit()
    response = client.get(route + '/lyrics')
    assert response.status_code == 200
    assert response.json == {'code': 20000, 'message': 'success', 'data': {
        'status': 'not_found', 'trackId': str(song.id), 'lrcContent': None,
        'source': None, 'format': 'none', 'timeUnit': 'seconds',
    }}
    assert_headers(response)


@pytest.mark.parametrize('kind,status,code', [
    ('tampered', 403, 41003), ('wrong_song', 403, 41003), ('unknown', 404, 40400),
    ('expired', 410, 41000), ('before_creation', 403, 41003),
    ('deleted_song', 404, 40401), ('offline', 503, 50300), ('replaced', 403, 41003),
    ('disabled_creator', 410, 41000), ('token_song_replaced', 403, 41003),
])
def test_denied_before_lyric_read(client, grant, isolated, default_user, monkeypatch, kind, status, code):
    song, other, created, route = grant
    if kind == 'tampered':
        route += 'forged'
    elif kind == 'wrong_song':
        route += '/lyrics?songId=' + str(other.id)
    elif kind == 'unknown':
        route = '/api/shares/' + shares._serializer().dumps({'v': 1, 'shareId': 'a' * 32, 'songId': str(song.id)})
    elif kind == 'expired':
        isolated['now'] = created['expiresAt']
    elif kind == 'before_creation':
        isolated['now'] = created['createdAt'] - 1
    elif kind == 'deleted_song':
        db.session.delete(song)
    elif kind == 'offline':
        db.session.get(StorageSource, song.source_id).status = 'offline'
    elif kind == 'replaced':
        song.file_path = '/changed.mp3'
    elif kind == 'disabled_creator':
        default_user.is_active = False
    elif kind == 'token_song_replaced':
        route = '/api/shares/' + shares._serializer().dumps({'v': 1, 'shareId': created['shareId'], 'songId': str(other.id)})
    db.session.commit()
    lookup = Mock(side_effect=AssertionError('Must authorize before lookup'))
    monkeypatch.setattr(lyrics, 'read_song_lyrics', lookup)
    response = client.get(route if kind == 'wrong_song' else route + '/lyrics')
    assert response.status_code == status and response.json['code'] == code
    assert response.json['data'] is None
    assert_headers(response)
    lookup.assert_not_called()


@pytest.mark.parametrize('query', ['trackId=2', 'id=2', 'trackName=Other', 'artist=Other',
    'url=https://private.invalid', 'path=../private', 'songId=1&songId=1', 'songId=', 'songId=bad'])
def test_query_cannot_expand_scope(client, grant, query):
    response = client.get(grant[3] + '/lyrics?' + query)
    assert response.status_code == 400 and response.json['code'] == 40000
    lyrics.syncedlyrics.search.assert_not_called()


@pytest.mark.parametrize('kind', ['provider', 'manual_id', 'manual_encoding', 'manual_size', 'provider_size', 'provider_type'])
def test_failure_sanitized_and_does_not_revoke_playable_grant(client, grant, monkeypatch, kind):
    song, _, _, route = grant
    if kind == 'provider':
        lyrics.syncedlyrics.search.side_effect = RuntimeError('/private/credentials?password=fixture-secret')
    elif kind == 'manual_id':
        song.manual_lyrics_id = '../../credentials'
        db.session.commit()
    elif kind in {'manual_encoding', 'manual_size'}:
        manual(song, 'Fixture')
        from pathlib import Path
        Path(get_lyrics_path(song.manual_lyrics_id)).write_bytes(b'\xff' if kind == 'manual_encoding' else b'x' * 65)
        monkeypatch.setattr(lyrics, 'MAX_SHARE_LYRIC_BYTES', 64)
    elif kind == 'provider_size':
        monkeypatch.setattr(lyrics, 'MAX_SHARE_LYRIC_BYTES', 64)
        lyrics.syncedlyrics.search.return_value = '词' * 22  # byte bound, not character count
    else:
        lyrics.syncedlyrics.search.return_value = {'secret': 'wrong type'}
    response = client.get(route + '/lyrics')
    assert response.status_code == 502
    assert response.json == {'code': 50201, 'message': '歌词暂不可用', 'data': None}
    assert_headers(response)
    assert client.get(route).status_code == 200


@pytest.mark.parametrize('provider_error', [False, True])
def test_expiry_during_provider_wait_is_rechecked(client, grant, isolated, provider_error):
    _, _, created, route = grant
    def slow(*a, **kw):
        isolated['now'] = created['expiresAt']
        if provider_error:
            raise RuntimeError('provider unavailable')
        return '[00:01.00] Still must not leave server'
    lyrics.syncedlyrics.search.side_effect = slow
    response = client.get(route + '/lyrics')
    assert response.status_code == 410 and response.json['code'] == 41000
    assert response.json['data'] is None


def test_song_binding_rechecked_after_lookup(client, grant, monkeypatch):
    song, _, _, route = grant
    original = lyrics.read_song_lyrics
    def changed(bound):
        result = original(bound)
        song.file_size = 999
        db.session.commit()
        return result
    lyrics.syncedlyrics.search.return_value = '[00:01.00] Must not leave server'
    monkeypatch.setattr(lyrics, 'read_song_lyrics', changed)
    response = client.get(route + '/lyrics')
    assert response.status_code == 403 and response.json['data'] is None


def test_exact_last_second_and_no_renewal(client, grant, isolated):
    _, _, created, route = grant
    isolated['now'] = created['expiresAt'] - 1
    for _ in range(2):
        assert client.get(route + '/lyrics').status_code == 200
    db.session.remove()
    persisted = db.session.get(SongShare, created['shareId'])
    assert persisted.expires_at - persisted.created_at == 86400
    assert persisted.expires_at == created['expiresAt']
    isolated['now'] += 1
    assert client.get(route + '/lyrics').status_code == 410


def test_existing_private_fetch_manual_and_normalizer_remain_compatible(client, grant):
    song = grant[0]
    manual(song, '[00:02.50] 原有歌词')
    response = client.get('/api/lyrics/fetch?trackId=' + str(song.id))
    assert response.json['data']['lrcContent'] == '[00:02.50] 原有歌词'
    from app.api.lyrics import process_lyrics_result
    assert process_lyrics_result('[00:01.00] 聽見\nnot timed\n[00:02.00] www.ad') == '[00:01.00] 听见'


def test_ordinary_success_reused_by_share_and_metadata_invalidated(client, grant):
    song, _, _, route = grant
    lyrics.syncedlyrics.search.return_value = '[00:01.00] Original'
    assert client.get('/api/lyrics/fetch?trackId=' + str(song.id)).json['data']['status'] == 'found'
    assert client.get(route + '/lyrics').json['data']['lrcContent'] == '[00:01.00] Original'
    assert lyrics.syncedlyrics.search.call_count == 1
    song.title = 'Changed'
    db.session.commit()
    lyrics.syncedlyrics.search.return_value = 'New plain text'
    assert client.get(route + '/lyrics').json['data']['lrcContent'] == 'New plain text'
    assert lyrics.syncedlyrics.search.call_count == 2
    manual(song, 'Manual replacement')
    assert client.get(route + '/lyrics').json['data']['lrcContent'] == 'Manual replacement'
    manual(song, 'Second replacement')
    assert client.get('/api/lyrics/fetch?trackId=' + str(song.id)).json['data']['lrcContent'] == 'Second replacement'


def test_cached_success_still_requires_authorization(client, grant, isolated):
    song, _, created, route = grant
    lyrics.syncedlyrics.search.return_value = 'Cached'
    assert client.get(route + '/lyrics').status_code == 200
    isolated['now'] = created['expiresAt']
    assert client.get(route + '/lyrics').status_code == 410
    assert lyrics.syncedlyrics.search.call_count == 1


def test_failure_and_absence_can_recover(client, grant):
    route = grant[3] + '/lyrics'
    lyrics.syncedlyrics.search.side_effect = RuntimeError('private provider error')
    assert client.get(route).status_code == 502
    lyrics.syncedlyrics.search.side_effect = None
    assert client.get(route).json['data']['status'] == 'not_found'
    lyrics.syncedlyrics.search.return_value = 'Recovered'
    assert client.get(route).json['data']['lrcContent'] == 'Recovered'


def test_pending_retry_reuses_one_job(client, grant, app):
    import threading
    coordinator = app.extensions['lyrics_coordinator']
    coordinator.wait_seconds = .02
    release = threading.Event()
    def slow(*a, **kw):
        assert release.wait(3)
        return 'Completed after HTTP timeout'
    lyrics.syncedlyrics.search.side_effect = slow
    route = grant[3] + '/lyrics'
    try:
        for _ in range(2):
            response = client.get(route)
            assert response.status_code == 504 and response.json['code'] == 50401
            assert response.headers['Retry-After'] == '1'
        assert lyrics.syncedlyrics.search.call_count == 1
    finally:
        release.set()
        coordinator.pool.shutdown(wait=True)
    assert client.get(route).json['data']['lrcContent'] == 'Completed after HTTP timeout'
    assert lyrics.syncedlyrics.search.call_count == 1


def test_provider_capacity_has_no_waiting_queue(monkeypatch):
    import threading
    coordinator = lyrics.LyricsCoordinator(wait_seconds=.01)
    release = threading.Event()
    def slow(*args):
        assert release.wait(3)
        return ('Recovered', 'Aggregated')
    monkeypatch.setattr(lyrics, '_lookup', slow)
    try:
        for i in range(4):
            with pytest.raises(lyrics.LyricsPending):
                coordinator.read((i,), 'Synthetic', '')
        assert len(coordinator.jobs) == 4
        with pytest.raises(lyrics.LyricsBusy):
            coordinator.read((5,), 'Synthetic', '')
        with pytest.raises(lyrics.LyricsPending):
            coordinator.read((0,), 'Synthetic', '')
        assert len(coordinator.jobs) == 4
    finally:
        release.set()
        coordinator.pool.shutdown(wait=True)
    assert not coordinator.jobs


def test_exact_mebibyte_limit_and_overflow(client, grant):
    lyrics.syncedlyrics.search.return_value = 'x' * (1024 * 1024)
    assert len(client.get(grant[3] + '/lyrics').json['data']['lrcContent']) == 1024 * 1024
    grant[0].title = 'New version'
    db.session.commit()
    lyrics.syncedlyrics.search.return_value += 'x'
    assert client.get(grant[3] + '/lyrics').status_code == 502


def test_cache_lru_ttl_and_song_isolation(monkeypatch):
    coordinator = lyrics.LyricsCoordinator(ttl=10)
    clock = {'now': 1}
    monkeypatch.setattr(lyrics.time, 'monotonic', lambda: clock['now'])
    lookup = Mock(return_value=('Text', 'Aggregated'))
    monkeypatch.setattr(lyrics, '_lookup', lookup)
    try:
        for i in range(34):
            coordinator.read((i,), 'Same title', 'Same artist')
        coordinator.pool.shutdown(wait=True)
        assert len(coordinator.cache) == 32 and (0,) not in coordinator.cache
        assert lookup.call_count == 34
        assert coordinator.read((33,), 'Same title', 'Same artist')[0] == 'Text'
        assert lookup.call_count == 34
        clock['now'] = 12
        # Expired cache must require new work, rather than return stale text.
        with pytest.raises(RuntimeError, match='shutdown'):
            coordinator.read((33,), 'Same title', 'Same artist')
    finally:
        coordinator.pool.shutdown(wait=True)


@pytest.mark.parametrize('field', ['title', 'artist', 'manual_lyrics_id'])
def test_metadata_change_during_lookup_returns_retry(client, grant, monkeypatch, field):
    original = lyrics.read_song_lyrics
    def changed(song):
        result = original(song)
        setattr(song, field, 'b' * 32 if field == 'manual_lyrics_id' else 'Changed')
        db.session.commit()
        return result
    monkeypatch.setattr(lyrics, 'read_song_lyrics', changed)
    lyrics.syncedlyrics.search.return_value = 'Old version'
    response = client.get(grant[3] + '/lyrics')
    assert response.status_code == 409 and response.json['data'] is None


def test_timeout_still_checks_expiry(client, grant, app, isolated):
    import threading
    release = threading.Event()
    coordinator = app.extensions['lyrics_coordinator']
    coordinator.wait_seconds = .02
    def slow(*args, **kwargs):
        isolated['now'] = grant[2]['expiresAt']
        assert release.wait(3)
        return 'Late result'
    lyrics.syncedlyrics.search.side_effect = slow
    try:
        assert client.get(grant[3] + '/lyrics').status_code == 410
    finally:
        release.set()
        coordinator.pool.shutdown(wait=True)


def test_ordinary_timeout_and_busy_contract(client, grant, app):
    import threading
    release = threading.Event()
    coordinator = app.extensions['lyrics_coordinator']
    coordinator.wait_seconds = .02
    def slow(*args, **kwargs):
        assert release.wait(3)
        return 'Late'
    lyrics.syncedlyrics.search.side_effect = slow
    try:
        response = client.get('/api/lyrics/fetch?trackId=' + str(grant[0].id))
        assert response.status_code == 504 and response.headers['Retry-After'] == '1'
        coordinator.capacity = 1
        response = client.get('/api/lyrics/search?trackName=Different')
        assert response.status_code == 503 and response.json['code'] == 50301
        grant[0].title = 'Different version'
        db.session.commit()
        response = client.get(grant[3] + '/lyrics')
        assert response.status_code == 503 and response.json['code'] == 50301
    finally:
        release.set()
        coordinator.pool.shutdown(wait=True)

def test_private_provider_result_never_reused_by_public_or_share(
    kugou_bound, client, grant, admin_headers, auth_headers, monkeypatch,
):
    song, _, _, route = grant
    private = Mock(return_value="[00:00.00] Synthetic private")
    public = Mock(return_value="[00:00.00] Synthetic public")
    monkeypatch.setattr(lyrics.kugou_client, 'fetch_kugou_lyrics', private)
    monkeypatch.setattr(lyrics.syncedlyrics, 'search', public)

    regular = f'/api/lyrics/fetch?trackId={song.id}'
    owner = client.get(regular, headers=admin_headers)
    assert owner.json['data']['source'] == 'KuGou'
    for endpoint, headers in ((regular, {}), (regular, auth_headers),
                              (route + '/lyrics', {}), (route + '/lyrics', admin_headers)):
        response = client.get(endpoint, headers=headers)
        assert response.json['data']['source'] == 'Aggregated'
        assert b'Synthetic private' not in response.data
    assert private.call_count == 1

    kugou_bound.enabled = False
    db.session.commit()
    assert client.get(regular, headers=admin_headers).json['data']['source'] == 'Aggregated'
    assert private.call_count == 1
