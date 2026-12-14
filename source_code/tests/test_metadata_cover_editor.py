"""Synthetic image/audio fixtures only. No browser, source adapters or network."""
import base64
import hashlib
import io
import json
import shutil
import socket
import wave

import pytest
from PIL import Image
from sqlalchemy.orm.exc import StaleDataError
from werkzeug.datastructures import MultiDict

from app.extensions import db
from app.models.media import MediaFile
from app.models.song_cover import SongCoverAsset
from app.models.metadata_audit import MetadataEditAudit
from app.services.song_cover_service import remember_embedded
from app.utils.cache import save_cover_to_cache
from app.utils.metadata import parse_audio_metadata


def image(color='red', fmt='PNG'):
    out = io.BytesIO()
    Image.new('RGB', (12, 8), color).save(out, format=fmt)
    return out.getvalue()


def data_url(raw):
    return 'data:image/png;base64,' + base64.b64encode(raw).decode()


@pytest.fixture(autouse=True)
def isolation(monkeypatch, app, tmp_path):
    monkeypatch.setitem(app.config, 'CACHE_DIR', str(tmp_path / 'cache'))
    monkeypatch.setattr(socket.socket, 'connect', lambda *args: pytest.fail('network forbidden'))
    from app.services.storage_engine import StorageEngine
    monkeypatch.setattr(StorageEngine, 'get_adapter', lambda *args: pytest.fail('source IO forbidden'))


@pytest.fixture
def song():
    media = MediaFile(source_id='synthetic', file_path='/fixture/song.wav', file_name='song.wav',
                      title='Old', artist='Artist', album='Album', genre='Pop', year='2020', track_number=3)
    db.session.add(media)
    db.session.commit()
    return media.id


def get(client, song, headers):
    response = client.get(f'/api/library/songs/{song}/metadata-editor', headers=headers)
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'private, no-store'
    return response.json['data']


def save(client, song, headers, action='keep', raw=None, patch=None, version=None, **extra):
    if version is None:
        version = get(client, song, headers)['cover']['version']
    payload = dict(expectedVersion=version, coverAction=action, patch=patch or {}, **extra)
    if raw is not None:
        return client.put(f'/api/library/songs/{song}/metadata-editor', headers=headers,
                          data={'payload': json.dumps(payload), 'cover': (io.BytesIO(raw), 'cover.png')},
                          content_type='multipart/form-data')
    return client.put(f'/api/library/songs/{song}/metadata-editor', headers=headers, json=payload)


def readback(client, song, headers):
    db.session.remove()
    state = get(client, song, headers)
    detail = client.get(f'/api/library/songs/{song}').json['data']
    listed = client.get('/api/library/songs').json['data']['list']
    row = next(row for row in listed if row['id'] == str(song))
    for key in ('coverUrl', 'coverSource', 'coverVersion', 'coverState', 'title', 'year', 'trackNumber'):
        assert state['song'][key] == detail[key] == row[key]
    return state


def embed(song, raw):
    media = db.session.get(MediaFile, song)
    remember_embedded(media, data_url(raw))
    media.cover_id = save_cover_to_cache(data_url(raw))
    media.cover_source = 'embedded'
    db.session.commit()


def test_no_baseline_cancel_empty_clear_restore_rejected(client, song, admin_headers):
    before = get(client, song, admin_headers)
    assert before['cover'] == dict(url=None, source='none', state='legacy', version=1,
                                  canRestore=False, restoreSource=None, restoreUrl=None)
    draft = image()  # A cancelled draft makes no mutation request.
    assert draft and readback(client, song, admin_headers) == before
    assert SongCoverAsset.query.count() == 0
    assert save(client, song, admin_headers, 'restore', patch={'title': 'Lost'}).status_code == 400
    assert readback(client, song, admin_headers) == before
    assert MetadataEditAudit.query.count() == 0
    cleared = save(client, song, admin_headers, 'clear').json['data']
    assert cleared['cover']['url'] is None and not cleared['cover']['canRestore']


