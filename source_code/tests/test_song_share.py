"""Server-controlled single-song grants: time, actor, binding and metadata boundaries."""
import io
from pathlib import Path
import socket

import pytest
from PIL import Image
from werkzeug.datastructures import FileStorage

from app.extensions import db
from app.models.media import MediaFile
from app.models.song_share import SongShare
from app.models.storage import StorageSource
from app.models.user import User
from app.services import song_share_service as shares
from app.utils.cache import save_cover_file
from app.utils.crypto import generate_preview_token


@pytest.fixture(autouse=True)
def isolated_clock_network_and_cache(monkeypatch, app, tmp_path):
    clock = {'now': 1800000000}
    monkeypatch.setattr(shares, 'now_epoch', lambda: clock['now'])
    monkeypatch.setattr(socket.socket, 'connect', lambda *a, **kw: pytest.fail('network forbidden'))
    monkeypatch.setitem(app.config, 'CACHE_DIR', str(tmp_path / 'cache'))
    monkeypatch.setitem(app.config, 'SONG_SHARE_PUBLIC_AVATAR_ORIGINS', [])
    monkeypatch.setattr(app, 'static_folder', str(tmp_path / 'static'))
    yield clock


@pytest.fixture
def media(default_user):
    source = StorageSource(id='synthetic-source', name='Private fixture source', type='local',
                           status='connected', config_json='{"path":"/not-real-private","password":"fixture-secret"}')
    song = MediaFile(source_id=source.id, file_path='/not-real-private/song.mp3',
                     title='真实曲名', artist='真实歌手', duration=42, file_size=1024)
    db.session.add_all([source, song])
    db.session.commit()
    return song


def create(client, headers, song):
    response = client.post('/api/shares', headers=headers, json={'songId': str(song.id)})
    assert response.status_code == 200, response.json
    assert response.headers['Cache-Control'] == 'no-store'
    assert response.headers['Referrer-Policy'] == 'no-referrer'
    return response.json['data']


def test_real_actor_fixed_time_and_anonymous_read(client, media, auth_headers, admin_headers, admin_user):
    created = create(client, auth_headers, media)
    assert created['expiresAt'] - created['createdAt'] == 86400
    assert created['sharer'] == {'nickname': 'MusicLover', 'avatarUrl': None}
    assert created['song'] == {'id': str(media.id), 'title': '真实曲名', 'artist': '真实歌手', 'duration': 42, 'coverUrl': None}
    assert created['pagePath'] == 'share/' + created['shareToken']
    public = client.get('/api/shares/' + created['shareToken'])
    assert public.status_code == 200
    assert public.json['data'] == {k: v for k, v in created.items() if k not in {'pagePath', 'shareToken'}}
    # Recipient identity cannot replace the true creator, even if a login header is present.
    other = client.get('/api/shares/' + created['shareToken'], headers=admin_headers)
    assert other.json == public.json
    second = create(client, admin_headers, media)
    assert second['sharer']['nickname'] == admin_user.nickname
    assert second['shareId'] != created['shareId']
    assert SongShare.query.count() == 2


@pytest.mark.parametrize('delta,status', [(0, 200), (86399, 200), (86400, 410), (86401, 410), (-1, 403)])
def test_expiry_exact_boundary_does_not_slide(client, media, auth_headers, isolated_clock_network_and_cache, delta, status):
    created = create(client, auth_headers, media)
    isolated_clock_network_and_cache['now'] = created['createdAt'] + delta
    for _ in range(2):
        response = client.get('/api/shares/' + created['shareToken'])
        assert response.status_code == status
        stored = db.session.get(SongShare, created['shareId'])
        assert stored.created_at == created['createdAt']
        assert stored.expires_at == created['expiresAt']
        if status == 410:
            assert response.json == {'code': 41000, 'message': '分享已失效', 'data': None}


@pytest.mark.parametrize('kind', ['anonymous', 'bad_login', 'expired_login', 'disabled', 'missing_account'])
def test_creation_requires_existing_active_account(client, media, default_user, make_token, kind):
    headers = {}
    if kind == 'bad_login':
        headers = {'Authorization': 'Bearer invalid'}
    if kind == 'expired_login':
        headers = {'Authorization': 'Bearer ' + make_token(default_user.id, expires_hours=-1)}
    if kind == 'disabled':
        default_user.is_active = False
        db.session.commit()
        headers = {'Authorization': 'Bearer ' + make_token(default_user.id)}
    if kind == 'missing_account':
        headers = {'Authorization': 'Bearer ' + make_token('absent-account')}
    response = client.post('/api/shares', headers=headers, json={'songId': str(media.id)})
    assert response.status_code == 401
    assert response.json['code'] == 41001 and SongShare.query.count() == 0


