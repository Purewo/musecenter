"""Finite real Flask WSGI HTTP exchanges; synthetic DB/audio/images, no listener."""
import hashlib
import io
import json
from pathlib import Path
import socket
import sys
import tempfile
from unittest.mock import patch
import wave

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from PIL import Image
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.user import User
from app.models.song_share import SongShare
from app.services import song_share_service as shares
from app.services.song_cover_service import remember_embedded
from app.utils.jwt import encode_token
from config import Config
import base64


def public_shape(data):
    """Check the actual wire types required by current shareClient.ts, not run TS."""
    assert len(data['shareId']) == 32 and all(c in '0123456789abcdef' for c in data['shareId'])
    assert type(data['createdAt']) is type(data['expiresAt']) is int
    assert data['expiresAt'] - data['createdAt'] == 86400
    song, actor = data['song'], data['sharer']
    assert isinstance(song['id'], str) and song['id'].isdigit() and int(song['id']) > 0
    assert isinstance(song['title'], str) and isinstance(song['artist'], str)
    assert type(song['duration']) in (int, float) and song['duration'] >= 0
    assert song['coverUrl'] is None or isinstance(song['coverUrl'], str)
    assert actor['nickname'] is None or isinstance(actor['nickname'], str)
    assert actor['avatarUrl'] is None or isinstance(actor['avatarUrl'], str)
    assert set(song) == {'id', 'title', 'artist', 'duration', 'coverUrl'}
    assert set(actor) == {'nickname', 'avatarUrl'}