@pytest.mark.parametrize('fmt', ['PNG', 'JPEG'])
def test_first_successful_upload_once_clear_restore_and_text(client, song, admin_headers, fmt, app):
    first = image('red', fmt)
    response = save(client, song, admin_headers, 'upload', first,
                    {'title': 'New', 'artist': 'New Artist', 'album': 'New Album',
                     'genre': 'Jazz', 'year': '2026', 'trackNumber': 7})
    assert response.status_code == 200
    state = response.json['data']
    first_id = hashlib.sha256(first).hexdigest()
    media = db.session.get(MediaFile, song)
    assert media.first_upload_cover_asset_id == first_id and media.original_cover_asset_id is None
    assert state['cover']['restoreSource'] == 'first_upload' and state['cover']['restoreUrl'].endswith(first_id)
    assert state['song']['genre'] == 'Jazz' and state['song']['trackNumber'] == 7
    assert save(client, song, admin_headers, 'upload', image('blue')).status_code == 200
    assert db.session.get(MediaFile, song).first_upload_cover_asset_id == first_id
    shutil.rmtree(app.config['CACHE_DIR'], ignore_errors=True)
    cleared = save(client, song, admin_headers, 'clear').json['data']
    assert cleared['cover']['state'] == 'cleared' and cleared['cover']['url'] is None and cleared['cover']['canRestore']
    assert readback(client, song, admin_headers)['song']['coverUrl'] is None
    restored = save(client, song, admin_headers, 'restore').json['data']
    assert restored['cover']['state'] == 'first_upload'
    assert client.get(restored['cover']['url']).data == first
    assert readback(client, song, admin_headers)['cover'] == restored['cover']
    assert SongCoverAsset.query.count() == 2


def test_embedded_preferred_immutable_after_upload_rescan_and_cache_eviction(client, song, admin_headers, app):
    original = image('green')
    embed(song, original)
    original_id = db.session.get(MediaFile, song).original_cover_asset_id
    assert save(client, song, admin_headers, 'upload', image('red')).status_code == 200
    assert save(client, song, admin_headers, 'upload', image('blue')).status_code == 200
    embed(song, image('yellow'))
    assert db.session.get(MediaFile, song).original_cover_asset_id == original_id
    assert save(client, song, admin_headers, 'clear').status_code == 200
    shutil.rmtree(app.config['CACHE_DIR'])
    state = readback(client, song, admin_headers)
    assert state['cover']['url'] is None and state['cover']['restoreSource'] == 'embedded'
    restored = save(client, song, admin_headers, 'restore').json['data']
    assert restored['cover']['state'] == 'original' and restored['song']['coverSource'] == 'embedded'
    assert client.get(restored['cover']['url']).data == original
    assert db.session.get(MediaFile, song).original_cover_asset_id == original_id


def test_original_discovered_later_wins_over_first_upload(client, song, admin_headers):
    assert save(client, song, admin_headers, 'upload', image('red')).status_code == 200
    original = image('green')
    embed(song, original)
    response = save(client, song, admin_headers, 'restore')
    assert response.status_code == 200 and response.json['data']['cover']['restoreSource'] == 'embedded'
    assert client.get(response.json['data']['cover']['url']).data == original


def test_legacy_snapshot_promotes_original_but_never_invents_first_upload(client, song, admin_headers, app):
    media = db.session.get(MediaFile, song)
    original, manual = image('green'), image('red')
    media.cover_id = save_cover_to_cache(data_url(original))
    media.manual_cover_id = save_cover_to_cache(data_url(manual), source='manual')
    media.cover_source = 'manual'
    db.session.commit()
    before = get(client, song, admin_headers)
    assert before['cover']['canRestore'] and before['cover']['restoreSource'] == 'embedded'
    assert SongCoverAsset.query.count() == 0
    assert save(client, song, admin_headers, patch={'title': 'Saved'}).status_code == 200
    media = db.session.get(MediaFile, song)
    assert media.original_cover_asset_id == hashlib.sha256(original).hexdigest()
    assert media.first_upload_cover_asset_id is None
    shutil.rmtree(app.config['CACHE_DIR'])
    assert client.get(before['cover']['url']).data == manual
    assert save(client, song, admin_headers, 'restore').status_code == 200
    assert save(client, song, admin_headers, 'clear').status_code == 200
    assert readback(client, song, admin_headers)['cover']['url'] is None


