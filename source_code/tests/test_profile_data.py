"""Current account totals must match full renderable lists, never page length."""
from datetime import datetime, timedelta
import socket

import pytest
from flask_sqlalchemy.query import Query

from app.models.media import MediaFile
from app.models.playlist import Playlist
from app.models.storage import StorageSource
from app.models.user import Favorite, PlayHistory
from app.services.user_service import HISTORY_LIMIT


@pytest.fixture(autouse=True)
def isolate_network(monkeypatch, tmp_path, app):
    monkeypatch.setattr(socket.socket, 'connect', lambda *a, **kw: pytest.fail('network forbidden'))
    monkeypatch.setitem(app.config, 'CACHE_DIR', str(tmp_path / 'cache'))


@pytest.fixture
def collections(db, default_user, admin_user):
    now = datetime(2026, 1, 1)
    songs = []
    for i in range(7):
        song = MediaFile(source_id='synthetic', file_path=f'/fake/{i}.mp3', title=f'Fixture song {i}')
        db.session.add(song)
        songs.append(song)
    db.session.flush()
    for i, song in enumerate(songs[:5]):
        db.session.add(Favorite(user_id=default_user.id, song_id=song.id, added_at=now + timedelta(seconds=i)))
        db.session.add(PlayHistory(user_id=default_user.id, song_id=song.id, played_at=now + timedelta(seconds=i)))
    db.session.add(Favorite(user_id=admin_user.id, song_id=songs[5].id))
    db.session.add(PlayHistory(user_id=admin_user.id, song_id=songs[6].id))
    # Dangling records can remain after existing source deletion; neither list nor total counts them.
    db.session.add(Favorite(user_id=default_user.id, song_id=99999))
    db.session.add(PlayHistory(user_id=default_user.id, song_id=99999))
    db.session.add_all([
        Playlist(id='owned-1', user_id=default_user.id, name='Owner playlist 1'),
        Playlist(id='owned-2', user_id=default_user.id, name='Owner playlist 2'),
        Playlist(id='other', user_id=admin_user.id, name='Other playlist'),
    ])
    db.session.commit()
    return songs


def summary(client, headers):
    response = client.get('/api/user/collection-summary', headers=headers)
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'no-store'
    assert 'Authorization' in response.vary
    return response.json['data']


@pytest.mark.parametrize('key', ['favorites', 'history'])
def test_total_is_full_query_not_page_and_matches_all_pages(client, collections, auth_headers, key):
    count = summary(client, auth_headers)['collections'][key]['count']
    assert count == 5
    collected = []
    for page, length in [(1, 2), (2, 2), (3, 1), (4, 0)]:
        response = client.get(f'/api/user/{key}?page={page}&pageSize=2', headers=auth_headers)
        assert response.status_code == 200
        data = response.json['data']
        assert data['pagination'] == {'page': page, 'pageSize': 2, 'total': count,
                                      'totalPages': 3, 'hasNextPage': page < 3}
        assert len(data['list']) == length
        collected.extend(item['id'] for item in data['list'])
    assert collected == [str(s.id) for s in reversed(collections[:5])]
    assert len(set(collected)) == count


def test_user_id_cannot_be_selected_by_request_and_switch_isolated(client, collections, auth_headers, admin_headers):
    a = summary(client, auth_headers)
    b = summary(client, admin_headers)
    assert a['userId'] == 'default-user' and b['userId'] == 'admin-user'
    assert [a['collections'][k]['count'] for k in ['favorites', 'playlists', 'history']] == [5, 2, 5]
    assert [b['collections'][k]['count'] for k in ['favorites', 'playlists', 'history']] == [1, 1, 1]
    forged = client.get('/api/user/collection-summary?userId=default-user', headers=admin_headers)
    assert forged.json['data'] == b
    for key in ['favorites', 'history']:
        other = client.get(f'/api/user/{key}?userId=default-user', headers=admin_headers).json['data']
        expected = collections[5 if key == 'favorites' else 6].id
        assert [item['id'] for item in other['list']] == [str(expected)]
    assert len(client.get('/api/playlists/', headers=auth_headers).json['data']) == a['collections']['playlists']['count']
    assert len(client.get('/api/playlists/', headers=admin_headers).json['data']) == b['collections']['playlists']['count']
    assert client.get('/api/user/collection-summary').status_code == 401
    assert summary(client, auth_headers) == a