def run():
    records = []
    clock = {'now': 1800000000}
    def forbidden(*args, **kwargs):
        raise AssertionError('External network forbidden')
    with tempfile.TemporaryDirectory(prefix='share-response-') as directory, patch.object(
            socket.socket, 'connect', forbidden), patch.object(socket, 'getaddrinfo', forbidden), patch.object(
            shares, 'now_epoch', lambda: clock['now']):
        root = Path(directory)
        class Isolated(Config):
            TESTING = True
            HEALTH_MONITOR_ENABLED = False
            RATELIMIT_ENABLED = False
            SECRET_KEY = 'isolated-response-fixture-only'
            SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (root / 'synthetic.db').as_posix()
            CACHE_DIR = str(root / 'cache')
        audio = io.BytesIO()
        with wave.open(audio, 'wb') as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(8000)
            wav.writeframes(b'\0\1' * 128)
        raw = audio.getvalue()
        (root / 'fixture.wav').write_bytes(raw)
        application = create_app(Isolated)
        application.static_folder = str(root / 'static')
        with application.app_context():
            source = StorageSource(id='fixture', name='Fixture', type='local', status='connected')
            source.config = {'path': directory}
            actor = User(id='fixture-creator', nickname='真实分享人 Fixture', role='user')
            song = MediaFile(source_id=source.id, file_path='/fixture.wav', file_name='fixture.wav',
                             title='合成歌曲', artist='合成歌手', duration=0, file_size=len(raw), mime_type='audio/wav')
            db.session.add_all([source, actor, song])
            db.session.commit()
            client = application.test_client()
            login = {'Authorization': 'Bearer ' + encode_token(actor.id)}
            def request(label, method, path, status=200, **options):
                response = client.open(path, method=method, **options)
                wire = response.get_data()
                body = response.get_json(silent=True)
                entry = {'label': label, 'request': {'method': method, 'path': path,
                         'json': options.get('json'), 'headers': {k:v for k,v in options.get('headers', {}).items() if k != 'Authorization'},
                         'authenticated': 'Authorization' in options.get('headers', {})},
                         'status': response.status_code, 'expected_status': status, 'response': body,
                         'headers': {k: response.headers[k] for k in ('Content-Type','Content-Length','Content-Range','Accept-Ranges','Cache-Control') if k in response.headers},
                         'wire_sha256': hashlib.sha256(wire).hexdigest(), 'wire_bytes': len(wire),
                         'wire_json_text': wire.decode('utf-8') if body is not None else None}
                records.append(entry)
                assert response.status_code == status, entry
                if body is not None:
                    assert set(body) == {'code', 'message', 'data'}
                    assert type(body['code']) is int
                    assert (body['code'] == 20000) == (status == 200)
                response.close()
                return body, wire

            created, _ = request('create_no_art', 'POST', '/api/shares', headers=login, json={'songId':str(song.id)})
            data = created['data']
            public_shape(data)
            token = data['shareToken']
            route = '/api/shares/' + token
            assert data['pagePath'] == 'share/' + token
            assert data['song']['coverUrl'] is data['sharer']['avatarUrl'] is None
            for number in range(2):
                body, _ = request('anonymous_read_' + str(number), 'GET', route)
                public_shape(body['data'])
                assert body['data'] == {k:v for k,v in data.items() if k not in ('shareToken','pagePath')}
            assert SongShare.query.count() == 1
            _, streamed = request('anonymous_stream', 'GET', route + '/stream')
            assert streamed == raw
            _, part = request('range', 'GET', route + '/stream?songId=' + str(song.id), status=206, headers={'Range':'bytes=2-5'})
            assert part == raw[2:6]
            request('head', 'HEAD', route + '/stream')
            request('wrong_song', 'GET', route + '?songId=' + str(song.id + 1), status=403)
            request('wrong_song_media', 'GET', route + '/stream?songId=' + str(song.id + 1), status=403)
            request('forged', 'GET', route + 'tampered', status=403)
            request('forged_media', 'HEAD', route + 'tampered/stream', status=403)
            request('anonymous_create', 'POST', '/api/shares', status=401, json={'songId':str(song.id)})
            request('unavailable_cover', 'GET', route + '/cover', status=404)
            image = io.BytesIO()
            Image.new('RGB', (4,4), 'purple').save(image, format='PNG')
            remember_embedded(song, 'data:image/png;base64,' + base64.b64encode(image.getvalue()).decode())
            avatars = root / 'static' / 'avatars'
            avatars.mkdir(parents=True)
            (avatars / 'fixture.png').write_bytes(image.getvalue())
            actor.avatar_url = '/static/avatars/fixture.png'
            db.session.commit()
            body, _ = request('same_grant_optional_art_now_available', 'GET', route)
            public_shape(body['data'])
            assert body['data']['song']['coverUrl'] == route + '/cover'
            assert body['data']['sharer']['avatarUrl'] == route + '/avatar'
            for kind in ('cover','avatar'):
                _, content = request('scoped_' + kind, 'GET', route + '/' + kind)
                assert content == image.getvalue()
            clock['now'] = data['expiresAt'] - 1
            request('before_expiry', 'GET', route)
            clock['now'] += 1
            for suffix in ('','/stream','/cover','/avatar'):
                request('expired' + suffix.replace('/','_'), 'GET', route + suffix, status=410)
            assert SongShare.query.count() == 1
            stored = db.session.get(SongShare, data['shareId'])
            assert stored.created_at == data['createdAt'] and stored.expires_at == data['expiresAt']
            assert (root / 'fixture.wav').read_bytes() == raw
            db.session.remove()
            db.engine.dispose()
    return {'contract_version':'share-response-1.0.0', 'passed':True,
            'transport':'Flask test_client drives real WSGI HTTP requests/headers/body; in-process, no TCP listener or live preview',
            'records':records, 'shape_check':'Python assertions of required wire types; actual TS client/playback runtime not executed by this role',
            'fixed_ttl':86400, 'shares_created':1, 'source_audio_unchanged':True,
            'fixtures':'temporary SQLite, generated WAV/PNG, synthetic identity and signing key only',
            'browser_started':False, 'private_storage_accessed':False}


if __name__ == '__main__':
    result = run()
    Path('share-response-evidence.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'passed':True,'recorded_checks':len(result['records'])}))