def test_missing_or_unproven_legacy_cover_does_not_claim_restore(client, song, admin_headers):
    media = db.session.get(MediaFile, song)
    media.cover_id, media.manual_cover_id, media.cover_source = 'a' * 32, 'b' * 32, 'manual'
    db.session.commit()
    assert not get(client, song, admin_headers)['cover']['canRestore']
    assert save(client, song, admin_headers, 'clear').status_code == 200
    assert SongCoverAsset.query.count() == 0 and db.session.get(MediaFile, song).first_upload_cover_asset_id is None


def test_legacy_manual_unknown_first_is_not_replaced_with_a_fake_first(client, song, admin_headers):
    media = db.session.get(MediaFile, song)
    media.manual_cover_id = save_cover_to_cache(data_url(image('yellow')), source='manual')
    media.cover_source = 'manual'
    db.session.commit()
    assert not get(client, song, admin_headers)['cover']['canRestore']
    assert save(client, song, admin_headers, 'upload', image('blue')).status_code == 200
    db.session.remove()
    media = db.session.get(MediaFile, song)
    assert media.first_upload_baseline_unknown and media.first_upload_cover_asset_id is None
    assert save(client, song, admin_headers, 'clear').status_code == 200
    assert not readback(client, song, admin_headers)['cover']['canRestore']
    assert save(client, song, admin_headers, 'restore').status_code == 400


@pytest.mark.parametrize('raw', [b'not image', image()[:30], b'<svg>bad</svg>', image(fmt='GIF')])
def test_bad_image_rollback_keeps_saved_cover_text_and_no_baseline(client, song, admin_headers, raw):
    before = get(client, song, admin_headers)
    assert save(client, song, admin_headers, 'upload', raw, {'title': 'Must rollback'}).status_code == 400
    assert readback(client, song, admin_headers) == before
    assert SongCoverAsset.query.count() == MetadataEditAudit.query.count() == 0


@pytest.mark.parametrize('setting,value,status', [
    ('PLAYLIST_COVER_MAX_BYTES', 10, 413), ('PLAYLIST_COVER_MAX_PIXELS', 10, 400)])
def test_image_limits_rollback(client, song, admin_headers, monkeypatch, app, setting, value, status):
    monkeypatch.setitem(app.config, setting, value)
    assert save(client, song, admin_headers, 'upload', image(), {'title': 'No'}).status_code == status
    assert db.session.get(MediaFile, song).title == 'Old' and SongCoverAsset.query.count() == 0


def test_metadata_validation_failure_does_not_establish_first(client, song, admin_headers):
    assert save(client, song, admin_headers, 'upload', image(), {'year': 'oops'}).status_code == 400
    assert db.session.get(MediaFile, song).first_upload_cover_asset_id is None and SongCoverAsset.query.count() == 0


def test_failed_commit_rolls_back_current_original_first_and_audit(client, song, admin_headers, monkeypatch):
    media = db.session.get(MediaFile, song)
    media.cover_id = save_cover_to_cache(data_url(image('green')))
    media.cover_source = 'embedded'
    db.session.commit()
    before = get(client, song, admin_headers)
    def fail():
        db.session.flush()
        raise RuntimeError('controlled commit failure')
    with monkeypatch.context() as scoped:
        scoped.setattr(db.session, 'commit', fail)
        response = save(client, song, admin_headers, 'upload', image('blue'), {'title': 'No'})
    assert response.status_code == 500 and response.json['code'] == 50000
    assert readback(client, song, admin_headers) == before
    assert SongCoverAsset.query.count() == MetadataEditAudit.query.count() == 0
    media = db.session.get(MediaFile, song)
    assert media.original_cover_asset_id is None and media.first_upload_cover_asset_id is None


