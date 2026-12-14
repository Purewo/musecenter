"""Finite HTTP-shaped checks via Flask WSGI; synthetic data, no browser/network."""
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

from flask_sqlalchemy.query import Query
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.playlist import Playlist
from app.models.user import User, Favorite, PlayHistory
from app.utils.jwt import encode_token
from config import Config


def main():
    evidence = {'contract_version': 'profile-data-1.0.0', 'transport': 'in_process_wsgi_no_listening_socket',
                'data_scope': 'synthetic temporary SQLite only', 'network': 'socket.connect forbidden',
                'browser_started': False, 'preview_operations': [], 'checks': []}
    with tempfile.TemporaryDirectory(prefix='profile-data-') as directory, patch.object(
            socket.socket, 'connect', side_effect=AssertionError('network forbidden')):
        class IsolatedConfig(Config):
            TESTING = True
            SECRET_KEY = 'isolated-profile-data-only'
            RATELIMIT_ENABLED = False
            SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (Path(directory) / 'isolated.db').as_posix()
            CACHE_DIR = str(Path(directory) / 'cache')

        app = create_app(IsolatedConfig)
        with app.app_context():
            assert 'config_local' not in sys.modules and 'health_scheduler' not in app.extensions
            for account in ['account-a', 'account-b', 'empty-account']:
                db.session.add(User(id=account, role='user'))
            songs = [MediaFile(source_id='synthetic', file_path=f'/fake/{i}.mp3', title=f'Fixture {i}') for i in range(4)]
            db.session.add_all(songs)
            db.session.flush()
            for song in songs[:3]:
                db.session.add(Favorite(user_id='account-a', song_id=song.id))
            db.session.add_all([PlayHistory(user_id='account-a', song_id=s.id) for s in songs[:2]])
            db.session.add(Favorite(user_id='account-b', song_id=songs[3].id))
            db.session.add(Favorite(user_id='account-a', song_id=99999))
            db.session.add(PlayHistory(user_id='account-a', song_id=99999))
            db.session.add_all([Playlist(id='a-playlist', name='A only', user_id='account-a'),
                                Playlist(id='b-playlist', name='B only', user_id='account-b')])
            db.session.commit()
            headers = {name: {'Authorization': 'Bearer ' + encode_token(name, 'user')}
                       for name in ['account-a', 'account-b', 'empty-account']}
            client = app.test_client()

            def check(label, method, path, account=None, status=200, **kwargs):
                response = client.open(path, method=method, headers=headers.get(account, {}), **kwargs)
                record = {'label': label, 'request': {'method': method, 'path': path, 'account': account, 'json': kwargs.get('json')},
                          'expected_status': status, 'actual_status': response.status_code,
                          'cache_control': response.headers.get('Cache-Control'), 'response': response.get_json()}
                evidence['checks'].append(record)
                assert response.status_code == status, record
                return response.get_json()

            summary = '/api/user/collection-summary'
            a = check('account_a_summary', 'GET', summary, 'account-a')['data']
            b = check('account_b_summary', 'GET', summary, 'account-b')['data']
            empty = check('real_zero_summary', 'GET', summary, 'empty-account')['data']
            assert a['collections']['favorites']['count'] == 3
            assert b['collections']['favorites']['count'] == 1
            assert empty['collections']['favorites']['count'] == 0
            assert a['collections']['cloud']['count'] is None and a['collections']['downloads']['count'] is None
            p1 = check('favorites_page_1', 'GET', '/api/user/favorites?page=1&pageSize=2', 'account-a')['data']
            p2 = check('favorites_page_2', 'GET', '/api/user/favorites?page=2&pageSize=2', 'account-a')['data']
            assert p1['pagination']['total'] == p2['pagination']['total'] == 3
            assert len(p1['list']) == 2 and len(p2['list']) == 1
            h = check('history_page', 'GET', '/api/user/history?pageSize=1', 'account-a')['data']
            assert h['pagination']['total'] == 2
            playlists = check('owned_playlists', 'GET', '/api/playlists/', 'account-a')['data']
            assert len(playlists) == a['collections']['playlists']['count'] == 1
            assert playlists[0]['id'] == 'a-playlist'
            check('unauthenticated_is_not_zero', 'GET', summary, status=401)
            check('invalid_page_is_not_zero', 'GET', '/api/user/favorites?pageSize=0', 'account-a', status=400)
            forged = check('account_query_ignored', 'GET', summary + '?userId=account-a', 'account-b')['data']
            assert forged == b
            with patch.object(Query, 'count', side_effect=RuntimeError('synthetic isolated failure')):
                check('summary_query_failure_is_not_zero', 'GET', summary, 'account-a', status=500)
            check('repeat_play', 'POST', '/api/player/interactions/play', 'account-a', json={'id': str(songs[0].id), 'durationPlayed': 30})
            repeated = check('history_after_repeat', 'GET', summary, 'account-a')['data']
            assert repeated['collections']['history']['count'] == 2
            check('unfavorite', 'POST', '/api/player/interactions/favorite', 'account-a', json={'id': str(songs[0].id)})
            updated = check('counts_after_mutation', 'GET', summary, 'account-a')['data']
            assert updated['collections']['favorites']['count'] == 2
            assert check('other_account_unaffected', 'GET', summary, 'account-b')['data'] == b
            evidence['zero_vs_unavailable_verified'] = True
            db.session.remove()
            db.engine.dispose()
    evidence['passed'] = True
    (ROOT / 'profile-data-evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'passed': True, 'request_checks': len(evidence['checks']), 'browser_started': False}))


if __name__ == '__main__':
    main()