def test_real_zero_and_unavailable_are_different(client, auth_headers):
    data = summary(client, auth_headers)
    assert set(data['collections']) == {'favorites', 'playlists', 'history', 'downloads', 'cloud'}
    for key in ['favorites', 'playlists', 'history']:
        assert data['collections'][key]['status'] == 'ready'
        assert data['collections'][key]['count'] == 0
        assert data['collections'][key]['reason'] is None
    for key in ['downloads', 'cloud']:
        assert data['collections'][key]['status'] == 'unavailable'
        assert data['collections'][key]['count'] is None
        assert data['collections'][key]['reason']
    for key in ['favorites', 'history']:
        empty = client.get(f'/api/user/{key}', headers=auth_headers).json['data']
        assert empty['list'] == [] and empty['pagination']['total'] == 0
        assert empty['pagination']['totalPages'] == 0 and not empty['pagination']['hasNextPage']


def test_shared_library_and_uploads_cannot_fake_personal_cloud_or_downloads(client, db, auth_headers):
    from app.models.upload_history import UploadHistory
    db.session.add(StorageSource(id='shared', name='Shared fixture', type='webdav', status='connected', config_json='{}'))
    db.session.add(MediaFile(source_id='shared', file_path='/fake/not-owned.mp3'))
    db.session.add(UploadHistory(kind='song', status='success', actor='default-user'))
    db.session.commit()
    data = summary(client, auth_headers)['collections']
    assert data['cloud']['count'] is None and data['cloud']['reason'] == 'NO_ACCOUNT_CLOUD_OWNERSHIP'
    assert data['downloads']['count'] is None and data['downloads']['reason'] == 'CLIENT_CONFIRMED_SAVE_RECORDS_REQUIRED'


@pytest.mark.parametrize('path', ['/api/user/collection-summary', '/api/user/favorites', '/api/user/history'])
@pytest.mark.parametrize('kind', ['missing', 'malformed', 'expired', 'disabled'])
def test_auth_failure_is_not_a_zero_count(client, db, default_user, make_token, path, kind):
    headers = {}
    if kind == 'malformed':
        headers = {'Authorization': 'Bearer invalid'}
    elif kind == 'expired':
        headers = {'Authorization': 'Bearer ' + make_token(default_user.id, expires_hours=-1)}
    elif kind == 'disabled':
        default_user.is_active = False
        db.session.commit()
        headers = {'Authorization': 'Bearer ' + make_token(default_user.id)}
    response = client.get(path, headers=headers)
    assert response.status_code == 401
    assert response.json == {'code': 41001, 'message': 'authentication required', 'data': None}


@pytest.mark.parametrize('key', ['favorites', 'history'])
@pytest.mark.parametrize('query', ['page=0', 'page=-1', 'page=abc', 'page=1.5', 'page=2147483648',
                                  'pageSize=0', 'pageSize=-1', 'pageSize=201', 'pageSize=abc'])
def test_invalid_pagination_is_an_error(client, auth_headers, key, query):
    response = client.get(f'/api/user/{key}?{query}', headers=auth_headers)
    assert response.status_code == 400 and response.json['code'] == 40000
    assert response.json['data'] is None


@pytest.mark.parametrize('key', ['favorites', 'history'])
def test_order_has_deterministic_tie_break_and_legacy_duplicates_match_total(client, db, auth_headers, key):
    model, field = (Favorite, 'added_at') if key == 'favorites' else (PlayHistory, 'played_at')
    song = MediaFile(source_id='synthetic', file_path='/fake/duplicate.mp3')
    db.session.add(song)
    db.session.flush()
    for _ in range(3):
        db.session.add(model(user_id='default-user', song_id=song.id, **{field: datetime(2026, 1, 1)}))
    db.session.commit()
    # Preserve existing list record semantics rather than silently de-duplicating old data.
    assert summary(client, auth_headers)['collections'][key]['count'] == 3
    data = client.get(f'/api/user/{key}?pageSize=200', headers=auth_headers).json['data']
    assert data['pagination']['total'] == len(data['list']) == 3