def test_cancel_after_success_keeps_first_and_explicit_clear(client, song, admin_headers):
    first = image()
    assert save(client, song, admin_headers, 'upload', first).status_code == 200
    assert save(client, song, admin_headers, 'clear').status_code == 200
    before = get(client, song, admin_headers)
    _cancelled_draft = image('blue')
    assert readback(client, song, admin_headers) == before and SongCoverAsset.query.count() == 1
    assert db.session.get(MediaFile, song).first_upload_cover_asset_id == hashlib.sha256(first).hexdigest()


def test_stale_version_and_repeated_submission_rejected(client, song, admin_headers):
    version = get(client, song, admin_headers)['cover']['version']
    assert save(client, song, admin_headers, 'upload', image(), version=version).status_code == 200
    repeated = save(client, song, admin_headers, 'upload', image('blue'), version=version)
    assert repeated.status_code == 409 and repeated.json['code'] == 40901
    assert client.get(get(client, song, admin_headers)['cover']['url']).data == image()
    assert SongCoverAsset.query.count() == 1


def test_optimistic_concurrent_transaction_cannot_replace_first(song):
    from sqlalchemy.orm import Session
    with Session(db.engine) as first, Session(db.engine) as second:
        one, two = first.get(MediaFile, song), second.get(MediaFile, song)
        one.first_upload_cover_asset_id = 'a' * 64
        first.commit()
        two.first_upload_cover_asset_id = 'b' * 64
        with pytest.raises(StaleDataError):
            second.commit()
        second.rollback()
    db.session.expire_all()
    assert db.session.get(MediaFile, song).first_upload_cover_asset_id == 'a' * 64


@pytest.mark.parametrize('which,status', [('anon', 401), ('user', 403), ('other_user', 403)])
def test_permissions_get_and_save(client, song, auth_headers, make_token, db, which, status):
    from app.models.user import User
    db.session.add(User(id='other', nickname='Other', role='user'))
    db.session.commit()
    headers = {} if which == 'anon' else (auth_headers if which == 'user' else
              {'Authorization': 'Bearer ' + make_token('other')})
    url = f'/api/library/songs/{song}/metadata-editor'
    assert client.get(url, headers=headers).status_code == status
    assert client.put(url, headers=headers, json=dict(expectedVersion=1, coverAction='clear', patch={'title': 'No'})).status_code == status
    assert db.session.get(MediaFile, song).title == 'Old' and SongCoverAsset.query.count() == 0


@pytest.mark.parametrize('payload', [
    {}, [], {'expectedVersion': True}, {'expectedVersion': 0},
    {'expectedVersion': 1, 'mode': 'write_file'}, {'expectedVersion': 1, 'patch': {'cover_id': 'forged'}},
    {'expectedVersion': 1, 'original_cover_asset_id': 'forged'}, {'expectedVersion': 1, 'coverAction': 'upload'},
    {'expectedVersion': 1, 'patch': []}, {'expectedVersion': 1, 'coverAction': 'bad'}])
def test_malformed_payload_rejected_without_changes(client, song, admin_headers, payload):
    assert client.put(f'/api/library/songs/{song}/metadata-editor', headers=admin_headers, json=payload).status_code == 400
    assert db.session.get(MediaFile, song).cover_version == 1 and SongCoverAsset.query.count() == 0