@pytest.mark.parametrize('payload', [None, [], {}, {'songId': True}, {'songId': None}, {'songId': 0},
                                     {'songId': -1}, {'songId': 'x'}, {'songId': '9' * 30},
                                     {'songId': '1', 'creatorId': 'other'}, {'songId': '1', 'expiresAt': 9999999999},
                                     {'songId': '1', 'nickname': 'fake'}, {'songId': '1', 'url': 'http://private.invalid'}])
def test_client_cannot_select_actor_lifetime_or_source(client, auth_headers, media, payload):
    import json
    response = client.post('/api/shares', headers=auth_headers, data=json.dumps(payload), content_type='application/json')
    assert response.status_code == 400
    assert SongShare.query.count() == 0


@pytest.mark.parametrize('kind,status', [('unknown_song', 404), ('offline', 503), ('missing_source', 503),
                                       ('unsupported_type', 503), ('empty_path', 404)])
def test_unavailable_song_cannot_be_shared(client, media, auth_headers, kind, status):
    source = db.session.get(StorageSource, media.source_id)
    if kind == 'unknown_song':
        db.session.delete(media)
    elif kind == 'offline':
        source.status = 'offline'
    elif kind == 'missing_source':
        db.session.delete(source)
    elif kind == 'unsupported_type':
        source.type = 'unknown'
    else:
        media.file_path = ''
    db.session.commit()
    response = client.post('/api/shares', headers=auth_headers, json={'songId': str(media.id)})
    assert response.status_code == status
    assert SongShare.query.count() == 0


@pytest.mark.parametrize('kind,status', [('deleted_song', 404), ('offline', 503), ('deleted_creator', 410),
                                       ('disabled_creator', 410), ('path_replaced', 403), ('source_config_replaced', 403),
                                       ('size_replaced', 403), ('source_replaced', 503), ('creator_replaced', 403)])
def test_grant_rechecks_availability_and_record_binding(client, media, default_user, auth_headers, kind, status):
    created = create(client, auth_headers, media)
    if kind == 'deleted_song':
        db.session.delete(media)
    elif kind == 'offline':
        db.session.get(StorageSource, media.source_id).status = 'offline'
    elif kind == 'deleted_creator':
        db.session.delete(default_user)
    elif kind == 'disabled_creator':
        default_user.is_active = False
    elif kind == 'path_replaced':
        media.file_path = '/not-real-private/another.mp3'
    elif kind == 'source_config_replaced':
        db.session.get(StorageSource, media.source_id).config_json = '{"path":"/different-private"}'
    elif kind == 'size_replaced':
        media.file_size += 1
    elif kind == 'creator_replaced':
        from datetime import datetime
        identity = default_user.id
        db.session.delete(default_user)
        db.session.flush()
        db.session.add(User(id=identity, nickname='Replacement account', role='user', created_at=datetime(2020, 1, 1)))
    else:
        media.source_id = 'other-source'
    db.session.commit()
    response = client.get('/api/shares/' + created['shareToken'])
    assert response.status_code == status and response.json['data'] is None


def test_tampering_unknown_id_and_song_mismatch(client, media, auth_headers):
    created = create(client, auth_headers, media)
    token = created['shareToken']
    assert client.get('/api/shares/' + token + 'tampered').status_code == 403
    unknown = shares._serializer().dumps({'v': 1, 'shareId': 'f' * 32, 'songId': str(media.id)})
    assert client.get('/api/shares/' + unknown).status_code == 404
    wrong = shares._serializer().dumps({'v': 1, 'shareId': created['shareId'], 'songId': str(media.id + 1)})
    assert client.get('/api/shares/' + wrong).status_code == 403
    assert client.get('/api/shares/' + token + '?songId=' + str(media.id + 1)).status_code == 403
    assert client.get('/api/shares/' + token + '?songId=' + str(media.id)).status_code == 200
    with pytest.raises(shares.ShareError) as caught:
        shares.resolve_song_share(token, expected_song_id=media.id + 1)
    assert caught.value.status == 403
    assert shares.resolve_song_share(token, expected_song_id=media.id).song.id == media.id


