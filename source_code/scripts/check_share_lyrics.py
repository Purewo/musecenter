"""Actual in-process WSGI HTTP bodies, synthetic local files and mocked providers.

No listener, browser, private source access or outbound network is started.
Run from source_code with the registered project Python environment.
"""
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

from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.song_share import SongShare
from app.models.storage import StorageSource
from app.models.user import User
from app.services import lyrics_service as lyrics
from app.services import song_share_service as shares
from app.utils.cache import save_lyrics_file
from app.utils.jwt import encode_token
from config import Config


def run():
    records = []
    clock = {'now': 1800000000}
    def forbidden(*args, **kwargs):
        raise AssertionError('External network forbidden')
    with tempfile.TemporaryDirectory(prefix='share-lyrics-') as directory, patch.object(
            socket.socket, 'connect', forbidden), patch.object(socket, 'getaddrinfo', forbidden), patch.object(
            shares, 'now_epoch', lambda: clock['now']), patch.object(lyrics.syncedlyrics, 'search', return_value=None) as provider:
        root = Path(directory)
        class Isolated(Config):
            TESTING = True
            HEALTH_MONITOR_ENABLED = False
            RATELIMIT_ENABLED = False
            SECRET_KEY = 'isolated-lyric-fixture-only'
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
            actor = User(id='fixture-creator', nickname='合成分享人', role='user')
            song = MediaFile(source_id=source.id, file_path='/fixture.wav', title='合成歌曲',
                             artist='合成歌手', duration=10, file_size=len(raw), mime_type='audio/wav')
            db.session.add_all([source, actor, song])
            db.session.commit()
            song_id = str(song.id)
            client = application.test_client()

            def request(label, method, path, status=200, **options):
                response = client.open(path, method=method, **options)
                wire = response.get_data()
                body = response.get_json(silent=True)
                entry = {
                    'label': label, 'request': {'method': method, 'path': path, 'json': options.get('json'),
                        'authenticated': 'Authorization' in options.get('headers', {}),
                        'headers': {k: v for k, v in options.get('headers', {}).items() if k != 'Authorization'}},
                    'http_status': response.status_code, 'response': body,
                    'headers': {k: response.headers[k] for k in ('Content-Type', 'Content-Range', 'Accept-Ranges',
                        'Cache-Control', 'Referrer-Policy', 'X-Content-Type-Options') if k in response.headers},
                    'wire_sha256': hashlib.sha256(wire).hexdigest(), 'wire_bytes': len(wire),
                    'wire_json_text': wire.decode('utf-8') if body is not None else None,
                }
                records.append(entry)
                assert response.status_code == status, entry
                assert response.headers['Cache-Control'] == 'no-store'
                if body is not None:
                    assert set(body) == {'code', 'message', 'data'}
                    assert type(body['code']) is int
                    assert (body['code'] == 20000) == (status == 200)
                    # Fixtures use private locations internally; no returned metadata/errors may reveal them.
                    assert directory.encode() not in wire and b'fixture-secret' not in wire
                response.close()
                return body, wire

            created, _ = request('create', 'POST', '/api/shares', json={'songId': song_id},
                headers={'Authorization': 'Bearer ' + encode_token(actor.id)})
            data = created['data']
            assert data['expiresAt'] - data['createdAt'] == 86400
            assert data['song']['coverUrl'] is None and data['sharer']['avatarUrl'] is None
            route = '/api/shares/' + data['shareToken']

            def save_manual(content):
                current = db.session.get(MediaFile, song_id)
                current.manual_lyrics_id = save_lyrics_file(content)
                current.lyrics_source = 'manual'
                db.session.commit()

            save_manual('[00:00.00] 合成起点\n[00:05.20] 合成第二行')
            for label in ('manual_lrc', 'manual_lrc_reloaded'):
                db.session.remove()
                body, _ = request(label, 'GET', route + '/lyrics?songId=' + song_id)
                assert body['data']['format'] == 'lrc' and body['data']['trackId'] == song_id
                assert body['data']['lrcContent'].startswith('[00:00.00]')
            provider.assert_not_called()
            save_manual('合成纯文本\n没有时间戳')
            body, _ = request('manual_plain', 'GET', route + '/lyrics')
            assert body['data']['format'] == 'text'

            current = db.session.get(MediaFile, song_id)
            current.manual_lyrics_id = None
            db.session.commit()
            provider.return_value = '[00:01.25] 聽見合成歌聲'
            body, _ = request('provider_lrc', 'GET', route + '/lyrics')
            assert body['data']['lrcContent'] == '[00:01.25] 听见合成歌声'
            provider.return_value = '合成純文字'
            body, _ = request('provider_plain', 'GET', route + '/lyrics')
            assert body['data']['format'] == 'text' and body['data']['source'] == 'Aggregated'
            provider.return_value = None
            body, _ = request('no_lyrics', 'GET', route + '/lyrics')
            assert body['data']['status'] == 'not_found' and body['data']['lrcContent'] is None

            provider.side_effect = RuntimeError('/private/fixture-secret')
            body, _ = request('lyrics_failure', 'GET', route + '/lyrics', status=502)
            assert body == {'code': 50201, 'message': '歌词暂不可用', 'data': None}
            request('info_after_lyrics_failure', 'GET', route)
            _, part = request('range_after_lyrics_failure', 'GET', route + '/stream', status=206, headers={'Range': 'bytes=2-5'})
            assert part == raw[2:6]
            provider.side_effect = None
            request('wrong_song', 'GET', route + '/lyrics?songId=' + str(int(song_id) + 1), status=403)
            request('arbitrary_title_rejected', 'GET', route + '/lyrics?trackName=Other', status=400)
            request('forged', 'GET', route + 'forged/lyrics', status=403)
            request('wrong_song_media', 'GET', route + '/stream?songId=' + str(int(song_id) + 1), status=403)
            request('forged_media', 'GET', route + 'forged/stream', status=403)
            clock['now'] = data['expiresAt'] - 1
            request('last_valid_second', 'GET', route + '/lyrics')
            clock['now'] += 1
            for suffix in ('/lyrics', '', '/stream'):
                request('expired' + (suffix.replace('/', '_') or '_info'), 'GET', route + suffix, status=410)
            assert SongShare.query.count() == 1
            stored = db.session.get(SongShare, data['shareId'])
            assert stored.created_at == data['createdAt'] and stored.expires_at == data['expiresAt']
            assert (root / 'fixture.wav').read_bytes() == raw
            db.session.remove()
            db.engine.dispose()
    return {
        'contract_version': 'share-lyrics-1.0.0', 'passed': True,
        'transport': 'Flask test_client real WSGI status/headers/serialized bytes; in process, no TCP listener',
        'records': records, 'fixed_ttl_seconds': 86400, 'shares_created': 1,
        'fixtures': 'temporary SQLite/manual lyric cache/generated WAV, mocked public providers and fixed clock',
        'browser_started': False, 'private_storage_accessed': False, 'source_audio_unchanged': True,
        'live_preview_checked': False,
    }


if __name__ == '__main__':
    result = run()
    Path('share-lyrics-evidence.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'passed': result['passed'], 'http_exchanges': len(result['records'])}))
