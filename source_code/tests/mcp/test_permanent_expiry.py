"""Only synthetic users/tokens and temporary databases; no browser or storage I/O."""
from datetime import datetime, timedelta
import hashlib
import pytest
from sqlalchemy import inspect, text
from flask_migrate import downgrade
from app import create_app
from app.extensions import db
from app.models.agent import AgentToken
from app.models.user import User
from app.services.database_bootstrap import upgrade_schema, MIGRATIONS
from config import Config
from test_protocol import mint, rpc, call, value


def test_explicit_permanent_roundtrip_and_revoke(client, owner):
    secret, tid = mint(client, owner, expires_at=None)
    row = db.session.get(AgentToken, tid)
    assert row.expires_at is None and not row.is_expired()
    assert row.digest == hashlib.sha256(secret.encode()).hexdigest()
    records = client.get('/api/mcp/tokens', headers=owner).json['data']['items']
    assert records[0]['expires_at'] is None
    assert 'secret' not in records[0] and 'digest' not in records[0]
    assert rpc(client, secret, 'ping').status_code == 200
    assert [s['id'] for s in value(call(client, secret, 'library_search'))['items']] == ['1']
    assert call(client, secret, 'song_get', {'song_id':'2'})['isError']
    assert client.delete('/api/mcp/tokens/'+tid, headers=owner).json['data']['expires_at'] is None
    assert rpc(client, secret, 'ping').status_code == 401


@pytest.mark.parametrize('invalid', ['', 'not-a-date', '2026-13-01T00:00:00Z',
    '2026-12-19', '2030-01-01T00:00:00', False, True, 0, 30, [], {},
    '0001-01-01T00:00:00+23:00'])
def test_reject_invalid_expiry(client, owner, invalid):
    response = client.post('/api/mcp/tokens', headers=owner,
                           json={'name':'invalid', 'expires_at':invalid})
    assert response.status_code == 400 and response.json['code'] == 'invalid_expiry'
    assert AgentToken.query.count() == 0


def test_missing_expiry_is_not_permanent_or_default(client, owner):
    response = client.post('/api/mcp/tokens', headers=owner, json={'name':'missing'})
    assert response.status_code == 400 and response.json['code'] == 'invalid_expiry'
    assert AgentToken.query.count() == 0


@pytest.mark.parametrize('days', [-1, 0, 367])
def test_finite_bounds_preserved(client, owner, days):
    response = client.post('/api/mcp/tokens', headers=owner, json={'name':'bounds',
        'expires_at':(datetime.utcnow()+timedelta(days=days)).isoformat()+'Z'})
    assert response.status_code == 400 and response.json['code'] == 'invalid_expiry'


def test_finite_thirty_day_normalization_and_expiration(client, owner):
    expiry = (datetime.utcnow()+timedelta(days=30)).replace(microsecond=0)
    offset = (expiry+timedelta(hours=8)).isoformat()+'+08:00'
    secret, tid = mint(client, owner, expires_at=offset)
    row = db.session.get(AgentToken, tid)
    assert row.expires_at == expiry and not row.is_expired()
    assert row.public()['expires_at'] == expiry.isoformat()+'Z'
    assert rpc(client, secret, 'ping').status_code == 200
    row.expires_at = datetime.utcnow()-timedelta(seconds=1)
    db.session.commit()
    assert row.is_expired()
    assert rpc(client, secret, 'ping').status_code == 401


def test_permanent_keeps_account_and_permission_checks(client, owner, other):
    secret, tid = mint(client, owner, ['metadata.write'], expires_at=None)
    user = db.session.get(User, 'admin')
    user.role = 'user'
    db.session.commit()
    assert call(client, secret, 'metadata_edit', {'song_id':'1','expected_version':1,
                                               'patch':{'title':'forbidden'}})['isError']
    assert client.delete('/api/mcp/tokens/'+tid, headers=other).status_code == 404
    user.is_active = False
    db.session.commit()
    assert rpc(client, secret, 'ping').status_code == 401


