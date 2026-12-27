"""Focused account search-history API and additive migration regressions."""
from unittest.mock import patch

import pytest
from flask_migrate import upgrade
from sqlalchemy import inspect, text

from app import create_app
from app.extensions import db
from app.models.search_history import SearchHistory
from app.models.user import User
from app.services.database_bootstrap import MIGRATIONS
from app.utils.jwt import encode_token
from config import Config

URL = '/api/user/search-history'


def items(response):
    assert response.status_code == 200
    assert response.get_json()['code'] == 20000
    assert response.headers['Cache-Control'] == 'no-store'
    assert 'Authorization' in response.vary
    return response.get_json()['data']['list']


@pytest.mark.parametrize('method', ['get', 'post', 'delete'])
def test_requires_auth(client, method):
    assert getattr(client, method)(URL, json={'keyword': 'secret'}).status_code == 401
    assert getattr(client, method)(URL, headers={'Authorization': 'Bearer invalid'},
                                  json={'keyword': 'secret'}).status_code == 401


def test_new_account_and_sorting(client, auth_headers):
    assert items(client.get(URL, headers=auth_headers)) == []
    assert items(client.post(URL, headers=auth_headers, json={'keyword': '  周杰伦  '})) == ['周杰伦']
    assert items(client.post(URL, headers=auth_headers, json={'keyword': 'Jazz'})) == ['Jazz', '周杰伦']
    assert items(client.post(URL, headers=auth_headers, json={'keyword': '周杰伦'})) == ['周杰伦', 'Jazz']
    assert items(client.post(URL, headers=auth_headers, json={'keyword': 'jazz'})) == ['jazz', '周杰伦', 'Jazz']
    assert SearchHistory.query.count() == 3


def test_retains_latest_twenty_and_clear(client, auth_headers):
    for i in range(23):
        response = client.post(URL, headers=auth_headers, json={'keyword': f'word-{i}'})
        assert response.status_code == 200
    assert items(response) == [f'word-{i}' for i in range(22, 2, -1)]
    assert SearchHistory.query.count() == 20
    assert items(client.delete(URL, headers=auth_headers)) == []
    assert items(client.delete(URL, headers=auth_headers)) == []
    assert SearchHistory.query.count() == 0


def test_account_isolation_ignores_client_owner(client, auth_headers, admin_headers):
    items(client.post(URL, headers=auth_headers, json={'keyword': 'alice', 'userId': 'admin-user'}))
    assert items(client.get(URL, headers=admin_headers)) == []
    items(client.post(URL, headers=admin_headers, json={'keyword': 'bob'}))
    assert items(client.get(URL + '?userId=admin-user', headers=auth_headers)) == ['alice']
    assert items(client.delete(URL + '?userId=admin-user', headers=auth_headers)) == []
    assert items(client.get(URL, headers=admin_headers)) == ['bob']


@pytest.mark.parametrize('body', [None, [], 'text', {}, {'keyword': None}, {'keyword': 1},
                                 {'keyword': ''}, {'keyword': ' \n '}, {'keyword': 'a' * 201}])
def test_invalid_input_cannot_modify_history(client, auth_headers, body):
    items(client.post(URL, headers=auth_headers, json={'keyword': 'keep'}))
    assert client.post(URL, headers=auth_headers, json=body).status_code == 400
    assert items(client.get(URL, headers=auth_headers)) == ['keep']


def test_length_boundary(client, auth_headers):
    assert items(client.post(URL, headers=auth_headers, json={'keyword': '音' * 200})) == ['音' * 200]


@pytest.mark.parametrize('method', ['get', 'post', 'delete'])
def test_missing_or_disabled_account(client, make_token, method):
    ghost = {'Authorization': 'Bearer ' + make_token('missing-user')}
    assert getattr(client, method)(URL, headers=ghost, json={'keyword': 'x'}).status_code == 401
    db.session.add(User(id='disabled', is_active=False))
    db.session.commit()
    disabled = {'Authorization': 'Bearer ' + make_token('disabled')}
    assert getattr(client, method)(URL, headers=disabled, json={'keyword': 'x'}).status_code == 401
    assert SearchHistory.query.count() == 0


