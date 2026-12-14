"""Bounded real WSGI request evidence on temporary WAV/SQLite/image fixtures."""
import hashlib
import io
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
from unittest.mock import patch
import wave

os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'
os.environ['MUSECENTER_HEALTH_MONITOR'] = '0'
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from PIL import Image
from werkzeug.datastructures import FileStorage
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.song_share import SongShare
from app.models.storage import StorageSource
from app.models.user import User
from app.services import song_share_service as shares
from app.utils.cache import save_cover_file
from app.utils.jwt import encode_token
from config import Config


def main():
    evidence = {'contract_version': 'song-share-media-1.0.0', 'transport': 'in-process WSGI; no listener',
                'data': 'temporary synthetic WAV, image cache and SQLite only',
                'network': 'socket connections and DNS forbidden', 'browser_started': False,
                'scanner_started': False, 'checks': []}
    clock = {'now': 1800000000}
    def forbidden(*args, **kwargs):
        raise AssertionError('network forbidden')
    with tempfile.TemporaryDirectory(prefix='share-media-') as directory, patch.object(
            socket.socket, 'connect', forbidden), patch.object(socket.socket, 'connect_ex', forbidden), patch.object(
            socket, 'getaddrinfo', forbidden), patch.object(shares, 'now_epoch', lambda: clock['now']):
        temp = Path(directory)
        class IsolatedConfig(Config):
            TESTING = True
            SECRET_KEY = 'synthetic-media-evidence-only'
            RATELIMIT_ENABLED = False
            SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (temp / 'isolated.db').as_posix()
            CACHE_DIR = str(temp / 'cache')
        app = create_app(IsolatedConfig)
        app.static_folder = str(temp / 'static')
        with app.app_context():
            assert 'config_local' not in sys.modules and 'health_scheduler' not in app.extensions
            output = io.BytesIO()
            with wave.open(output, 'wb') as audio:
                audio.setnchannels(1)
                audio.setsampwidth(2)
                audio.setframerate(8000)
                audio.writeframes(b'\x00\x01' * 128)
            raw = output.getvalue()
            (temp / 'fixture.wav').write_bytes(raw)
            source = StorageSource(id='synthetic-source', type='local', name='Synthetic only', status='connected')
            source.config = {'path': directory}
            creator = User(id='synthetic-creator', nickname='小鹿', role='user')
            img = io.BytesIO()
            Image.new('RGB', (4, 4), 'purple').save(img, format='PNG')
            cover_id = save_cover_file(FileStorage(stream=io.BytesIO(img.getvalue()), filename='cover.png', content_type='image/png'))
            avatar = temp / 'static' / 'avatars'
            avatar.mkdir(parents=True)
            (avatar / 'fixture.png').write_bytes(img.getvalue())
            creator.avatar_url = '/static/avatars/fixture.png'
            song = MediaFile(source_id=source.id, file_path='/fixture.wav', title='春日来信', artist='测试歌手',
                             mime_type='audio/wav', file_size=len(raw), cover_id=cover_id)
            db.session.add_all([source, creator, song])
            db.session.commit()
            client = app.test_client()
            created = client.post('/api/shares', json={'songId': str(song.id)},
                headers={'Authorization': 'Bearer ' + encode_token(creator.id)}).json['data']
            route = '/api/shares/' + created['shareToken']

            def check(label, path, status, method='GET', headers=None, expected=None):
                response = client.open(path, method=method, headers=headers or {})
                body = response.data
                record = {'label': label, 'server_epoch': clock['now'],
                          'request': {'method': method, 'path': path, 'headers': headers or {}, 'login_header_present': False},
                          'expected_status': status, 'actual_status': response.status_code,
                          'response_headers': {k: response.headers[k] for k in ['Content-Type', 'Content-Length', 'Content-Range',
                              'Accept-Ranges', 'Cache-Control', 'Referrer-Policy', 'X-Content-Type-Options'] if k in response.headers},
                          'response_json': response.get_json(silent=True), 'received_bytes': len(body),
                          'body_sha256': hashlib.sha256(body).hexdigest()}
                evidence['checks'].append(record)
                response.close()
                assert response.status_code == status, record
                if expected is not None:
                    assert body == expected, label
                blocked_headers = ['Location', 'Set-Cookie', 'ETag']
                if path.split('?')[0].endswith('/stream'):
                    blocked_headers.append('Content-Disposition')
                for name in blocked_headers:
                    assert name not in response.headers

            check('anonymous_public_info', route, 200)
            check('anonymous_full_audio', route + '/stream', 200, expected=raw)
            check('single_byte_range', route + '/stream', 206, headers={'Range': 'bytes=0-0'}, expected=raw[:1])
            check('seek_range', route + '/stream', 206, headers={'Range': 'bytes=2-5'}, expected=raw[2:6])
            check('suffix_range', route + '/stream', 206, headers={'Range': 'bytes=-4'}, expected=raw[-4:])
            check('unsatisfiable_range', route + '/stream', 416, headers={'Range': 'bytes=300-'}, expected=b'')
            check('head_audio', route + '/stream', 200, method='HEAD', expected=b'')
            check('cached_cover', created['song']['coverUrl'], 200, expected=img.getvalue())
            check('local_avatar', created['sharer']['avatarUrl'], 200, expected=img.getvalue())
            check('cross_song_denied', route + '/stream?songId=' + str(song.id + 1), 403)
            check('tampered_denied', route.replace(created['shareToken'], created['shareToken'] + 'tampered') + '/stream', 403)
            clock['now'] = created['expiresAt'] - 1
            check('range_one_second_before_expiry', route + '/stream', 206, headers={'Range': 'bytes=4-'}, expected=raw[4:])
            clock['now'] = created['expiresAt']
            for suffix in ['', '/stream', '/cover', '/avatar']:
                check('expired' + (suffix or '/info'), route + suffix, 410)
            check('expired_seek', route + '/stream', 410, headers={'Range': 'bytes=2-5'})
            check('expired_head', route + '/stream', 410, method='HEAD', expected=b'')
            row = db.session.get(SongShare, created['shareId'])
            assert SongShare.query.count() == 1
            assert row.created_at == created['createdAt'] and row.expires_at == created['expiresAt']
            evidence['persisted_times'] = {'created_at': row.created_at, 'expires_at': row.expires_at,
                                         'unchanged': True, 'ttl_seconds': row.expires_at - row.created_at}
            (temp / 'fixture.wav').unlink()
            clock['now'] = created['createdAt'] + 1
            check('missing_audio', route + '/stream', 404)
            db.session.remove()
            db.engine.dispose()

        def normalize(value):
            if isinstance(value, str):
                return value.replace(created['shareToken'], '<synthetic-share-token>').replace(created['shareId'], '<synthetic-share-id>')
            if isinstance(value, list):
                return [normalize(item) for item in value]
            if isinstance(value, dict):
                return {k: normalize(v) for k, v in value.items()}
            return value
        evidence = normalize(evidence)
    evidence['normalization'] = 'Only random synthetic share credential/id replaced by explicit placeholders. No login or storage credentials persisted.'
    evidence['passed'] = True
    (ROOT / 'song-share-media-evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'passed': True, 'request_checks': len(evidence['checks']), 'network': 'forbidden', 'browser_started': False}))


if __name__ == '__main__':
    main()
