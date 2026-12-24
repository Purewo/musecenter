from datetime import datetime, timedelta

import pytest
from flask_migrate import downgrade
from sqlalchemy import inspect, text

from app import create_app
from app.extensions import db
from app.models.agent import AgentAudit, AgentToken
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.user import Favorite
from app.services.database_bootstrap import MIGRATIONS, upgrade_schema
from config import Config
from test_protocol import call, mint, rpc, value


def ids(client, secret, **args):
    return [song['id'] for song in value(call(client, secret, 'library_search', args))['items']]


@pytest.mark.parametrize('scope_payload', [{}, {'scopes': []}])
def test_new_empty_scope_reads_full_shared_catalog(client, owner, other, scope_payload):
    response = client.post('/api/mcp/tokens', headers=other, json={
        'name': 'default read', 'expires_at': None, **scope_payload})
    assert response.status_code == 200
    data = response.json['data']
    assert data['token']['scopes'] == []
    assert data['token']['scope_mode'] == 'account_library'
    caps = client.get('/api/mcp/capabilities', headers=owner).json['data']
    assert caps['scope_default'] == [] and caps['scope_default_mode'] == 'account_library'
    assert ids(client, data['secret']) == ['1', '2', '3']
    assert ids(client, data['secret'], query='Gamma', source_id='hidden') == ['3']
    assert value(call(client, data['secret'], 'song_get', {'song_id': '3'}))['id'] == '3'


def test_legacy_upgrade_reuses_original_secret_and_is_targeted(app, client, owner, other):
    permissions = ['library.read', 'playlists.read', 'favorites.read']
    secret, tid = mint(client, owner, permissions, scopes=[])
    other_secret, other_id = mint(client, other, permissions, scopes=[])
    row = db.session.get(AgentToken, tid)
    row.library_scope_mode = db.session.get(AgentToken, other_id).library_scope_mode = None
    same_owner_secret, same_owner_id = mint(client, owner, permissions, scopes=[])
    db.session.get(AgentToken, same_owner_id).library_scope_mode = None
    playlist_secret, _ = mint(client, other, ['playlists.read', 'playlists.write'])
    private_playlist = value(call(client, playlist_secret, 'playlists', {'action': 'create', 'name': 'private'}))
    db.session.add(Favorite(user_id='other', song_id=1))
    db.session.commit()
    original_fields = (row.digest, row.secret_ciphertext, row.expires_at, row.created_at,
                       row.permissions, row.scopes, row.revoked_at)
    assert ids(client, secret) == []
    assert row.public()['scope_mode'] == 'legacy_empty'
    runner = app.test_cli_runner()
    cmd = ['mcp-legacy-library-scope', '--token-id', tid]
    assert runner.invoke(args=cmd + ['--user-id', 'other']).exit_code == 1
    cmd += ['--user-id', 'admin']
    for _ in range(2):
        result = runner.invoke(args=cmd)
        assert result.exit_code == 0, result.exception
    db.session.refresh(row)
    assert original_fields == (row.digest, row.secret_ciphertext, row.expires_at, row.created_at,
                               row.permissions, row.scopes, row.revoked_at)
    assert row.public()['scope_mode'] == 'account_library'
    assert AgentAudit.query.filter_by(token_id=tid, operation='library_scope_upgrade').count() == 1
    assert ids(client, secret, query='Gamma') == ['3']
    folders = value(call(client, secret, 'library_browse', {'kind': 'folders'}))['items']
    assert {(f['source_id'], f['path']) for f in folders} == {
        ('hidden', '/music'), ('mock', '/music'), ('mock', '/musical')}
    assert ids(client, other_secret) == ids(client, same_owner_secret) == []
    assert value(call(client, secret, 'favorites', {'action': 'list'}))['items'] == []
    assert call(client, secret, 'playlists', {'action': 'get', 'playlist_id': private_playlist['id']})['isError']
    assert runner.invoke(args=cmd + ['--rollback']).exit_code == 0
    assert ids(client, secret) == []
    assert runner.invoke(args=cmd).exit_code == 0
    assert ids(client, secret, query='Gamma') == ['3']
    assert client.delete('/api/mcp/tokens/' + tid, headers=owner).status_code == 200
    assert rpc(client, secret, 'tools/list').status_code == 401
    assert runner.invoke(args=cmd + ['--rollback']).exit_code == 0
    db.session.refresh(row)
    assert row.public()['scope_mode'] == 'legacy_empty' and row.revoked_at is not None
    assert runner.invoke(args=cmd).exit_code == 1


@pytest.mark.parametrize('ineligible', ['expired', 'inactive_account', 'missing_read'])
def test_legacy_upgrade_requires_active_library_read(app, client, owner, ineligible):
    secret, tid = mint(client, owner, scopes=[])
    row = db.session.get(AgentToken, tid)
    row.library_scope_mode = None
    if ineligible == 'expired':
        row.expires_at = datetime.utcnow() - timedelta(seconds=1)
    elif ineligible == 'inactive_account':
        from app.models.user import User
        db.session.get(User, row.user_id).is_active = False
    else:
        row.permissions = ['lyrics.read']
    db.session.commit()
    result = app.test_cli_runner().invoke(args=['mcp-legacy-library-scope', '--user-id',
        'admin', '--token-id', tid])
    assert result.exit_code == 1
    assert db.session.get(AgentToken, tid).scope_mode == 'legacy_empty'


