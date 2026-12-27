"""Pytest fixtures for SonicMusic backend tests.

Fixture topology
----------------
* ``app`` is **session**-scoped: a single Flask app on an in-memory SQLite (StaticPool)
  so the schema is created once.
* ``_reset_db`` (autouse, function-scoped) drops and recreates all tables before
  every test, giving each test an empty database without rebuilding the app.
* ``client`` / ``default_user`` / ``admin_user`` / ``*_headers`` are function-scoped
  helpers that depend on a fresh DB and active app context.

JWT helpers (``auth_headers``/``admin_headers``) call ``encode_token`` directly
instead of POSTing to ``/api/auth/login`` — faster and decouples test setup
from the auth blueprint's behaviour.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from sqlalchemy.pool import StaticPool

SOURCE_ROOT = Path(__file__).resolve().parent.parent
if str(SOURCE_ROOT) not in sys.path:
    sys.path.insert(0, str(SOURCE_ROOT))

from app import create_app  # noqa: E402
from app.extensions import db as _db
from app.models.external_source import ExternalSourceConfig  # noqa: E402
from app.models.user import User  # noqa: E402
from app.utils.jwt import encode_token  # noqa: E402
from config import Config  # noqa: E402


class _TestConfig(Config):
    TESTING = True
    SECRET_KEY = 'test-only-secret-key'
    JWT_SECRET_KEY = 'synthetic-jwt-key-for-isolated-tests-only'
    SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
    SQLALCHEMY_ENGINE_OPTIONS = {
        'connect_args': {'check_same_thread': False},
        'poolclass': StaticPool,
    }
    RATELIMIT_ENABLED = False


@pytest.fixture(scope='session')
def app():
    application = create_app(_TestConfig)
    yield application


@pytest.fixture(autouse=True)
def _reset_db(app):
    """Each test starts with empty tables (and an active app context)."""
    with app.app_context():
        _db.drop_all()
        _db.create_all()
        yield
        _db.session.remove()


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def db(app):
    return _db


@pytest.fixture
def default_user(db):
    user = User(id='default-user', nickname='MusicLover', vip_level=1, role='user')
    db.session.add(user)
    db.session.commit()
    return user


@pytest.fixture
def admin_user(db):
    user = User(
        id='admin-user',
        username='admin',
        nickname='Admin',
        vip_level=1,
        role='admin',
    )
    db.session.add(user)
    db.session.commit()
    return user


@pytest.fixture
def auth_headers(default_user):
    token = encode_token(default_user.id, default_user.role or 'user')
    return {'Authorization': f'Bearer {token}'}


@pytest.fixture
def admin_headers(admin_user):
    token = encode_token(admin_user.id, admin_user.role or 'admin')
    return {'Authorization': f'Bearer {token}'}


@pytest.fixture
def anon_headers():
    return {}


@pytest.fixture
def make_token(app):
    """Factory for ad-hoc tokens (e.g. expired/role-mismatched cases)."""
    def _factory(user_id: str, role: str = 'user', expires_hours: int = 24):
        with app.app_context():
            return encode_token(user_id, role, expires_hours=expires_hours)
    return _factory


@pytest.fixture
def kugou_owner(app, admin_user, monkeypatch):
    monkeypatch.setitem(app.config, 'KUGOU_OWNER_USER_ID', admin_user.id)
    monkeypatch.setitem(app.config, 'KUGOU_API_BASE_URL', 'http://127.0.0.1:13500')
    return admin_user


@pytest.fixture
def kugou_bound(db, kugou_owner):
    row = ExternalSourceConfig(provider='kugou', enabled=True, base_url='http://127.0.0.1:13500')
    db.session.add(row)
    db.session.commit()
    return row
