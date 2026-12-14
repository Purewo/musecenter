"""Playlist edits: real image decoding, owner checks, atomic writes and persistence."""
import io
import socket

import pytest
from PIL import Image
from werkzeug.datastructures import MultiDict, FileStorage

from app.models.playlist import Playlist, PlaylistTrack
from app.models.media import MediaFile
from app.utils.cache import save_cover_file


def image_bytes(fmt='PNG'):
    output = io.BytesIO()
    Image.new('RGB', (8, 8), 'purple').save(output, format=fmt)
    return output.getvalue()


@pytest.fixture(autouse=True)
def no_network(monkeypatch, app, tmp_path):
    monkeypatch.setattr(socket.socket, 'connect', lambda *args: pytest.fail('network forbidden'))
    monkeypatch.setitem(app.config, 'CACHE_DIR', str(tmp_path / 'images'))


@pytest.fixture
def playlist(db, default_user):
    pl = Playlist(id='own', name='Before', description='Original', user_id=default_user.id)
    db.session.add(pl)
    db.session.commit()
    return pl


@pytest.fixture
def songs(db, playlist):
    cover_id = save_cover_file(FileStorage(stream=io.BytesIO(image_bytes()), filename='x.png', content_type='image/png'))
    rows = []
    for number in range(3):
        song = MediaFile(source_id='isolated', file_path=f'/fake/{number}.mp3',
                         file_name=f'{number}.mp3', cover_id=cover_id if number != 1 else None)
        db.session.add(song)
        db.session.flush()
        rows.append(song)
    db.session.add_all([PlaylistTrack(playlist_id=playlist.id, song_id=song.id, sort_order=i) for i, song in enumerate(rows[:2])])
    db.session.commit()
    return rows


def put_image(client, headers, raw=None, filename='x.png', path='own', **fields):
    return client.put(f'/api/playlists/{path}', headers=headers, content_type='multipart/form-data',
                      data={**fields, 'cover': (io.BytesIO(image_bytes() if raw is None else raw), filename)})


def persisted(client, headers, db):
    db.session.remove()  # Force a fresh ORM session rather than reading an identity-map object.
    detail = client.get('/api/playlists/own', headers=headers).json['data']['info']
    listed = client.get('/api/playlists/', headers=headers).json['data'][0]
    assert listed == detail
    return detail


@pytest.mark.parametrize('fmt,filename', [('PNG', 'cover.png'), ('JPEG', 'cover.jpeg')])
def test_owner_upload_text_atomic_and_repeatable(client, db, playlist, auth_headers, fmt, filename):
    raw = image_bytes(fmt)
    response = put_image(client, auth_headers, raw, filename, name='After', description='New')
    assert response.status_code == 200
    first = response.json['data']
    assert first['coverSource'] == 'upload'
    assert first['coverSongId'] is None
    assert first['name'] == 'After' and first['description'] == 'New'
    assert persisted(client, auth_headers, db) == first
    assert client.get(first['coverUrl']).data == raw
    second = put_image(client, auth_headers, raw, filename, name='After', description='New')
    assert second.json['data']['coverUrl'] == first['coverUrl']
    assert Playlist.query.count() == 1


def test_song_selection_manual_precedence_survives_track_removal(client, db, playlist, songs, auth_headers):
    manual_id = save_cover_file(FileStorage(stream=io.BytesIO(image_bytes('JPEG')), filename='x.jpg', content_type='image/jpeg'))
    songs[0].manual_cover_id = manual_id
    song_id = songs[0].id
    db.session.commit()
    result = client.put('/api/playlists/own', headers=auth_headers,
                        json={'name': 'Selected', 'description': 'Chosen', 'coverSource': 'song', 'coverSongId': str(song_id)})
    assert result.status_code == 200
    info = persisted(client, auth_headers, db)
    assert info['coverUrl'].endswith(manual_id)
    assert info['coverSongId'] == str(song_id)
    client.post('/api/playlists/own/tracks/remove', headers=auth_headers, json={'ids': [song_id]})
    assert persisted(client, auth_headers, db)['coverUrl'] == info['coverUrl']


@pytest.mark.parametrize('which', ['outside', 'no_cover', 'missing', 'removed', 'missing_file'])
def test_bad_song_selection_changes_nothing(client, db, playlist, songs, auth_headers, which):
    song_id = songs[2].id if which == 'outside' else songs[1].id if which == 'no_cover' else 999
    if which == 'removed':
        song_id = songs[0].id
        PlaylistTrack.query.filter_by(song_id=song_id).delete()
        db.session.commit()
    if which == 'missing_file':
        song_id = songs[0].id
        songs[0].cover_id = 'unavailable'
        db.session.commit()
    result = client.put('/api/playlists/own', headers=auth_headers,
                        json={'name': 'Do not save', 'coverSource': 'song', 'coverSongId': song_id})
    assert result.status_code == 400
    assert persisted(client, auth_headers, db)['name'] == 'Before'