def test_account_library_read_never_supplies_a_write_destination(app, client, owner):
    secret, tid = mint(client, owner, ['library.read', 'lyrics.read', 'lyrics.fill', 'cover.fill',
        'metadata.write', 'music.upload', 'playlists.read', 'playlists.write',
        'favorites.read', 'favorites.write'], scopes=[])
    assert ids(client, secret) == ['1', '2', '3']
    assert value(call(client, secret, 'lyrics_read', {'song_id': '1'}))['missing']
    assert call(client, secret, 'metadata_edit', {
        'song_id': '1', 'expected_version': 1, 'patch': {'title': 'change'}})['isError']
    assert call(client, secret, 'lyrics_fill', {
        'song_id': '1', 'expected_version': 1, 'text': '[00:01.00]no'})['isError']
    assert call(client, secret, 'cover_fill', {
        'song_id': '1', 'expected_version': 1, 'base64': 'AA=='})['content'][0]['text'] == 'song_not_found'
    from app.mcp.tools import register_upload_tool
    register_upload_tool(app, 'music_upload_scope_probe', {}, [], lambda ctx, args: {})
    upload = call(client, secret, 'music_upload_scope_probe', {'source_id': 'mock', 'target_path': '/music'})
    assert upload['content'][0]['text'] == 'outside_scope'
    assert call(client, secret, 'favorites', {'action': 'add', 'song_ids': ['1']})['isError']
    playlist = value(call(client, secret, 'playlists', {'action': 'create', 'name': 'mine'}))
    assert call(client, secret, 'playlists', {
        'action': 'add', 'playlist_id': playlist['id'], 'song_ids': ['1']})['isError']
    assert db.session.get(MediaFile, 1).title == 'Alpha'
    result = app.test_cli_runner().invoke(args=['mcp-legacy-library-scope', '--user-id',
        'admin', '--token-id', tid, '--rollback'])
    assert result.exit_code == 1
    assert ids(client, secret) == ['1', '2', '3']


def test_restricted_invalid_and_deleted_scopes_stay_closed(app, client, owner):
    secret, tid = mint(client, owner)
    assert db.session.get(AgentToken, tid).public()['scope_mode'] == 'restricted'
    db.session.add(MediaFile(source_id='mock', file_path='/Music/case.mp3', file_name='case.mp3'))
    db.session.commit()
    assert ids(client, secret) == ['1']
    folders = value(call(client, secret, 'library_browse', {'kind': 'folders'}))['items']
    assert folders == [{'source_id': 'mock', 'path': '/music'}]
    cli = ['mcp-legacy-library-scope', '--user-id', 'admin', '--token-id', tid]
    assert app.test_cli_runner().invoke(args=cli).exit_code == 1
    db.session.delete(db.session.get(StorageSource, 'mock'))
    db.session.commit()
    assert ids(client, secret) == []
    assert app.test_cli_runner().invoke(args=cli).exit_code == 1
    assert db.session.get(AgentToken, tid).public()['scope_mode'] == 'restricted'

    new_secret, new_id = mint(client, owner, scopes=[])
    for bad in (None, {}, [{'source_id': 'hidden', 'path': '/..'}]):
        db.session.get(AgentToken, new_id).scopes = bad
        db.session.commit()
        assert ids(client, new_secret) == []
        assert app.test_cli_runner().invoke(args=cli[:-1] + [new_id]).exit_code == 1
    for bad in (None, {}, [{'source_id': 'missing', 'path': '/'}]):
        response = client.post('/api/mcp/tokens', headers=owner, json={
            'name': 'bad', 'expires_at': None, 'scopes': bad})
        assert response.status_code in (400, 404)


def test_legacy_migration_and_schema_rollback(tmp_path):
    class Isolated(Config):
        TESTING = True
        AUTO_CREATE_SCHEMA = False
        HEALTH_MONITOR_ENABLED = False
        RATELIMIT_ENABLED = False
        WEBDAV_CONFIG = {}
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'scope.db').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')

    app = create_app(Isolated)
    with app.app_context():
        upgrade_schema('013_agent_token_secrets')
        db.session.execute(text("INSERT INTO user(id, role, is_active) VALUES ('legacy', 'user', 1)"))
        db.session.execute(text("""
            INSERT INTO agent_tokens(id, user_id, name, digest, secret_ciphertext, permissions, scopes, created_at)
            VALUES ('legacy-id', 'legacy', 'old', 'synthetic-digest', 'synthetic-ciphertext',
                    '["library.read"]', '[]', :created)
        """), {'created': datetime.utcnow() - timedelta(days=1)})
        db.session.commit()
        upgrade_schema()
        upgraded = db.session.get(AgentToken, 'legacy-id')
        assert upgraded.scope_mode == 'legacy_empty'
        assert (upgraded.digest, upgraded.expires_at, upgraded.secret_ciphertext) == (
            'synthetic-digest', None, 'synthetic-ciphertext')
        db.session.remove()
        downgrade(directory=str(MIGRATIONS), revision='013_agent_token_secrets')
        assert 'library_scope_mode' not in {col['name'] for col in inspect(db.engine).get_columns('agent_tokens')}
        assert db.session.execute(text('SELECT digest FROM agent_tokens')).scalar_one() == 'synthetic-digest'
        db.session.remove()
        db.engine.dispose()
