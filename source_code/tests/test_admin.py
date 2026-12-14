"""Admin user management API tests."""

import pytest

from app.extensions import db
from app.models.user import User
from app.utils.jwt import encode_token


@pytest.fixture
def target_user(db):
    user = User(
        id='user-testguy',
        username='testguy',
        nickname='TestGuy',
        password_hash='$2b$04$dummy',
        role='user',
        is_active=True,
    )
    db.session.add(user)
    db.session.commit()
    return user


def test_list_users(client, admin_headers, default_user, target_user):
    resp = client.get('/api/admin/users', headers=admin_headers)
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['total'] >= 2


def test_list_users_requires_admin(client, auth_headers):
    resp = client.get('/api/admin/users', headers=auth_headers)
    assert resp.status_code == 403
    assert resp.get_json()['code'] == 41003


def test_promote_user_to_admin(client, admin_headers, target_user):
    resp = client.put(
        f'/api/admin/users/{target_user.id}/role',
        json={'role': 'admin'},
        headers=admin_headers,
    )
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['data']['role'] == 'admin'

    refreshed = db.session.get(User, target_user.id)
    assert refreshed.role == 'admin'


def test_demote_self_rejected(client, admin_headers, admin_user):
    resp = client.put(
        f'/api/admin/users/{admin_user.id}/role',
        json={'role': 'user'},
        headers=admin_headers,
    )
    assert resp.status_code == 400


def test_disable_user(client, admin_headers, target_user):
    resp = client.put(
        f'/api/admin/users/{target_user.id}/status',
        json={'active': False},
        headers=admin_headers,
    )
    assert resp.status_code == 200
    assert resp.get_json()['data']['isActive'] is False

    refreshed = db.session.get(User, target_user.id)
    assert refreshed.is_active is False


def test_disabled_user_token_rejected(app, client, target_user):
    target_user.is_active = False
    db.session.commit()

    token = encode_token(target_user.id, 'user')
    headers = {'Authorization': f'Bearer {token}'}
    resp = client.get('/api/auth/me', headers=headers)
    assert resp.status_code == 401
    assert resp.get_json()['code'] == 41001


def test_cannot_disable_self(client, admin_headers, admin_user):
    resp = client.put(
        f'/api/admin/users/{admin_user.id}/status',
        json={'active': False},
        headers=admin_headers,
    )
    assert resp.status_code == 400


def test_invalid_role_rejected(client, admin_headers, target_user):
    resp = client.put(
        f'/api/admin/users/{target_user.id}/role',
        json={'role': 'superadmin'},
        headers=admin_headers,
    )
    assert resp.status_code == 400
    assert resp.get_json()['code'] == 40001