def test_duplicate_file_and_clear_with_file_rejected(client, song, admin_headers):
    url = f'/api/library/songs/{song}/metadata-editor'
    payload = json.dumps(dict(expectedVersion=1, coverAction='upload'))
    data = MultiDict([('payload', payload), ('cover', (io.BytesIO(image()), 'a.png')),
                      ('cover', (io.BytesIO(image('blue')), 'b.png'))])
    assert client.put(url, headers=admin_headers, data=data).status_code == 400
    assert save(client, song, admin_headers, 'clear', image()).status_code == 400
    assert SongCoverAsset.query.count() == 0


def test_missing_song(client, admin_headers):
    assert client.get('/api/library/songs/987/metadata-editor', headers=admin_headers).status_code == 404
    assert client.put('/api/library/songs/987/metadata-editor', headers=admin_headers, json={}).status_code == 404


def test_original_local_audio_fixture_unchanged(client, song, admin_headers, tmp_path):
    from mutagen.wave import WAVE
    from mutagen.id3 import APIC
    path = tmp_path / 'only-synthetic.wav'
    with wave.open(str(path), 'wb') as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(8000)
        output.writeframes(b'\x00\x00' * 80)
    audio = WAVE(path)
    audio.add_tags()
    original = image('green')
    audio.tags.add(APIC(encoding=3, mime='image/png', type=3, desc='fixture', data=original))
    audio.save()
    before = path.read_bytes()
    meta = parse_audio_metadata(before, path.name)
    assert meta['coverBase64'] == data_url(original)
    remember_embedded(db.session.get(MediaFile, song), meta['coverBase64'])
    db.session.commit()
    assert save(client, song, admin_headers, 'upload', image('red')).status_code == 200
    assert save(client, song, admin_headers, 'clear').status_code == 200
    restored = save(client, song, admin_headers, 'restore').json['data']
    assert client.get(restored['cover']['url']).data == original and path.read_bytes() == before
    assert parse_audio_metadata(path.read_bytes(), path.name)['coverBase64'] == data_url(original)


def test_blob_image_etag_content_type_and_range(client, song, admin_headers):
    raw = image('red', 'JPEG')
    url = save(client, song, admin_headers, 'upload', raw).json['data']['cover']['url']
    response = client.get(url)
    assert response.data == raw and response.mimetype == 'image/jpeg'
    assert response.headers['X-Content-Type-Options'] == 'nosniff'
    assert client.get(url, headers={'If-None-Match': response.headers['ETag']}).status_code == 304
    ranged = client.get(url, headers={'Range': 'bytes=0-9'})
    assert ranged.status_code == 206 and ranged.data == raw[:10]


def test_playlist_song_selection_respects_cleared_cover_and_durable_asset(client, song, admin_headers, default_user, auth_headers):
    from app.models.playlist import Playlist, PlaylistTrack
    db.session.add_all([Playlist(id='own', name='Own', user_id=default_user.id),
                        PlaylistTrack(playlist_id='own', song_id=song, sort_order=0)])
    db.session.commit()
    embed(song, image('green'))
    assert save(client, song, admin_headers, 'upload', image('blue')).status_code == 200
    response = client.put('/api/playlists/own', headers=auth_headers, json={'coverSource': 'song', 'coverSongId': str(song)})
    assert response.status_code == 200 and client.get(response.json['data']['coverUrl']).data == image('blue')
    assert save(client, song, admin_headers, 'clear').status_code == 200
    assert client.put('/api/playlists/own', headers=auth_headers, json={'coverSource': 'song', 'coverSongId': str(song)}).status_code == 400


def test_album_and_search_cover_queries_respect_current_visibility(client, song, admin_headers):
    embed(song, image('green'))
    uploaded = save(client, song, admin_headers, 'upload', image('blue')).json['data']['cover']['url']
    detail = client.get('/api/albums/Album').json['data']
    assert detail['info']['coverUrl'] == detail['tracks'][0]['coverUrl'] == uploaded
    assert client.get('/api/albums/').json['data']['list'][0]['coverUrl'] == uploaded
    assert save(client, song, admin_headers, 'clear').status_code == 200
    detail = client.get('/api/albums/Album').json['data']
    assert detail['info']['coverUrl'] is None and detail['tracks'][0]['coverUrl'] is None
    assert client.get('/api/albums/').json['data']['list'][0]['coverUrl'] is None
    results = client.get('/api/search/?q=Album').json['data']
    assert all(item['coverUrl'] is None for item in results['albums'])


