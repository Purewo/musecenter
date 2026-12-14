"""Finite non-browser Flask/SQLite API evidence using synthetic data only."""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path
import shutil
import socket
import sys
import tempfile
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from PIL import Image
from flask_migrate import upgrade
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.user import User
from app.models.song_cover import SongCoverAsset
from app.services.song_cover_service import remember_embedded
from app.utils.jwt import encode_token
from config import Config


def png(color):
    output = io.BytesIO()
    Image.new('RGB', (8, 8), color).save(output, format='PNG')
    return output.getvalue()


def run():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', required=True)
    options = parser.parse_args()
    checks = []
    with tempfile.TemporaryDirectory(prefix='metadata-cover-fixture-') as temporary:
        class Isolated(Config):
            TESTING = True
            AUTO_CREATE_SCHEMA = False
            HEALTH_MONITOR_ENABLED = False
            RATELIMIT_ENABLED = False
            SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (Path(temporary) / 'test.db').as_posix()
            CACHE_DIR = str(Path(temporary) / 'cache')

        original, first, second = png('green'), png('red'), png('blue')
        application = create_app(Isolated)
        with application.app_context(), patch.object(socket.socket, 'connect', side_effect=AssertionError('No network')):
            upgrade()
            db.session.add_all([User(id='fixture-admin', nickname='Admin Fixture', role='admin'),
                                User(id='fixture-user', nickname='User Fixture', role='user')])
            with_art = MediaFile(source_id='fixture', file_path='/synthetic-with.wav', file_name='with.wav', title='With original')
            without_art = MediaFile(source_id='fixture', file_path='/synthetic-without.wav', file_name='without.wav', title='Without original')
            remember_embedded(with_art, 'data:image/png;base64,' + base64.b64encode(original).decode())
            db.session.add_all([with_art, without_art])
            db.session.commit()
            ids = (with_art.id, without_art.id)
            admin = {'Authorization': 'Bearer ' + encode_token('fixture-admin', 'admin')}
            user = {'Authorization': 'Bearer ' + encode_token('fixture-user', 'user')}
            client = application.test_client()

            def check(label, method, song, status=200, payload=None, raw=None, headers=None):
                url = f'/api/library/songs/{song}/metadata-editor'
                kwargs = {'headers': admin if headers is None else headers}
                if raw is not None:
                    kwargs['data'] = {'payload': json.dumps(payload), 'cover': (io.BytesIO(raw), 'cover.png')}
                    kwargs['content_type'] = 'multipart/form-data'
                elif payload is not None:
                    kwargs['json'] = payload
                response = client.open(url, method=method, **kwargs)
                assert response.status_code == status, (label, response.status_code, response.json)
                checks.append({'label': label, 'request': {'method': method, 'path': url, 'payload': payload,
                              'image_bytes': len(raw) if raw else 0,
                              'image_sha256': hashlib.sha256(raw).hexdigest() if raw else None,
                              'identity': 'anonymous' if headers == {} else ('ordinary_user' if headers == user else 'admin')},
                               'expected_status': status, 'actual_status': response.status_code,
                               'response': response.json})
                return response.json['data']

            def save(label, song, action, raw=None, values=None):
                current = client.get(f'/api/library/songs/{song}/metadata-editor', headers=admin).json['data']
                return check(label, 'PUT', song, payload=dict(expectedVersion=current['cover']['version'],
                             coverAction=action, patch=values or {}), raw=raw)

            check('open_with_original', 'GET', ids[0])
            check('open_without_original', 'GET', ids[1])
            check('anonymous_rejected', 'GET', ids[0], status=401, headers={})
            check('ordinary_user_rejected', 'PUT', ids[0], status=403, headers=user,
                  payload=dict(expectedVersion=1, coverAction='clear'))
            check('invalid_image_no_first', 'PUT', ids[1], status=400,
                  payload=dict(expectedVersion=1, coverAction='upload', patch={'title': 'Must not save'}), raw=b'bad image')
            assert db.session.get(MediaFile, ids[1]).first_upload_cover_asset_id is None
            save('save_text_and_upload_with_original', ids[0], 'upload', second,
                 {'title': 'Edited', 'artist': 'Fixture Artist', 'album': 'Fixture Album',
                  'genre': 'Pop', 'year': '2026', 'trackNumber': 2})
            save('clear_with_original', ids[0], 'clear')
            restored = save('restore_original', ids[0], 'restore')
            assert client.get(restored['cover']['url']).data == original
            saved = save('save_first_upload_without_original', ids[1], 'upload', first)
            save('save_second_upload_without_original', ids[1], 'upload', second)
            save('clear_without_original', ids[1], 'clear')
            check('stale_submission_rejected', 'PUT', ids[1], status=409,
                  payload=dict(expectedVersion=saved['cover']['version'], coverAction='clear'))
            current = check('cancel_is_read_only', 'GET', ids[1])
            assert current['cover']['url'] is None
            assert db.session.get(MediaFile, ids[1]).first_upload_cover_asset_id == hashlib.sha256(first).hexdigest()
            assets_before_restart = SongCoverAsset.query.count()
            db.session.remove()
            db.engine.dispose()

        shutil.rmtree(Isolated.CACHE_DIR, ignore_errors=True)
        reopened = create_app(Isolated)
        with reopened.app_context(), patch.object(socket.socket, 'connect', side_effect=AssertionError('No network')):
            client = reopened.test_client()
            response = client.get(f'/api/library/songs/{ids[1]}/metadata-editor', headers=admin)
            assert response.status_code == 200 and response.json['data']['cover']['url'] is None
            version = response.json['data']['cover']['version']
            restored = client.put(f'/api/library/songs/{ids[1]}/metadata-editor', headers=admin,
                                  json=dict(expectedVersion=version, coverAction='restore'))
            assert restored.status_code == 200
            assert client.get(restored.json['data']['cover']['url']).data == first
            assert SongCoverAsset.query.count() == assets_before_restart
            after_restart = {'cleared_state_preserved': True, 'restored_bytes_equal_first_upload': True,
                             'restore_response': restored.json, 'asset_count_unchanged': True,
                             'cache_removed': True, 'new_app_and_engine': True}
            db.session.remove()
            db.engine.dispose()
    result = {'passed': True, 'checks': checks, 'after_restart': after_restart,
              'fixtures': 'temporary migrated SQLite; generated PNG image bytes; synthetic identities and song paths',
              'browser_started': False, 'network': 'socket.connect forbidden', 'private_storage_io': False}
    Path(options.output).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'passed': True, 'checks': len(checks), 'new_app_restart': True, 'browser_started': False}))


if __name__ == '__main__':
    run()
