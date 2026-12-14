"""Tests for /api/auth blueprint."""

from datetime import datetime, timedelta, timezone

import jwt
import pytest

from app.extensions import db
from app.models.user import User


def _login(client, username='alice', password='secret-pass'):
    return client.post('/api/auth/login', json={'username': username, 'password': password})


def _register(client, **overrides):
    payload = {
        'username': overrides.get('username', 'alice'),
        'password': overrides.get('password', 'secret-pass'),
        'nickname': overrides.get('nickname', 'Alice'),
    }
    return client.post('/api/auth/register', json=payload)


def test_register_creates_user_and_returns_token(client):
    resp = _register(client)
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['token']
    assert body['data']['user']['username'] == 'alice'
    assert body['data']['user']['role'] == 'user'

    user = User.query.filter_by(username='alice').first()
    assert user is not None
    assert user.password_hash and user.password_hash != 'secret-pass'


def test_register_rejects_short_password(client):
    resp = client.post(
        '/api/auth/register',
        json={'username': 'bob', 'password': '123'},
    )
    assert resp.status_code == 400
    assert resp.get_json()['code'] == 40001


def test_register_rejects_duplicate_username(client):
    _register(client)
    resp = _register(client)
    assert resp.status_code == 409
    assert resp.get_json()['code'] == 40001


def test_login_succeeds_with_correct_credentials(client):
    _register(client)
    resp = _login(client)
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['token']
    assert body['data']['user']['username'] == 'alice'


def test_login_rejects_wrong_password(client):
    _register(client)
    resp = _login(client, password='wrong-pass')
    assert resp.status_code == 401
    assert resp.get_json()['code'] == 50002


def test_login_rejects_unknown_user(client):
    resp = _login(client, username='ghost')
    assert resp.status_code == 401
    assert resp.get_json()['code'] == 50002


def test_login_does_not_match_default_user_anonymously(client, default_user):
    """default-user has username=NULL; login with empty username must fail."""
    resp = client.post('/api/auth/login', json={'username': '', 'password': ''})
    assert resp.status_code == 400


def test_me_returns_current_user(client):
    register_resp = _register(client)
    token = register_resp.get_json()['data']['token']
    resp = client.get('/api/auth/me', headers={'Authorization': f'Bearer {token}'})
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['user']['username'] == 'alice'


def test_me_rejects_anonymous_request(client):
    resp = client.get('/api/auth/me')
    assert resp.status_code == 401
    assert resp.get_json()['code'] == 41001


def test_me_rejects_expired_token(client, app):
    _register(client)
    secret = app.config['SECRET_KEY']
    expired = jwt.encode(
        {
            'sub': 'user-alice',
            'role': 'user',
            'iat': int((datetime.now(timezone.utc) - timedelta(hours=2)).timestamp()),
            'exp': int((datetime.now(timezone.utc) - timedelta(hours=1)).timestamp()),
        },
        secret,
        algorithm='HS256',
    )
    resp = client.get('/api/auth/me', headers={'Authorization': f'Bearer {expired}'})
    assert resp.status_code == 401
    assert resp.get_json()['code'] == 41001


def test_me_rejects_malformed_authorization_header(client):
    resp = client.get('/api/auth/me', headers={'Authorization': 'Token abc'})
    assert resp.status_code == 401


def test_logout_returns_success(client):
    resp = client.post('/api/auth/logout')
    assert resp.status_code == 200
    assert resp.get_json()['code'] == 20000