@pytest.mark.parametrize('with_original', [True, False])
def test_existing_database_migration_and_fresh_app_restart(tmp_path, with_original):
    from flask_migrate import upgrade
    from sqlalchemy import text
    from app import create_app
    from app.utils.jwt import encode_token
    from config import Config

    class Isolated(Config):
        TESTING = True
        AUTO_CREATE_SCHEMA = False
        HEALTH_MONITOR_ENABLED = False
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'isolated-restart.db').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')

    application = create_app(Isolated)
    original = image('green') if with_original else None
    uploaded = image('blue')
    with application.app_context():
        upgrade(revision='006_playlist_cover')
        original_id = save_cover_to_cache(data_url(original)) if original else None
        db.session.execute(text("INSERT INTO user (id,nickname,username,role,is_active,password_hash) VALUES ('fixture-admin','Fixture','fixture','admin',1,'synthetic-hash')"))
        db.session.execute(text("INSERT INTO media_file (id,source_id,file_path,file_name,title,cover_id,cover_source) VALUES (1,'fixture','/synthetic.wav','synthetic.wav','Before',:cover,:source)"), dict(cover=original_id, source='embedded' if original else 'none'))
        db.session.execute(text("INSERT INTO media_file (id,source_id,file_path,manual_cover_id) VALUES (2,'fixture','/unknown.wav','unknown-old-upload')"))
        db.session.execute(text("INSERT INTO playlist (id,name,user_id,cover_url,cover_source) VALUES ('preserved','Preserved','fixture-admin','/unchanged.png','upload')"))
        db.session.commit()
        upgrade()
        media = db.session.get(MediaFile, 1)
        assert media.cover_mode == 'legacy' and media.cover_version == 1
        assert not media.first_upload_baseline_unknown
        assert db.session.get(MediaFile, 2).first_upload_baseline_unknown
        assert db.session.execute(text("SELECT password_hash FROM user WHERE id='fixture-admin'")).scalar() == 'synthetic-hash'
        assert db.session.execute(text("SELECT cover_url FROM playlist WHERE id='preserved'")).scalar() == '/unchanged.png'
        headers = {'Authorization': 'Bearer ' + encode_token('fixture-admin', 'admin')}
        client = application.test_client()
        assert save(client, 1, headers, 'upload', uploaded, {'title': 'Saved'}).status_code == 200
        first_id = db.session.get(MediaFile, 1).first_upload_cover_asset_id
        assert save(client, 1, headers, 'upload', image('yellow')).status_code == 200
        assert save(client, 1, headers, 'clear').status_code == 200
        db.session.remove()
        db.engine.dispose()
    shutil.rmtree(Isolated.CACHE_DIR, ignore_errors=True)
    reopened = create_app(Isolated)
    with reopened.app_context():
        client = reopened.test_client()
        state = get(client, 1, headers)
        assert state['cover']['url'] is None and state['cover']['canRestore'] and state['song']['title'] == 'Saved'
        assert db.session.get(MediaFile, 1).first_upload_cover_asset_id == first_id
        restored = save(client, 1, headers, 'restore')
        assert restored.status_code == 200
        state = restored.json['data']['cover']
        assert state['restoreSource'] == ('embedded' if with_original else 'first_upload')
        assert client.get(state['url']).data == (original or uploaded)
        assert db.session.execute(text("SELECT password_hash FROM user WHERE id='fixture-admin'")).scalar() == 'synthetic-hash'
        assert db.session.execute(text("SELECT cover_url FROM playlist WHERE id='preserved'")).scalar() == '/unchanged.png'
        db.session.remove()
        db.engine.dispose()
