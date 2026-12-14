"""Bounded real WSGI request evidence; isolated file DB/cache, no listening server."""
import hashlib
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
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.playlist import Playlist, PlaylistTrack
from app.models.user import User
from app.utils.cache import save_cover_file
from app.utils.jwt import encode_token
from config import Config
from werkzeug.datastructures import FileStorage


def main():
    evidence = {'transport': 'in-process Flask WSGI', 'data': 'temporary SQLite and image cache only',
                'network': 'socket.connect forbidden', 'preview_operations': [], 'checks': []}
    with tempfile.TemporaryDirectory(prefix='playlist-cover-') as directory, patch.object(
            socket.socket, 'connect', side_effect=AssertionError('network forbidden')):
        class IsolatedConfig(Config):
            TESTING = True
            SECRET_KEY = 'isolated-evidence-only'
            RATELIMIT_ENABLED = False
            SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (Path(directory) / 'isolated.db').as_posix()
            CACHE_DIR = str(Path(directory) / 'cache')

        app = create_app(IsolatedConfig)
        png = io.BytesIO()
        Image.new('RGB', (8, 8), 'purple').save(png, format='PNG')
        image = png.getvalue()
        with app.app_context():
            assert 'config_local' not in sys.modules
            assert 'health_scheduler' not in app.extensions
            db.session.add_all([User(id='owner', role='user'), User(id='outsider', role='admin')])
            db.session.add(Playlist(id='evidence-playlist', user_id='owner', name='Original', description='Original description'))
            cover_id = save_cover_file(FileStorage(stream=io.BytesIO(image), filename='song.png', content_type='image/png'))
            member = MediaFile(source_id='synthetic', file_path='/fake/member.mp3', cover_id=cover_id)
            nonmember = MediaFile(source_id='synthetic', file_path='/fake/nonmember.mp3', cover_id=cover_id)
            db.session.add_all([member, nonmember])
            db.session.flush()
            db.session.add(PlaylistTrack(playlist_id='evidence-playlist', song_id=member.id))
            db.session.commit()
            owner = {'Authorization': 'Bearer ' + encode_token('owner', 'user')}
            outsider = {'Authorization': 'Bearer ' + encode_token('outsider', 'admin')}
            client = app.test_client()

            def check(label, method, path, status=200, request_summary=None, **kwargs):
                response = client.open(path, method=method, **kwargs)
                record = {'label': label, 'request': {'method': method, 'path': path,
                          'body': request_summary if request_summary is not None else kwargs.get('json')},
                          'expected_status': status, 'actual_status': response.status_code,
                          'response': response.get_json()}
                evidence['checks'].append(record)
                assert response.status_code == status, record
                return response

            path = '/api/playlists/evidence-playlist'
            check('constraints', 'GET', '/api/playlists/cover-config', headers=owner)
            chosen = check('select_member_with_text', 'PUT', path, headers=owner,
                          json={'name': 'Chosen cover', 'description': 'From member', 'coverSource': 'song', 'coverSongId': str(member.id)})
            assert chosen.json['data']['coverSongId'] == str(member.id)
            check('forged_nonmember', 'PUT', path, status=400, headers=owner,
                  json={'name': 'Must not save', 'coverSource': 'song', 'coverSongId': str(nonmember.id)})
            check('nonowner_admin', 'PUT', path, status=404, headers=outsider, json={'name': 'Must not save'})
            check('unauthenticated', 'PUT', path, status=401, json={'name': 'Must not save'})
            check('forged_image', 'PUT', path, status=400, headers=owner,
                  data={'name': 'Must not save', 'cover': (io.BytesIO(b'not an image'), 'fake.png')},
                  request_summary={'multipart': {'name': 'Must not save', 'cover': 'fake.png: invalid bytes'}})
            uploaded = check('upload_and_text', 'PUT', path, headers=owner,
                             data={'name': 'Uploaded cover', 'description': 'Saved together', 'cover': (io.BytesIO(image), 'cover.png')},
                             request_summary={'multipart': {'name': 'Uploaded cover', 'description': 'Saved together',
                                              'cover': {'filename': 'cover.png', 'bytes': len(image), 'sha256': hashlib.sha256(image).hexdigest()}}})
            saved = uploaded.json['data']
            check('detail_read', 'GET', path, headers=owner)
            check('list_read', 'GET', '/api/playlists/', headers=owner)
            assert client.get(saved['coverUrl']).data == image
            db.session.remove()
            db.engine.dispose()

        recreated = create_app(IsolatedConfig)
        with recreated.app_context():
            response = recreated.test_client().get(path, headers=owner)
            assert response.json['data']['info'] == saved
            evidence['app_recreation_persistence'] = {'passed': True, 'actual_saved_info': response.json['data']['info']}
            db.session.remove()
            db.engine.dispose()
    evidence['passed'] = True
    (ROOT / 'playlist-cover-evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'passed': True, 'request_checks': len(evidence['checks']), 'app_recreation_persistence': True}))


if __name__ == '__main__':
    main()
