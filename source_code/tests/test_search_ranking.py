"""Account-scoped SQL ranking and qualified-event persistence with synthetic data."""
import json
from pathlib import Path
import socket
import pytest
from sqlalchemy import event, text
from app.models.media import MediaFile
from app.models.user import PlayHistory, User
from app.models.play_count import SongPlayCount, PlayEvent
from app.models.playlist import Playlist


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    monkeypatch.setattr(socket.socket, 'connect', lambda *a: pytest.fail('network forbidden'))


def song(db, title, artist='Fixture', album='Album', duration=100):
    item = MediaFile(source_id='synthetic', file_path='/fixture/' + str(MediaFile.query.count()),
                     file_name=title + '.wav', title=title, artist=artist, album=album, duration=duration)
    db.session.add(item)
    db.session.commit()
    return item


def report(client, headers, item, number=1, seconds=30):
    return client.post('/api/user/play-events', headers=headers, json={
        'songId': str(item.id), 'eventId': 'fixture-event-' + str(number).zfill(8), 'listenedSeconds': seconds})


def ranked(client, word, headers=None, **params):
    return client.get('/api/search/', query_string={'q':word, **params}, headers=headers or {})


def test_relevance_frequency_account_and_cross_page(client, db, auth_headers, admin_headers):
    contains = song(db, '小猫')
    prefix = song(db, '猫咪')
    exact = song(db, '猫')
    unrelated = song(db, 'Dog')
    equal = song(db, '小猫二')
    for n in range(5):
        assert report(client, auth_headers, contains, n).status_code == 200
    for n in range(5, 12):
        report(client, auth_headers, unrelated, n)
    report(client, admin_headers, equal, 20)
    expected = [str(exact.id), str(prefix.id), str(contains.id), str(equal.id)]
    assert [s['id'] for s in ranked(client, '猫', auth_headers).json['data']['songs']] == expected
    pages = []
    for page in (1,2):
        response = ranked(client, '猫', auth_headers, page=page, pageSize=2)
        pages += [s['id'] for s in response.json['data']['songs']]
        assert response.json['data']['pagination']['songs']['total'] == 4
    assert pages == expected
    assert client.get('/api/search/suggest?q=猫', headers=auth_headers).json['data']['keywords'] == ['猫', '猫咪', '小猫', '小猫二']
    assert [s['id'] for s in ranked(client, '猫', admin_headers).json['data']['songs']][-2:] == [str(equal.id), str(contains.id)]
    assert [s['id'] for s in ranked(client, '猫').json['data']['songs']][-2:] == [str(contains.id), str(equal.id)]
    assert PlayHistory.query.filter_by(user_id='default-user', song_id=contains.id).count() == 1
    assert db.session.get(SongPlayCount, ('default-user', contains.id)).play_count == 5


