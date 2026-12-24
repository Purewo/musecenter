"""Synthetic secrets only. Direct API, crypto storage, and migration regression."""
import hashlib
import json
from datetime import datetime, timedelta
from pathlib import Path
import pytest
from flask_migrate import downgrade
from sqlalchemy import inspect, text
from app.api.auth import _hash_password
from app.extensions import db
from app.models.agent import AgentToken, AgentAudit
from app.models.user import User
from app.services.database_bootstrap import upgrade_schema, MIGRATIONS
from test_protocol import mint, rpc


@pytest.fixture(autouse=True)
def password(app):
    db.session.get(User, 'admin').password_hash = _hash_password('synthetic-password')
    db.session.commit()


def post(client, owner, tid, action='reveal', **values):
    return client.post(f'/api/mcp/tokens/{tid}/{action}', headers=owner,
                       json={'password': 'synthetic-password', **values})


def test_create_reveal_list_and_audit(client, owner):
    raw, tid = mint(client, owner, expires_at=None)
    row = db.session.get(AgentToken, tid)
    assert row.secret_ciphertext.startswith('v1:') and raw not in row.secret_ciphertext
    response = post(client, owner, tid)
    assert response.status_code == 200 and response.json['data'] == {'secret': raw}
    assert response.headers['Cache-Control'] == 'no-store'
    public = client.get('/api/mcp/tokens', headers=owner).json
    assert public['data']['items'][0]['secret_available'] is True
    assert raw not in json.dumps(public) and 'ciphertext' not in json.dumps(public)
    audit = client.get('/api/mcp/audits', headers=owner).json
    assert audit['data']['items'][0]['operation'] == 'token_reveal'
    assert raw not in json.dumps(audit) and 'synthetic-password' not in json.dumps(audit)


def test_legacy_backfill_keeps_grants_and_auth(client, owner):
    raw, tid = mint(client, owner)
    row = db.session.get(AgentToken, tid)
    before = (row.digest, row.expires_at, row.permissions, row.scopes)
    row.secret_ciphertext = None
    db.session.commit()
    assert rpc(client, raw, 'ping').status_code == 200
    assert post(client, owner, tid).json['code'] == 'token_secret_not_stored'
    assert post(client, owner, tid, 'backfill', secret='mcpa_wrong').json['code'] == 'token_secret_mismatch'
    assert post(client, owner, tid, 'backfill', secret='mcpa_\ud800').json['code'] == 'token_secret_mismatch'
    assert row.secret_ciphertext is None
    assert post(client, owner, tid, 'backfill', secret=raw).status_code == 200
    assert post(client, owner, tid).json['data']['secret'] == raw
    assert (row.digest, row.expires_at, row.permissions, row.scopes) == before
    encrypted = row.secret_ciphertext
    assert post(client, owner, tid, 'backfill', secret=raw).status_code == 409
    assert row.secret_ciphertext == encrypted
    assert rpc(client, raw, 'ping').status_code == 200


@pytest.mark.parametrize('action', ['reveal', 'backfill'])
def test_only_owner_login_and_password(client, owner, other, action):
    raw, tid = mint(client, owner)
    extra = {'secret': raw} if action == 'backfill' else {}
    assert post(client, other, tid, action, **extra).status_code == 404
    assert post(client, {'Authorization': 'Bearer '+raw}, tid, action, **extra).status_code == 401
    assert post(client, {}, tid, action, **extra).status_code == 401
    response = post(client, owner, tid, action, password='wrong', **extra)
    assert response.status_code == 403 and response.headers['Cache-Control'] == 'no-store'
    assert AgentAudit.query.order_by(AgentAudit.id.desc()).first().outcome == 'password_verification_failed'
    db.session.get(User, 'admin').is_active = False
    db.session.commit()
    assert post(client, owner, tid, action, **extra).status_code == 401


@pytest.mark.parametrize('state', ['expired', 'revoked'])
@pytest.mark.parametrize('action', ['reveal', 'backfill'])
def test_inactive_rejected(client, owner, state, action):
    raw, tid = mint(client, owner)
    row = db.session.get(AgentToken, tid)
    if state == 'expired':
        row.expires_at = datetime.utcnow()-timedelta(seconds=1)
    else:
        row.revoked_at = datetime.utcnow()
    db.session.commit()
    assert post(client, owner, tid, action, **({'secret':raw} if action == 'backfill' else {})).json['code'] == 'token_inactive'
    assert rpc(client, raw, 'ping').status_code == 401


