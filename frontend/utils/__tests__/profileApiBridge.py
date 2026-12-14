"""Finite stdio WSGI adapter. Synthetic memory DB, no listener/browser/storage requests."""
import contextlib
import json
import os
from pathlib import Path
import secrets
import socket
import sys
import tempfile
from unittest.mock import patch

os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'
os.environ['MUSECENTER_HEALTH_MONITOR'] = '0'
sys.path.insert(0, os.environ['PROFILE_TEST_SOURCE'])

with tempfile.TemporaryDirectory(prefix='profile-core-') as directory, \
        patch.object(socket.socket, 'connect', side_effect=AssertionError('network forbidden')), \
        patch.object(socket.socket, 'connect_ex', side_effect=AssertionError('network forbidden')), \
        patch.object(socket, 'getaddrinfo', side_effect=AssertionError('DNS forbidden')):
    with contextlib.redirect_stdout(sys.stderr):
        from app import create_app
        from app.extensions import db
        from app.models.media import MediaFile
        from app.models.playlist import Playlist
        from app.models.user import User, Favorite, PlayHistory
        from app.utils.jwt import encode_token
        from config import Config

        class IsolatedConfig(Config):
            TESTING = True
            HEALTH_MONITOR_ENABLED = False
            RATELIMIT_ENABLED = False
            SECRET_KEY = secrets.token_urlsafe(48)
            SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
            CACHE_DIR = str(Path(directory) / 'cache')
            WEBDAV_CONFIG = {}

        app = create_app(IsolatedConfig)
        with app.app_context():
            assert 'config_local' not in sys.modules and 'health_scheduler' not in app.extensions
            for account in ['account-a', 'account-b', 'empty-account']:
                db.session.add(User(id=account, role='user'))
            songs = [MediaFile(source_id='synthetic', file_path=f'/fake/{i}.mp3', title=f'Fixture {i}', artist='Synthetic') for i in range(56)]
            db.session.add_all(songs)
            db.session.flush()
            for song in songs[:55]:
                db.session.add(Favorite(user_id='account-a', song_id=song.id))
            for song in songs[:3]:
                db.session.add(PlayHistory(user_id='account-a', song_id=song.id))
            db.session.add(Favorite(user_id='account-b', song_id=songs[-1].id))
            db.session.add(Favorite(user_id='account-a', song_id=99999))
            db.session.add(Playlist(id='a-only', user_id='account-a', name='A list', cover_source='upload', cover_url='/api/library/covers/fixture'))
            db.session.add(Playlist(id='b-only', user_id='account-b', name='B list'))
            db.session.commit()
            tokens = {account: encode_token(account, 'user') for account in ['account-a', 'account-b', 'empty-account']}
            song_id = str(songs[0].id)
        client = app.test_client()
    # Tokens are transient protocol data; test evidence never persists them.
    print(json.dumps({'ready': True, 'tokens': tokens, 'songId': song_id}), flush=True)
    count = 0
    for line in sys.stdin:
        count += 1
        assert count <= 50, 'request budget exceeded'
        request = json.loads(line)
        assert request['path'].split('?')[0] in {
            '/api/auth/me', '/api/user/collection-summary', '/api/user/favorites', '/api/user/history',
            '/api/playlists/', '/api/playlists/a-only', '/api/player/interactions/favorite', '/api/player/interactions/play',
        }, 'out-of-scope request'
        with contextlib.redirect_stdout(sys.stderr):
            response = client.open(request['path'], method=request.get('method', 'GET'), headers=request.get('headers', {}), data=request.get('body'))
        print(json.dumps({'status': response.status_code, 'body': response.get_data(as_text=True), 'headers': dict(response.headers)}), flush=True)
    with app.app_context():
        db.session.remove()
        db.engine.dispose()