@pytest.mark.parametrize('value', [None, True, [], {}, '', 'x', '1.5', -1, 0, '9' * 30])
def test_malformed_song_ids(client, playlist, auth_headers, value):
    response = client.put('/api/playlists/own', headers=auth_headers, json={'coverSource': 'song', 'coverSongId': value})
    assert response.status_code == 400


@pytest.mark.parametrize('payload', [[], None, {'name': ''}, {'name': 'x' * 101}, {'name': 3},
                                     {'description': None}, {'description': 'x' * 256},
                                     {'coverSource': []}, {'coverSource': {}}, {'coverSource': 'upload'},
                                     {'coverSource': None}, {'coverUrl': '/fake'}, {'coverSongId': '1'}])
def test_invalid_json_is_rejected_atomically(client, playlist, auth_headers, payload):
    import json
    response = client.put('/api/playlists/own', headers=auth_headers, data=json.dumps(payload), content_type='application/json')
    assert response.status_code == 400
    assert playlist.name == 'Before'


@pytest.mark.parametrize('raw,filename', [(b'fake', 'fake.png'), (b'', 'empty.jpg'),
                                         (b'<svg/>', 'fake.jpg'), (image_bytes('GIF'), 'fake.png'),
                                         (image_bytes()[:40], 'truncated.png'), (image_bytes('JPEG')[:100], 'truncated.jpg')])
def test_invalid_image_bytes_roll_back(client, db, playlist, auth_headers, raw, filename):
    response = put_image(client, auth_headers, raw, filename, name='Do not save')
    assert response.status_code == 400
    assert persisted(client, auth_headers, db)['name'] == 'Before'


def test_size_and_pixel_limits(client, db, playlist, auth_headers, app, monkeypatch):
    monkeypatch.setitem(app.config, 'PLAYLIST_COVER_MAX_BYTES', 10)
    assert put_image(client, auth_headers, name='Do not save').status_code == 413
    assert persisted(client, auth_headers, db)['name'] == 'Before'
    monkeypatch.setitem(app.config, 'PLAYLIST_COVER_MAX_BYTES', 1024)
    monkeypatch.setitem(app.config, 'PLAYLIST_COVER_MAX_PIXELS', 10)
    assert put_image(client, auth_headers).status_code == 400


def test_declared_type_does_not_control_saved_extension(client, playlist, auth_headers):
    response = put_image(client, auth_headers, image_bytes('JPEG'), 'misleading.png')
    assert response.status_code == 200
    assert client.get(response.json['data']['coverUrl']).mimetype == 'image/jpeg'


@pytest.mark.parametrize('headers_kind,status', [('anon', 401), ('other_admin', 404)])
def test_owner_permission_for_both_sources(client, playlist, songs, admin_headers, headers_kind, status):
    headers = {} if headers_kind == 'anon' else admin_headers
    assert put_image(client, headers).status_code == status
    assert client.put('/api/playlists/own', headers=headers, json={'coverSource': 'song', 'coverSongId': songs[0].id}).status_code == status
    assert playlist.name == 'Before' and playlist.cover_source == 'auto'


def test_text_only_compatibility_and_cancel_reads(client, db, playlist, auth_headers):
    assert client.put('/api/playlists/own', headers=auth_headers, json={'name': 'Renamed', 'description': '', 'order': 999}).status_code == 200
    info = persisted(client, auth_headers, db)
    assert info['name'] == 'Renamed' and info['description'] == '' and info['order'] != 999
    assert persisted(client, auth_headers, db) == info  # Reads for opening/cancelling are inert.


def test_upload_survives_membership_changes_and_auto_reset(client, db, playlist, songs, auth_headers):
    saved = put_image(client, auth_headers).json['data']
    song_id = songs[0].id
    automatic_url = f'/api/library/covers/{songs[2].cover_id}'
    assert client.post('/api/playlists/own/tracks', headers=auth_headers, json={'ids': [songs[2].id]}).status_code == 200
    assert client.post('/api/playlists/own/tracks/remove', headers=auth_headers, json={'ids': [song_id]}).status_code == 200
    assert persisted(client, auth_headers, db)['coverUrl'] == saved['coverUrl']
    reset = client.put('/api/playlists/own', headers=auth_headers, json={'coverSource': 'auto'}).json['data']
    assert reset['coverSource'] == 'auto' and reset['coverSongId'] is None
    assert reset['coverUrl'] == automatic_url


def test_automatic_cover_handles_manual_only_song(client, playlist, songs, auth_headers, db):
    songs[0].manual_cover_id, songs[0].cover_id = songs[0].cover_id, None
    db.session.commit()
    result = client.put('/api/playlists/own', headers=auth_headers, json={'coverSource': 'auto'})
    assert result.json['data']['coverUrl'].endswith(songs[0].manual_cover_id)