@pytest.mark.parametrize('payload', [None, [], {}, {'v': True, 'shareId': 'a' * 32, 'songId': '1'},
                                     {'v': 2, 'shareId': 'a' * 32, 'songId': '1'},
                                     {'v': 1, 'shareId': '../x', 'songId': '1'},
                                     {'v': 1, 'shareId': 'a' * 32, 'songId': []},
                                     {'v': 1, 'shareId': 'a' * 32, 'songId': '1', 'role': 'admin'}])
def test_even_signed_malformed_payloads_are_rejected(client, payload):
    assert client.get('/api/shares/' + shares._serializer().dumps(payload)).status_code == 403


def test_login_preview_and_share_tokens_are_separate_purposes(client, media, auth_headers):
    created = create(client, auth_headers, media)
    assert client.get('/api/shares/' + auth_headers['Authorization'].split()[1]).status_code == 403
    assert client.get('/api/shares/' + generate_preview_token({'path': '/fake'})).status_code == 403
    share_headers = {'Authorization': 'Bearer ' + created['shareToken']}
    assert client.get('/api/auth/me', headers=share_headers).status_code == 401
    assert client.post('/api/user/favorites/add', headers=share_headers, json={'id': str(media.id)}).status_code == 401
    assert client.post('/api/shares', headers=share_headers, json={'songId': str(media.id)}).status_code == 401


def test_public_projection_does_not_leak_storage_or_login_details(client, media, default_user, auth_headers):
    default_user.password_hash = 'fixture-private-password-hash'
    default_user.username = 'fixture-private-login-name'
    db.session.commit()
    data = create(client, auth_headers, media)
    assert set(data['sharer']) == {'nickname', 'avatarUrl'}
    assert set(data['song']) == {'id', 'title', 'artist', 'duration', 'coverUrl'}
    text = str(data)
    for value in ['/not-real-private', 'fixture-secret', 'fixture-private-password-hash',
                  'fixture-private-login-name', 'synthetic-source', auth_headers['Authorization'].split()[1]]:
        assert value not in text
    default_user.nickname = '更新后的公开昵称'
    media.title = '更新后的歌名'
    db.session.commit()
    reread = client.get('/api/shares/' + data['shareToken']).json['data']
    assert reread['sharer']['nickname'] == default_user.nickname and reread['song']['title'] == media.title
    assert reread['expiresAt'] == data['expiresAt']


def test_cover_and_local_avatar_reuse_scoped_expiring_assets(client, media, auth_headers, default_user, app, isolated_clock_network_and_cache):
    output = io.BytesIO()
    Image.new('RGB', (4, 4), 'blue').save(output, format='PNG')
    raw = output.getvalue()
    media.cover_id = save_cover_file(FileStorage(stream=io.BytesIO(raw), filename='cover.png', content_type='image/png'))
    root = Path(app.static_folder) / 'avatars'
    root.mkdir(parents=True)
    (root / 'real.png').write_bytes(raw)
    default_user.avatar_url = '/static/avatars/real.png'
    db.session.commit()
    created = create(client, auth_headers, media)
    for key, value in [('coverUrl', created['song']['coverUrl']), ('avatarUrl', created['sharer']['avatarUrl'])]:
        assert value and value.startswith('/api/shares/' + created['shareToken'])
        response = client.get(value)
        assert response.status_code == 200 and response.data == raw and response.mimetype == 'image/png'
        assert response.headers['Cache-Control'] == 'no-store'
        response.close()
        head = client.head(value)
        assert head.status_code == 200
        head.close()
    isolated_clock_network_and_cache['now'] = created['expiresAt']
    assert client.get(created['song']['coverUrl']).status_code == 410
    assert client.head(created['sharer']['avatarUrl']).status_code == 410


@pytest.mark.parametrize('value', ['http://10.0.0.1/a.png', 'https://127.0.0.1/a.png', 'https://localhost/a.png', 'https://127.1/a.png',
                                   'https://unlisted.example/a.png', 'https://cdn.example/a.png?token=secret',
                                   'https://user:secret@cdn.example/a.png', 'data:image/png;base64,AA==',
                                   '/static/avatars/../../private.png', '/api/private/avatar', '/static/avatars/missing.png'])
