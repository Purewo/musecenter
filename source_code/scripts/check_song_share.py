"""Finite in-process API evidence with controlled time and only synthetic local data."""
import io
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
from unittest.mock import patch

os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'
os.environ['MUSECENTER_HEALTH_MONITOR'] = '0'
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from PIL import Image
from werkzeug.datastructures import FileStorage
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.user import User
from app.models.song_share import SongShare
from app.services import song_share_service as shares
from app.utils.cache import save_cover_file
from app.utils.jwt import encode_token
from config import Config


def main():
    evidence = {'contract_version': 'song-share-1.0.0', 'transport': 'in-process WSGI; no listening socket',
                'data': 'synthetic temporary SQLite and cache only', 'time': 'controlled test epoch, not production time',
                'network': 'socket.connect forbidden', 'browser_started': False, 'checks': []}
    clock = {'now': 1800000000}
    with tempfile.TemporaryDirectory(prefix='song-share-') as directory, patch.object(
            socket.socket, 'connect', side_effect=AssertionError('network forbidden')), patch.object(
            shares, 'now_epoch', side_effect=lambda: clock['now']):
        class IsolatedConfig(Config):
            TESTING = True
            SECRET_KEY = 'synthetic-share-evidence-only'
            RATELIMIT_ENABLED = False
            SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (Path(directory) / 'isolated.db').as_posix()
            CACHE_DIR = str(Path(directory) / 'cache')
            SONG_SHARE_PUBLIC_AVATAR_ORIGINS = []

        app = create_app(IsolatedConfig)
        with app.app_context():
            assert 'config_local' not in sys.modules and 'health_scheduler' not in app.extensions
            creator = User(id='synthetic-a', nickname='小鹿', role='user')
            other = User(id='synthetic-b', nickname='小云', role='user')
            db.session.add_all([creator, other])
            db.session.add(StorageSource(id='synthetic-source', name='Synthetic', status='connected', type='local', config_json='{}'))
            image = io.BytesIO()
            Image.new('RGB', (4, 4), 'purple').save(image, format='PNG')
            cover_id = save_cover_file(FileStorage(stream=io.BytesIO(image.getvalue()), filename='cover.png', content_type='image/png'))
            song = MediaFile(source_id='synthetic-source', file_path='/fake/song.mp3', title='春日来信', artist='测试歌手', cover_id=cover_id, duration=180)
            db.session.add(song)
            db.session.commit()
            creator_headers = {'Authorization': 'Bearer ' + encode_token(creator.id)}
            other_headers = {'Authorization': 'Bearer ' + encode_token(other.id)}
            client = app.test_client()

            def check(label, method, path, status=200, **kwargs):
                response = client.open(path, method=method, **kwargs)
                record = {'label': label, 'server_epoch': clock['now'],
                          'request': {'method': method, 'path': path, 'json': kwargs.get('json'),
                                      'login_header_present': bool(kwargs.get('headers'))},
                          'expected_status': status, 'actual_status': response.status_code,
                          'cache_control': response.headers.get('Cache-Control'), 'response': response.get_json()}
                evidence['checks'].append(record)
                assert response.status_code == status, record
                return response

            created = check('create_as_logged_in_user', 'POST', '/api/shares', headers=creator_headers, json={'songId': str(song.id)}).json['data']
            token = created['shareToken']
            route = '/api/shares/' + token
            check('anonymous_info', 'GET', route)
            actor = check('other_recipient_cannot_replace_creator', 'GET', route, headers=other_headers).json['data']
            assert actor['sharer']['nickname'] == '小鹿'
            check('create_without_login', 'POST', '/api/shares', status=401, json={'songId': str(song.id)})
            check('client_cannot_choose_sharer', 'POST', '/api/shares', status=400, headers=creator_headers, json={'songId': str(song.id), 'creatorId': other.id})
            check('wrong_song', 'GET', route + '?songId=' + str(song.id + 1), status=403)
            check('tampered_credential', 'GET', route + 'tampered', status=403)
            wrong_scope = {'Authorization': 'Bearer ' + token}
            check('share_credential_is_not_login', 'GET', '/api/auth/me', status=401, headers=wrong_scope)
            cover = client.get(created['song']['coverUrl'])
            assert cover.status_code == 200 and cover.data == image.getvalue()
            evidence['scoped_cover'] = {'http_status': cover.status_code, 'content_type': cover.mimetype,
                                        'bytes': len(cover.data), 'cache_control': cover.headers.get('Cache-Control')}
            cover.close()
            clock['now'] = created['createdAt'] + 86399
            valid = check('one_second_before_expiry', 'GET', route).json['data']
            assert valid['expiresAt'] == created['expiresAt']
            clock['now'] = created['expiresAt']
            check('exact_expiry', 'GET', route, status=410)
            check('expired_cover', 'GET', created['song']['coverUrl'], status=410)
            row = db.session.get(SongShare, created['shareId'])
            assert row.expires_at - row.created_at == 86400
            evidence['persisted_timestamps'] = {'created_at': row.created_at, 'expires_at': row.expires_at, 'unchanged': True}
            db.session.remove()
            db.engine.dispose()

        restarted = create_app(IsolatedConfig)
        with restarted.app_context():
            result = restarted.test_client().get(route)
            assert result.status_code == 410
            evidence['after_app_recreation'] = {'http_status': result.status_code, 'response': result.json,
                                                'expired_grant_not_renewed': True}
            db.session.remove()
            db.engine.dispose()

        # Preserve actual statuses/payloads, replacing only random test IDs/tokens for readability.
        def redact(value):
            if isinstance(value, str):
                return value.replace(token, '<synthetic-share-token>').replace(created['shareId'], '<synthetic-share-id>')
            if isinstance(value, list):
                return [redact(item) for item in value]
            if isinstance(value, dict):
                return {key: redact(child) for key, child in value.items()}
            return value
        evidence = redact(evidence)
        evidence['normalization'] = 'Only synthetic random share token/id replaced with explicit placeholders; no login headers or keys persisted.'
    evidence['passed'] = True
    (ROOT / 'song-share-evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'passed': True, 'request_checks': len(evidence['checks']), 'expiry_boundary_verified': True, 'browser_started': False}))


if __name__ == '__main__':
    main()