def test_repeat_play_updates_one_history_record_and_refreshes_counts(client, collections, auth_headers, db):
    before = summary(client, auth_headers)
    target = collections[0].id
    for _ in range(2):
        assert client.post('/api/player/interactions/play', headers=auth_headers, json={'id': str(target), 'durationPlayed': 45}).status_code == 200
    after = summary(client, auth_headers)
    assert before['collections']['history']['count'] == after['collections']['history']['count'] == 5
    first = client.get('/api/user/history?pageSize=1', headers=auth_headers).json['data']['list'][0]
    assert first['id'] == str(target)
    assert PlayHistory.query.filter_by(user_id='default-user', song_id=target).count() == 1


def test_history_retention_limit_is_not_lifetime_play_count(client, db, auth_headers):
    songs = []
    for i in range(HISTORY_LIMIT + 1):
        song = MediaFile(source_id='synthetic', file_path=f'/fake/limit-{i}.mp3')
        db.session.add(song)
        songs.append(song)
    db.session.flush()
    for i, song in enumerate(songs[:-1]):
        db.session.add(PlayHistory(user_id='default-user', song_id=song.id, played_at=datetime(2026, 1, 1) + timedelta(seconds=i)))
    db.session.commit()
    assert client.post('/api/player/interactions/play', headers=auth_headers, json={'id': str(songs[-1].id)}).status_code == 200
    assert summary(client, auth_headers)['collections']['history']['count'] == HISTORY_LIMIT
    assert not PlayHistory.query.filter_by(song_id=songs[0].id).first()
    page = client.get('/api/user/history?pageSize=1', headers=auth_headers).json['data']
    assert page['pagination']['total'] == HISTORY_LIMIT and len(page['list']) == 1


def test_successful_favorite_and_playlist_writes_reflected_without_mutating_other_user(client, collections, auth_headers, admin_headers):
    before_other = summary(client, admin_headers)
    song_id = str(collections[0].id)
    assert client.post('/api/player/interactions/favorite', headers=auth_headers, json={'id': song_id}).status_code == 200
    assert summary(client, auth_headers)['collections']['favorites']['count'] == 4
    assert client.post('/api/user/favorites/add', headers=auth_headers, json={'id': song_id}).status_code == 200
    assert summary(client, auth_headers)['collections']['favorites']['count'] == 5
    new = client.post('/api/playlists/', headers=auth_headers, json={'name': 'New fixture playlist'}).json['data']['id']
    assert summary(client, auth_headers)['collections']['playlists']['count'] == 3
    assert client.delete('/api/playlists/' + new, headers=auth_headers).status_code == 200
    assert summary(client, auth_headers)['collections']['playlists']['count'] == 2
    assert summary(client, admin_headers) == before_other


def test_deleted_media_never_inflates_list_or_summary(client, db, collections, auth_headers):
    db.session.delete(collections[0])
    db.session.commit()
    for key in ['favorites', 'history']:
        assert summary(client, auth_headers)['collections'][key]['count'] == 4
        data = client.get(f'/api/user/{key}?pageSize=200', headers=auth_headers).json['data']
        assert data['pagination']['total'] == len(data['list']) == 4


@pytest.mark.parametrize('path', ['/api/user/collection-summary', '/api/user/favorites', '/api/user/history'])
def test_database_failure_is_500_not_zero(client, auth_headers, monkeypatch, path):
    def fail(*args, **kwargs):
        raise RuntimeError('synthetic isolated query failure')
    monkeypatch.setattr(Query, 'count' if path.endswith('summary') else 'paginate', fail)
    response = client.get(path, headers=auth_headers)
    assert response.status_code == 500
    assert response.json == {'code': 50000, 'message': 'Unable to load account collections', 'data': None}
    assert response.headers['Cache-Control'] == 'no-store'