def test_empty_playlist_auto_and_upload(client, playlist, auth_headers):
    assert put_image(client, auth_headers).status_code == 200
    response = client.put('/api/playlists/own', headers=auth_headers, json={'coverSource': 'auto'})
    assert response.json['data']['coverUrl'] == ''


@pytest.mark.parametrize('failure', ['file', 'commit'])
def test_save_failures_leave_saved_metadata_unchanged(client, db, playlist, auth_headers, monkeypatch, failure):
    with monkeypatch.context() as scoped:
        if failure == 'file':
            scoped.setattr('app.api.playlist.save_cover_file', lambda *a, **kw: None)
        else:
            def fail_commit():
                raise RuntimeError('synthetic isolated database failure')
            scoped.setattr(db.session, 'commit', fail_commit)
        response = put_image(client, auth_headers, name='Do not save')
        assert response.status_code == 500
        assert response.json['code'] == 50000
    info = persisted(client, auth_headers, db)
    assert info['name'] == 'Before' and info['coverUrl'] is None


def test_config(client, auth_headers):
    config = client.get('/api/playlists/cover-config', headers=auth_headers).json['data']
    assert config['maxBytes'] == 10 * 1024 * 1024
    assert config['maxPixels'] == 25_000_000
    assert client.get('/api/playlists/cover-config').status_code == 401


def test_duplicate_files_and_mixed_sources_rejected(client, playlist, auth_headers):
    data = MultiDict([('cover', (io.BytesIO(image_bytes()), 'a.png')), ('cover', (io.BytesIO(image_bytes()), 'b.png'))])
    assert client.put('/api/playlists/own', headers=auth_headers, data=data).status_code == 400
    assert put_image(client, auth_headers, coverSource='song', coverSongId='1').status_code == 400


def test_migration_upgrade_downgrade_preserves_old_playlist(tmp_path):
    from pathlib import Path
    from sqlalchemy import create_engine, inspect, text
    root = Path(__file__).resolve().parents[1]
    engine = create_engine('sqlite:///' + (tmp_path / 'isolated.db').as_posix())
    # Existing migration env uses Flask-Migrate's app extension.
    from flask_migrate import upgrade, downgrade
    from app import create_app
    from config import Config as AppConfig
    class MigrationConfig(AppConfig):
        TESTING = True
        AUTO_CREATE_SCHEMA = False
        SQLALCHEMY_DATABASE_URI = str(engine.url)
        CACHE_DIR = str(tmp_path / 'cache')
    app = create_app(MigrationConfig)
    with app.app_context():
        upgrade(directory=str(root / 'migrations'), revision='005_scan_upload_state')
        with engine.begin() as conn:
            conn.execute(text("INSERT INTO user (id, role) VALUES ('owner', 'user')"))
            conn.execute(text("INSERT INTO playlist (id, name, user_id, cover_url) VALUES ('legacy', 'Preserved', 'owner', '/existing.png')"))
        upgrade(directory=str(root / 'migrations'))
        with engine.connect() as conn:
            row = conn.execute(text('SELECT name, cover_url, cover_source, cover_song_id FROM playlist')).one()
            assert tuple(row) == ('Preserved', '/existing.png', 'auto', None)
        downgrade(directory=str(root / 'migrations'), revision='005_scan_upload_state')
        assert 'cover_source' not in {c['name'] for c in inspect(engine).get_columns('playlist')}
    engine.dispose()


def test_uploaded_cover_survives_app_recreation(tmp_path):
    from app import create_app
    from app.extensions import db
    from app.models.user import User
    from app.utils.jwt import encode_token
    from config import Config

    class IsolatedConfig(Config):
        TESTING = True
        SECRET_KEY = 'isolated-persistence-check'
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'persist.db').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')
        RATELIMIT_ENABLED = False

    first_app = create_app(IsolatedConfig)
    with first_app.app_context():
        db.session.add(User(id='owner', role='user'))
        db.session.add(Playlist(id='own', user_id='owner', name='Before'))
        db.session.commit()
        headers = {'Authorization': 'Bearer ' + encode_token('owner', 'user')}
        response = put_image(first_app.test_client(), headers, name='Persisted', description='On disk')
        assert response.status_code == 200
        saved = response.json['data']
        db.session.remove()
        db.engine.dispose()
    second_app = create_app(IsolatedConfig)
    with second_app.app_context():
        detail = second_app.test_client().get('/api/playlists/own', headers=headers).json['data']['info']
        assert detail == saved
        assert second_app.test_client().get(detail['coverUrl']).data == image_bytes()
        db.session.remove()
        db.engine.dispose()
