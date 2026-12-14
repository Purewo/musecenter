"""Frontend contract fixture: stdio WSGI, temporary DB/PNG, no audio or network."""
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

os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'
os.environ['MUSECENTER_HEALTH_MONITOR'] = '0'
sys.path.insert(0, os.environ['METADATA_BACKEND_SOURCE'])


def forbidden(*args, **kwargs):
    raise AssertionError('Network forbidden in metadata client fixture')


with tempfile.TemporaryDirectory(prefix='metadata-core-') as directory, patch.object(socket.socket, 'connect', forbidden), patch.object(
        socket.socket, 'connect_ex', forbidden), patch.object(socket, 'getaddrinfo', forbidden), redirect_stdout(sys.stderr):
    from PIL import Image
    from app import create_app
    from app.extensions import db
    from app.models.media import MediaFile
    from app.models.user import User
    from app.models.song_cover import SongCoverAsset
    from app.services.song_cover_service import persist_asset
    from app.utils.jwt import encode_token
    from config import Config

    temp = Path(directory)

    class IsolatedConfig(Config):
        TESTING = True
        SECRET_KEY = 'synthetic-metadata-client-only'
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (temp / 'fixture.db').as_posix()
        CACHE_DIR = str(temp / 'cache')

    def make_app():
        app = create_app(IsolatedConfig)
        assert 'health_scheduler' not in app.extensions and 'config_local' not in sys.modules
        return app

    images = {}
    for name, color in [('original', 'red'), ('first', 'blue'), ('later', 'green')]:
        output = io.BytesIO()
        Image.new('RGB', (4, 4), color).save(output, format='PNG')
        images[name] = output.getvalue()
    app = make_app()
    context = app.app_context()
    context.push()
    try:
        admin = User(id='synthetic-admin', nickname='Fixture admin', role='admin')
        ordinary = User(id='synthetic-user', nickname='Fixture user', role='user')
        asset = persist_asset(images['original'], 'image/png')
        original = MediaFile(file_path='/synthetic-never-read-original.mp3', title='Original song', artist='Artist', album='Album',
                             cover_id=asset.id, original_cover_asset_id=asset.id)
        blank = MediaFile(file_path='/synthetic-never-read-blank.mp3', title='Blank song', artist='Artist', album='Album')
        db.session.add_all([admin, ordinary, original, blank])
        db.session.commit()
        ids = {'original': str(original.id), 'blank': str(blank.id)}
        client = app.test_client()

        def output(value):
            sys.__stdout__.write(json.dumps(value, ensure_ascii=True) + '\n')
            sys.__stdout__.flush()

        output({'ready': True, 'ids': ids, 'tokens': {'admin': encode_token(admin.id, 'admin'), 'ordinary': encode_token(ordinary.id, 'user')},
                'images': {key: base64.b64encode(value).decode('ascii') for key, value in images.items()}})
        fail_next = False
        for line in sys.stdin:
            item = json.loads(line)
            if item.get('control') == 'close':
                break
            if item.get('control') == 'restart':
                db.session.remove()
                db.engine.dispose()
                context.pop()
                app = make_app()
                context = app.app_context()
                context.push()
                client = app.test_client()
                output({'ok': True})
                continue
            if item.get('control') == 'fail_next_commit':
                fail_next = True
                output({'ok': True})
                continue
            if item.get('control') == 'snapshot':
                song = db.session.get(MediaFile, int(item['id']))
                output({'title': song.title, 'version': song.cover_version, 'state': song.cover_mode,
                        'first': song.first_upload_cover_asset_id, 'original': song.original_cover_asset_id,
                        'asset_count': SongCoverAsset.query.count()})
                continue
            headers = item.get('headers', {})
            kwargs = {'method': item['method'], 'headers': headers}
            if 'multipart' in item:
                payload = {}
                for part in item['multipart']:
                    payload[part['name']] = (io.BytesIO(base64.b64decode(part['base64'])), part['filename'], part['type']) if 'base64' in part else part['value']
                kwargs.update(data=payload, content_type='multipart/form-data')
            else:
                kwargs['data'] = item.get('body')
            if fail_next and item['method'] == 'PUT':
                fail_next = False
                with patch.object(db.session, 'commit', side_effect=RuntimeError('synthetic failed commit')):
                    response = client.open(item['path'], **kwargs)
            else:
                response = client.open(item['path'], **kwargs)
            output({'status': response.status_code, 'headers': list(response.headers.items()), 'body': base64.b64encode(response.data).decode('ascii')})
            response.close()
    finally:
        db.session.remove()
        db.engine.dispose()
        context.pop()