@pytest.mark.parametrize('damage', ['missing', 'short', 'wrong', 'corrupt', 'swapped'])
def test_fail_closed_and_digest_survives(app, client, owner, damage, tmp_path):
    raw, tid = mint(client, owner)
    row = db.session.get(AgentToken, tid)
    if damage in ('missing', 'short', 'wrong'):
        location = tmp_path / 'replacement.key'
        if damage != 'missing':
            location.write_bytes(b'x' * (2 if damage == 'short' else 32))
        app.config['MCP_TOKEN_KEY_FILE'] = str(location)
    elif damage == 'corrupt':
        row.secret_ciphertext = 'v1:broken'
    else:
        _, second = mint(client, owner)
        row.secret_ciphertext = db.session.get(AgentToken, second).secret_ciphertext
    db.session.commit()
    original = row.secret_ciphertext
    assert post(client, owner, tid).status_code == 503
    assert row.secret_ciphertext == original
    assert rpc(client, raw, 'ping').status_code == 200
    if damage in ('missing', 'short'):
        count = AgentToken.query.count()
        assert client.post('/api/mcp/tokens', headers=owner, json={'name':'fail','expires_at':None}).status_code == 503
        assert AgentToken.query.count() == count


def test_migration_preserves_legacy_and_guarded_rollback(app, tmp_path):
    # Separate empty temporary database; no production config or credentials.
    from app import create_app
    from config import Config
    class Isolated(Config):
        TESTING = True
        AUTO_CREATE_SCHEMA = HEALTH_MONITOR_ENABLED = RATELIMIT_ENABLED = False
        WEBDAV_CONFIG = {}
        CACHE_DIR = str(tmp_path/'cache-migration')
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path/'migration.db').as_posix()
    application = create_app(Isolated)
    with application.app_context():
        upgrade_schema('012_agent_permanent_expiry')
        db.session.execute(text("INSERT INTO user(id,role,is_active) VALUES('kept','user',1)"))
        db.session.execute(text("INSERT INTO agent_tokens VALUES('kept','kept','legacy','digest','[]','[]','2026-01-01',NULL,NULL)"))
        db.session.commit()
        before = tuple(db.session.execute(text('SELECT * FROM agent_tokens')).first())
        upgrade_schema('013_agent_token_secrets')
        after = tuple(db.session.execute(text('SELECT * FROM agent_tokens')).first())
        assert after[:-1] == before and after[-1] is None
        db.session.execute(text("UPDATE agent_tokens SET secret_ciphertext='synthetic'"))
        db.session.commit()
        with pytest.raises(SystemExit):
            downgrade(directory=str(MIGRATIONS), revision='012_agent_permanent_expiry')
        db.session.rollback()
        assert db.session.execute(text('SELECT secret_ciphertext FROM agent_tokens')).scalar() == 'synthetic'
        db.session.execute(text('UPDATE agent_tokens SET secret_ciphertext=NULL'))
        db.session.commit()
        downgrade(directory=str(MIGRATIONS), revision='012_agent_permanent_expiry')
        assert tuple(db.session.execute(text('SELECT * FROM agent_tokens')).first()) == before
        db.session.remove()
        db.engine.dispose()


def test_shared_account_limit_and_no_cache_on_429(app):
    from app import create_app
    from config import Config
    from app.utils.jwt import encode_token
    class Limited(Config):
        TESTING = True
        SECRET_KEY = JWT_SECRET_KEY = 'isolated-limit-test'
        SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
        AUTO_CREATE_SCHEMA = HEALTH_MONITOR_ENABLED = False
        RATELIMIT_ENABLED = True
        WEBDAV_CONFIG = {}
        CACHE_DIR = app.config['CACHE_DIR']
        MCP_TOKEN_KEY_FILE = app.config['MCP_TOKEN_KEY_FILE']
    application = create_app(Limited)
    with application.app_context():
        db.create_all()
        db.session.add(User(id='limited', role='user', is_active=True,
                            password_hash=_hash_password('synthetic-password')))
        db.session.commit()
        headers = {'Authorization':'Bearer '+encode_token('limited')}
        client = application.test_client()
        data = client.post('/api/mcp/tokens', headers=headers,
            json={'name':'synthetic', 'expires_at':None}).json['data']
        tid = data['token']['id']
        for i in range(5):
            action = 'reveal' if i % 2 == 0 else 'backfill'
            assert post(client, headers, tid, action, password='wrong',
                **({'secret':'mcpa_wrong'} if action == 'backfill' else {})).status_code == 403
        response = post(client, headers, tid)
        assert response.status_code == 429
        assert response.headers['Cache-Control'] == 'no-store'
        assert data['secret'] not in response.get_data(as_text=True)
        assert AgentAudit.query.count() == 5
        db.session.remove()
        db.drop_all()