def test_unsafe_or_unavailable_avatars_are_omitted(client, media, auth_headers, default_user, app, value):
    app.config['SONG_SHARE_PUBLIC_AVATAR_ORIGINS'] = ['https://cdn.example', 'https://127.0.0.1', 'https://localhost', 'https://127.1']
    default_user.avatar_url = value
    db.session.commit()
    assert create(client, auth_headers, media)['sharer']['avatarUrl'] is None


def test_only_vetted_public_avatar_origin_can_pass_without_remote_fetch(client, media, auth_headers, default_user, app):
    app.config['SONG_SHARE_PUBLIC_AVATAR_ORIGINS'] = ['https://cdn.example']
    default_user.avatar_url = 'https://cdn.example/public/real-avatar.png'
    db.session.commit()
    assert create(client, auth_headers, media)['sharer']['avatarUrl'] == default_user.avatar_url


@pytest.mark.parametrize('query', ['id=1', 'url=http://private.invalid', 'songId=1&songId=2', 'songId=bad'])
def test_public_route_rejects_arbitrary_source_or_ambiguous_inputs(client, media, auth_headers, query):
    created = create(client, auth_headers, media)
    response = client.get('/api/shares/' + created['shareToken'] + '?' + query)
    assert response.status_code == 400


def test_database_failure_is_sanitized(client, media, auth_headers, monkeypatch):
    with monkeypatch.context() as scoped:
        scoped.setattr(db.session, 'commit', lambda: (_ for _ in ()).throw(RuntimeError('/private?password=secret')))
        response = client.post('/api/shares', headers=auth_headers, json={'songId': str(media.id)})
        assert response.status_code == 500 and response.json == {'code': 50000, 'message': '分享暂不可用', 'data': None}
    assert SongShare.query.count() == 0


def test_persisted_grant_survives_new_app_without_renewal(tmp_path, monkeypatch):
    from app import create_app
    from app.utils.jwt import encode_token
    from config import Config
    class IsolatedConfig(Config):
        TESTING = True
        SECRET_KEY = 'same-persisted-test-key'
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'persist.db').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')
    first = create_app(IsolatedConfig)
    with first.app_context():
        db.session.add(User(id='creator', nickname='持久化分享人', role='user'))
        db.session.add(StorageSource(id='src', type='local', name='Fixture', status='connected', config_json='{}'))
        song = MediaFile(source_id='src', file_path='/fake/song.mp3', title='Fixture')
        db.session.add(song)
        db.session.commit()
        created = create(first.test_client(), {'Authorization': 'Bearer ' + encode_token('creator')}, song)
        db.session.remove()
        db.engine.dispose()
    monkeypatch.setattr(shares, 'now_epoch', lambda: created['createdAt'] + 500)
    second = create_app(IsolatedConfig)
    with second.app_context():
        response = second.test_client().get('/api/shares/' + created['shareToken'])
        assert response.status_code == 200
        assert response.json['data']['expiresAt'] == created['expiresAt']
        db.session.remove()
        db.engine.dispose()


def test_migration_adds_only_share_table_and_preserves_existing_rows(tmp_path):
    from app import create_app
    from config import Config
    from flask_migrate import upgrade, downgrade
    from sqlalchemy import create_engine, inspect, text
    root = Path(__file__).resolve().parents[1]
    class MigrationConfig(Config):
        TESTING = True
        AUTO_CREATE_SCHEMA = False
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'migration.db').as_posix()
    application = create_app(MigrationConfig)
    with application.app_context():
        upgrade(directory=str(root / 'migrations'), revision='006_playlist_cover')
        engine = create_engine(MigrationConfig.SQLALCHEMY_DATABASE_URI)
        with engine.begin() as conn:
            conn.execute(text("INSERT INTO user (id,role,nickname) VALUES ('keep','user','Preserved')"))
        before = set(inspect(engine).get_table_names())
        upgrade(directory=str(root / 'migrations'), revision='007_song_share')
        assert set(inspect(engine).get_table_names()) == before | {'song_share'}
        assert {i['name'] for i in inspect(engine).get_indexes('song_share')} == {'ix_song_share_song_id', 'ix_song_share_creator_id', 'ix_song_share_expires_at'}
        assert inspect(engine).get_check_constraints('song_share')[0]['name'] == 'ck_song_share_fixed_lifetime'
        with engine.connect() as conn:
            assert conn.execute(text("SELECT nickname FROM user WHERE id='keep'")).scalar() == 'Preserved'
        downgrade(directory=str(root / 'migrations'), revision='006_playlist_cover')
        assert set(inspect(engine).get_table_names()) == before
        engine.dispose()