def test_cat_response_and_legacy_prefix_reproduction(client, db, auth_headers):
    for title in ['小猫', '夜猫', '黑猫']:
        song(db, title, artist='狸猫歌手')
    assert MediaFile.query.filter(MediaFile.title.like('猫%')).count() == 0
    assert MediaFile.query.filter(MediaFile.artist.like('猫%')).count() == 0
    full = ranked(client, '猫', auth_headers)
    suggest = client.get('/api/search/suggest?q=猫', headers=auth_headers)
    assert len(full.json['data']['songs']) == 3 and len(full.json['data']['artists']) == 1
    assert len(suggest.json['data']['keywords']) == 4
    evidence = {'fixture':'synthetic songs/accounts only; WSGI in-process, no browser/listener',
                'legacy_prefix_title_count':0, 'legacy_prefix_artist_count':0,
                'requests':[{'method':'GET','path':'/api/search/?q=猫','status':full.status_code,'body':full.json},
                            {'method':'GET','path':'/api/search/suggest?q=猫','status':suggest.status_code,'body':suggest.json}]}
    Path(__file__).with_name('search-ranking-evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding='utf-8')


def test_top_n_after_sort_and_dedup(client, db, auth_headers):
    items = [song(db, '小猫' + str(n).zfill(2)) for n in range(20)]
    report(client, auth_headers, items[-1])
    response = client.get('/api/search/suggest?q=猫', headers=auth_headers)
    keys = response.json['data']['keywords']
    assert len(keys) == 8 and keys[0] == items[-1].title and len(set(keys)) == 8
    assert ranked(client, '猫', auth_headers).json['data']['pagination']['songs']['total'] == 20
    assert len(ranked(client, '猫', auth_headers, page=2).json['data']['songs']) == 10


@pytest.mark.parametrize('word', [' ', '', 'absent'])
def test_empty_or_missing(client, db, word):
    assert client.get('/api/search/suggest', query_string={'q':word}).json['data']['keywords'] == []
    response = ranked(client, word)
    if word.strip():
        assert response.json['data']['songs'] == []
    else:
        assert response.json['code'] == 400  # legacy envelope compatibility


def test_literal_wildcards_and_trim(client, db):
    one = song(db, '100%猫')
    song(db, '100其他')
    assert [s['id'] for s in ranked(client, ' 100% ').json['data']['songs']] == [str(one.id)]


def test_event_idempotency_threshold_and_unknown_account(client, db, auth_headers, make_token):
    item = song(db, 'Cat')
    assert not report(client, auth_headers, item, seconds=0).json['data']['counted']
    assert not report(client, auth_headers, item, seconds=29).json['data']['counted']
    assert PlayEvent.query.count() == 0
    assert report(client, auth_headers, item).json['data']['counted']
    assert report(client, auth_headers, item).json['data']['duplicate']
    other = song(db, 'Other')
    assert report(client, auth_headers, other).status_code == 409
    assert db.session.get(SongPlayCount, ('default-user', item.id)).play_count == 1
    assert report(client, {}, item).status_code == 401
    assert report(client, {'Authorization':'Bearer '+make_token('missing')}, item).status_code == 401


def test_short_track_and_legacy_report_not_counted(client, db, auth_headers):
    item = song(db, 'Short', duration=10)
    assert not report(client, auth_headers, item, seconds=7).json['data']['counted']
    assert report(client, auth_headers, item, seconds=8).json['data']['counted']
    client.post('/api/player/interactions/play', headers=auth_headers, json={'id':str(item.id), 'durationPlayed':999})
    assert db.session.get(SongPlayCount, ('default-user', item.id)).play_count == 1


@pytest.mark.parametrize('seconds', [True, -1, '30', 86401])
def test_bad_events(client, db, auth_headers, seconds):
    item = song(db, 'Invalid')
    assert report(client, auth_headers, item, seconds=seconds).status_code == 400
    assert PlayEvent.query.count() == SongPlayCount.query.count() == 0


def test_atomic_failure(client, db, auth_headers, monkeypatch):
    item = song(db, 'Rollback')
    from app.services import play_count
    def fail(*args, **kwargs):
        db.session.flush()
        raise RuntimeError('controlled failure')
    monkeypatch.setattr(play_count, 'add_play_history', fail)
    assert report(client, auth_headers, item).status_code == 500
    assert PlayEvent.query.count() == SongPlayCount.query.count() == 0


def test_commit_failure_and_account_dedup_scope(client, db, auth_headers, admin_headers, monkeypatch):
    item = song(db, 'Count')
    assert report(client, auth_headers, item).json['data']['counted']
    assert report(client, admin_headers, item).json['data']['counted']
    assert SongPlayCount.query.count() == 2
    def fail():
        db.session.flush()
        raise RuntimeError('commit failure')
    with monkeypatch.context() as scoped:
        scoped.setattr(db.session, 'commit', fail)
        assert report(client, auth_headers, item, 2).status_code == 500
    assert PlayEvent.query.count() == 2
    assert db.session.get(SongPlayCount, ('default-user', item.id)).play_count == 1


def test_category_pagination_privacy_and_query_bound(client, db, auth_headers, admin_user):
    for n in range(8):
        song(db, '猫'+str(n), artist='猫歌手'+str(n), album='猫专辑'+str(n))
    db.session.add(Playlist(id='private-other', name='猫', user_id=admin_user.id))
    db.session.commit()
    statements = []
    def record(conn, cursor, statement, parameters, context, many):
        statements.append(statement)
    event.listen(db.engine, 'before_cursor_execute', record)
    try:
        result = ranked(client, '猫', auth_headers, page=2, pageSize=2).json['data']
    finally:
        event.remove(db.engine, 'before_cursor_execute', record)
    assert len(result['artists']) == len(result['albums']) == 2
    assert result['pagination']['artists']['total'] == 8
    assert result['playlists'] == []
    assert len(statements) <= 12
    assert any('LIMIT' in s and 'ORDER BY' in s and 'song_play_count' in s for s in statements)


def test_migration_preserve_and_restart(tmp_path):
    from app import create_app
    from app.extensions import db
    from config import Config
    from flask_migrate import upgrade
    from app.utils.jwt import encode_token
    class Isolated(Config):
        TESTING = True
        HEALTH_MONITOR_ENABLED = False
        AUTO_CREATE_SCHEMA = False
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path/'isolated.db').as_posix()
    application = create_app(Isolated)
    with application.app_context():
        upgrade(revision='008_merge_share_cover')
        db.session.execute(text("INSERT INTO user (id,role,is_active,password_hash) VALUES ('keep','user',1,'synthetic-hash')"))
        db.session.execute(text("INSERT INTO media_file (id,source_id,file_path,title) VALUES (1,'fixture','/fake','猫')"))
        db.session.execute(text("INSERT INTO play_history (user_id,song_id,duration_played) VALUES ('keep',1,999)"))
        db.session.commit()
        upgrade()
        assert SongPlayCount.query.count() == 0
        assert PlayHistory.query.count() == 1
        headers = {'Authorization':'Bearer '+encode_token('keep')}
        client = application.test_client()
        item = db.session.get(MediaFile, 1)
        assert report(client, headers, item).status_code == 200
        db.session.remove()
        db.engine.dispose()
    reopened = create_app(Isolated)
    with reopened.app_context():
        assert db.session.get(SongPlayCount, ('keep',1)).play_count == 1
        assert db.session.execute(text("SELECT password_hash FROM user WHERE id='keep'")).scalar() == 'synthetic-hash'
        assert report(reopened.test_client(), headers, db.session.get(MediaFile,1)).json['data']['duplicate']
        db.session.remove()
        db.engine.dispose()
