"""Stdio WSGI bridge for the frontend client; synthetic files/DB only, no listener.

SHARE_BACKEND_SOURCE must point at an exported, verified media candidate's
source_code directory. Never point it at a live preview or runtime data.
"""
import base64
from contextlib import redirect_stdout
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
sys.path.insert(0, os.environ['SHARE_BACKEND_SOURCE'])


def forbidden(*args, **kwargs):
    raise AssertionError('network/DNS forbidden in isolated client integration')


with tempfile.TemporaryDirectory(prefix='share-client-') as directory, patch.object(
        socket.socket, 'connect', forbidden), patch.object(socket.socket, 'connect_ex', forbidden), patch.object(
        socket, 'getaddrinfo', forbidden), redirect_stdout(sys.stderr):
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

    temp = Path(directory)
    clock = {'now': 1800000000}
    shares.now_epoch = lambda: clock['now']

    class IsolatedConfig(Config):
        TESTING = True
        SECRET_KEY = 'synthetic-frontend-contract-only'
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (temp / 'isolated.db').as_posix()
        CACHE_DIR = str(temp / 'cache')

    app = create_app(IsolatedConfig)
    app.static_folder = str(temp / 'static')
    with app.app_context():
        assert 'config_local' not in sys.modules and 'health_scheduler' not in app.extensions
        raw = io.BytesIO()
        with wave.open(raw, 'wb') as audio:
            audio.setnchannels(1)
            audio.setsampwidth(2)
            audio.setframerate(8000)
            audio.writeframes(b'\x00\x01' * 128)
        fixture = temp / 'fixture.wav'
        fixture.write_bytes(raw.getvalue())
        image = io.BytesIO()
        Image.new('RGB', (4, 4), 'purple').save(image, format='PNG')
        cover = save_cover_file(FileStorage(stream=io.BytesIO(image.getvalue()), filename='cover.png', content_type='image/png'))
        avatar = temp / 'static' / 'avatars'
        avatar.mkdir(parents=True)
        (avatar / 'fixture.png').write_bytes(image.getvalue())
        source = StorageSource(id='synthetic-client-source', type='local', name='Synthetic only', status='connected')
        source.config = {'path': directory}
        user = User(id='synthetic-client-user', nickname='真实测试昵称', role='user', avatar_url='/static/avatars/fixture.png')
        song = MediaFile(source_id=source.id, file_path='/fixture.wav', title='春日来信', artist='测试歌手',
                         mime_type='audio/wav', file_size=len(raw.getvalue()), cover_id=cover, duration=100)
        db.session.add_all([source, user, song])
        db.session.commit()
        client = app.test_client()

        def output(value):
            # Only stdio test transport; no HTTP or browser is started.
            sys.__stdout__.write(json.dumps(value, ensure_ascii=True) + '\n')
            sys.__stdout__.flush()

        output({'ready': True, 'songId': str(song.id), 'login': encode_token(user.id), 'epoch': clock['now']})
        try:
            for line in sys.stdin:
                item = json.loads(line)
                if item.get('control') == 'close':
                    break
                if item.get('control') == 'epoch':
                    clock['now'] = int(item['value'])
                    output({'ok': True})
                    continue
                if item.get('control') == 'rows':
                    rows = SongShare.query.all()
                    output({'count': len(rows), 'times': [[row.created_at, row.expires_at] for row in rows]})
                    continue
                if item.get('control') == 'no_art_zero_duration':
                    song.cover_id = None
                    song.duration = 0
                    user.avatar_url = None
                    db.session.commit()
                    output({'ok': True})
                    continue
                response = client.open(item['path'], method=item['method'], headers=item.get('headers', {}), data=item.get('body'))
                output({'status': response.status_code, 'headers': list(response.headers.items()), 'body': base64.b64encode(response.data).decode('ascii')})
                response.close()
        finally:
            db.session.remove()
            db.engine.dispose()