@pytest.mark.parametrize('method', ['post', 'delete'])
def test_commit_failure_rolls_back(client, auth_headers, method):
    items(client.post(URL, headers=auth_headers, json={'keyword': 'keep'}))
    with patch.object(db.session, 'commit', side_effect=RuntimeError('injected commit failure')):
        response = getattr(client, method)(URL, headers=auth_headers, json={'keyword': 'new'})
    assert response.status_code == 500
    assert response.get_json()['code'] == 50000
    assert items(client.get(URL, headers=auth_headers)) == ['keep']


def test_legacy_migration_and_reopened_login_sessions(tmp_path):
    class Isolated(Config):
        TESTING = True
        AUTO_CREATE_SCHEMA = False
        HEALTH_MONITOR_ENABLED = False
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'legacy.db').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')

    application = create_app(Isolated)
    with application.app_context():
        upgrade(directory=str(MIGRATIONS), revision='009_play_count')
        db.session.add(User(id='existing', nickname='Preserve Me', username='existing',
                            password_hash='unchanged-hash', vip_level=3))
        db.session.execute(text("INSERT INTO media_file (id, file_path, title) VALUES (45, '/keep.mp3', 'Keep Song')"))
        db.session.execute(text("INSERT INTO favorite (user_id, song_id) VALUES ('existing', 45)"))
        db.session.commit()
        tables = inspect(db.engine).get_table_names()
        before = {name: db.session.execute(text('SELECT * FROM "' + name + '"')).all()
                  for name in tables if name != 'alembic_version'}
        upgrade(directory=str(MIGRATIONS))
        for name, rows in before.items():
            assert db.session.execute(text('SELECT * FROM "' + name + '"')).all() == rows
        assert SearchHistory.query.count() == 0
        assert db.session.execute(text('SELECT version_num FROM alembic_version')).scalar() == '015_external_music_sources'
        actual = inspect(db.engine)
        assert {c['name'] for c in actual.get_columns('search_history')} == set(SearchHistory.__table__.columns.keys())
        assert any(c['column_names'] == ['user_id', 'keyword'] for c in actual.get_unique_constraints('search_history'))
        assert actual.get_foreign_keys('search_history')[0]['referred_table'] == 'user'
        upgrade(directory=str(MIGRATIONS))
        headers = {'Authorization': 'Bearer ' + encode_token('existing', 'user')}
    assert items(application.test_client().get(URL, headers=headers)) == []
    assert items(application.test_client().post(URL, headers=headers, json={'keyword': 'persistent'})) == ['persistent']
    first_client = application.test_client()
    registered = first_client.post('/api/auth/register', json={'username': 'new-account', 'password': 'test-password'})
    assert registered.status_code == 200
    fresh_headers = {'Authorization': 'Bearer ' + registered.get_json()['data']['token']}
    assert items(first_client.get(URL, headers=fresh_headers)) == []
    items(first_client.post(URL, headers=fresh_headers, json={'keyword': 'across-login'}))
    with application.app_context():
        db.session.remove()
        db.engine.dispose()
    reopened = create_app(Isolated)
    second_client = reopened.test_client()
    login = second_client.post('/api/auth/login', json={'username': 'new-account', 'password': 'test-password'})
    assert login.status_code == 200
    second_headers = {'Authorization': 'Bearer ' + login.get_json()['data']['token']}
    assert items(second_client.get(URL, headers=second_headers)) == ['across-login']
    assert items(second_client.get(URL, headers=headers)) == ['persistent']
    items(second_client.delete(URL, headers=second_headers))
    with reopened.app_context():
        db.session.remove()
        db.engine.dispose()
    third_app = create_app(Isolated)
    assert items(third_app.test_client().get(URL, headers=second_headers)) == []
    assert items(third_app.test_client().get(URL, headers=headers)) == ['persistent']
    with third_app.app_context():
        db.session.remove()
        db.engine.dispose()
