"""Cross-module migration and scoped-image checks on synthetic data only."""
import base64
import io
import json
import socket

import pytest
from PIL import Image
from sqlalchemy import inspect, text

from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.services.song_cover_service import remember_embedded
from app.services import song_share_service as shares


def png(color):
    out = io.BytesIO()
    Image.new('RGB', (4, 4), color).save(out, format='PNG')
    return out.getvalue()


@pytest.mark.parametrize('embedded', [True, False])
def test_scoped_share_reads_durable_artwork_clear_restore_and_expiry(client, app, admin_headers, monkeypatch, tmp_path, embedded):
    monkeypatch.setitem(app.config, 'CACHE_DIR', str(tmp_path / 'cache'))
    monkeypatch.setattr(socket.socket, 'connect', lambda *a, **k: pytest.fail('network forbidden'))
    clock = {'now': 1800000000}
    monkeypatch.setattr(shares, 'now_epoch', lambda: clock['now'])
    original, first, later = png('red'), png('blue'), png('green')
    source = StorageSource(id='cross-fixture', name='Synthetic fixture', type='local', status='connected', config_json='{}')
    song = MediaFile(source_id=source.id, file_path='/synthetic-unread.wav', title='Fixture', artist='Artist')
    if embedded:
        remember_embedded(song, 'data:image/png;base64,' + base64.b64encode(original).decode())
    db.session.add_all([source, song])
    db.session.commit()
    created = client.post('/api/shares', json={'songId': str(song.id)}, headers=admin_headers).json['data']
    route = '/api/shares/' + created['shareToken']
    editor = f'/api/library/songs/{song.id}/metadata-editor'

    def save(action, raw=None):
        version = client.get(editor, headers=admin_headers).json['data']['cover']['version']
        payload = {'patch': {}, 'coverAction': action, 'expectedVersion': version}
        response = client.put(editor, headers=admin_headers,
            data={'payload': json.dumps(payload), 'cover': (io.BytesIO(raw), 'fixture.png')} if raw else None,
            json=payload if raw is None else None)
        assert response.status_code == 200, response.json
        return response.json['data']

    save('upload', first)
    first_id = song.first_upload_cover_asset_id
    assert first_id
    save('upload', later)
    assert song.first_upload_cover_asset_id == first_id
    info = client.get(route).json['data']
    assert info['song']['coverUrl'] == route + '/cover'
    assert info['expiresAt'] == created['expiresAt']
    response = client.get(route + '/cover')
    assert response.status_code == 200 and response.data == later
    assert response.headers['Cache-Control'] == 'no-store'
    assert response.headers['Referrer-Policy'] == 'no-referrer'
    response.close()
    save('clear')
    assert client.get(route).json['data']['song']['coverUrl'] is None
    assert client.get(route + '/cover').status_code == 404
    restored = save('restore')
    assert restored['cover']['restoreSource'] == ('embedded' if embedded else 'first_upload')
    response = client.get(route + '/cover')
    assert response.status_code == 200 and response.data == (original if embedded else first)
    response.close()
    assert client.get(route + 'forged/cover').status_code == 403
    clock['now'] = created['expiresAt']
    assert client.get(route + '/cover').status_code == 410
    assert client.get(route).status_code == 410


def test_upgrade_from_published_share_revision_preserves_existing_rows(tmp_path):
    from app import create_app
    from config import Config
    from flask_migrate import upgrade

    class Isolated(Config):
        TESTING = True
        AUTO_CREATE_SCHEMA = False
        HEALTH_MONITOR_ENABLED = False
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'upgrade.db').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')

    app = create_app(Isolated)
    with app.app_context():
        upgrade(revision='007_song_share')
        db.session.execute(text("INSERT INTO user (id,nickname,role,is_active,password_hash) VALUES ('fixture','Preserved','admin',1,'synthetic-hash')"))
        db.session.execute(text("INSERT INTO media_file (id,source_id,file_path,manual_cover_id) VALUES (1,'fixture','/unread.wav','old-manual')"))
        db.session.execute(text("INSERT INTO song_share (id,song_id,creator_id,binding_hash,created_at,expires_at) VALUES (:id,1,'fixture',:binding,1800000000,1800086400)"), {'id': 'a' * 32, 'binding': 'b' * 64})
        db.session.commit()
        before = tuple(db.session.execute(text('SELECT * FROM song_share')).one())
        upgrade()
        from alembic.config import Config as AlembicConfig
        from alembic.script import ScriptDirectory
        migration_config = AlembicConfig()
        migration_config.set_main_option('script_location', 'migrations')
        assert db.session.execute(text('SELECT version_num FROM alembic_version')).scalar() == ScriptDirectory.from_config(migration_config).get_current_head()
        assert tuple(db.session.execute(text('SELECT * FROM song_share')).one()) == before
        assert db.session.execute(text("SELECT password_hash FROM user WHERE id='fixture'")).scalar() == 'synthetic-hash'
        assert db.session.get(MediaFile, 1).manual_cover_id == 'old-manual'
        assert db.session.get(MediaFile, 1).first_upload_baseline_unknown
        assert 'song_cover_asset' in inspect(db.engine).get_table_names()
        upgrade()
        assert db.session.query(MediaFile).count() == 1
        db.session.remove()
        db.engine.dispose()