def test_quota_counts_permanent_and_finite_only_when_active(client, owner):
    now = datetime.utcnow()
    for index in range(102):
        db.session.add(AgentToken(id=str(index), user_id='admin', name='synthetic',
            digest=hashlib.sha256(str(index).encode()).hexdigest(), permissions=[], scopes=[],
            expires_at=None if index < 98 or index == 100 else now+timedelta(days=1),
            revoked_at=now if index in (100,101) else None))
    # 98 permanent + one finite = 99 active. Expired and revoked do not count.
    db.session.get(AgentToken, '99').expires_at = now-timedelta(days=1)
    db.session.commit()
    mint(client, owner, expires_at=None)
    response = client.post('/api/mcp/tokens', headers=owner, json={'name':'over-limit','expires_at':None})
    assert response.status_code == 409 and response.json['code'] == 'token_limit'


def test_expiry_exact_boundary(app):
    now = datetime.utcnow()
    row = AgentToken(expires_at=now)
    assert row.is_expired(now)
    assert not row.is_expired(now-timedelta(microseconds=1))
    row.expires_at = None
    assert not row.is_expired(datetime.max)


@pytest.mark.parametrize('previous', [None, '011_agent_mcp'])
def test_nullable_migration_and_guarded_rollback(tmp_path, previous, caplog):
    class Isolated(Config):
        TESTING = True
        AUTO_CREATE_SCHEMA = False
        HEALTH_MONITOR_ENABLED = False
        RATELIMIT_ENABLED = False
        WEBDAV_CONFIG = {}
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path/'expiry.db').as_posix()
        CACHE_DIR = str(tmp_path/'cache')
    application = create_app(Isolated)
    with application.app_context():
        if previous:
            upgrade_schema(previous)
            db.session.execute(text("INSERT INTO user(id,role,is_active) VALUES('kept','admin',1)"))
            db.session.execute(text("INSERT INTO agent_tokens VALUES('kept','kept','finite','synthetic-digest','[\"library.read\"]','[]','2026-01-01','2027-01-01',NULL)"))
            db.session.execute(text("INSERT INTO agent_audit VALUES(1,'kept','kept','ping','success','2026-01-01')"))
            db.session.execute(text("INSERT INTO agent_upload_sessions VALUES('session','kept','kept','mock','/music','pending',1,'{}','2026-01-01','2027-01-01')"))
            db.session.commit()
            before = {t: list(db.session.execute(text('SELECT * FROM '+t)).tuples()) for t in
                      ('agent_tokens','agent_audit','agent_upload_sessions')}
        upgrade_schema('012_agent_permanent_expiry')
        upgrade_schema('012_agent_permanent_expiry')
        assert next(c for c in inspect(db.engine).get_columns('agent_tokens') if c['name']=='expires_at')['nullable']
        if previous:
            for table, rows in before.items():
                assert list(db.session.execute(text('SELECT * FROM '+table)).tuples()) == rows
            assert inspect(db.engine).get_foreign_keys('agent_audit')[0]['referred_table'] == 'agent_tokens'
            assert inspect(db.engine).get_unique_constraints('agent_tokens')
            db.session.execute(text("INSERT INTO agent_tokens VALUES('permanent','kept','permanent','other-digest','[]','[]','2026-01-01',NULL,NULL)"))
            db.session.commit()
            # Flask-Migrate reports RuntimeError through its CLI exit wrapper.
            with pytest.raises(SystemExit) as stopped:
                downgrade(directory=str(MIGRATIONS), revision='011_agent_mcp')
            assert stopped.value.code == 1
            assert 'permanent tokens exist' in caplog.text
            db.session.rollback()
            assert db.session.execute(text("SELECT expires_at FROM agent_tokens WHERE id='permanent'")).scalar() is None
            assert db.session.execute(text('SELECT version_num FROM alembic_version')).scalar() == '012_agent_permanent_expiry'
            # Only this synthetic test explicitly resolves a permanent grant.
            db.session.execute(text("UPDATE agent_tokens SET expires_at='2027-02-01' WHERE id='permanent'"))
            db.session.commit()
        downgrade(directory=str(MIGRATIONS), revision='011_agent_mcp')
        assert not next(c for c in inspect(db.engine).get_columns('agent_tokens') if c['name']=='expires_at')['nullable']
        if previous:
            assert db.session.execute(text("SELECT expires_at FROM agent_tokens WHERE id='kept'")).scalar() == '2027-01-01'
            assert db.session.execute(text('SELECT count(*) FROM agent_audit')).scalar() == 1
            assert db.session.execute(text('SELECT count(*) FROM agent_upload_sessions')).scalar() == 1
        db.session.remove()
        db.engine.dispose()
