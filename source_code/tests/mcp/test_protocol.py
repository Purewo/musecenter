import base64
import io
import json
from datetime import datetime, timedelta
import pytest
from app.extensions import db
from app.models.agent import AgentToken, AgentAudit, AgentUploadSession
from app.models.user import User
from app.mcp.tools import register_upload_tool, upload_session
from app.utils.jwt import encode_token


def mint(client, owner, permissions=None, **patch):
    payload = {'name': 'test agent', 'expires_at': (datetime.utcnow()+timedelta(days=1)).isoformat()+'Z',
               'scopes': [{'source_id': 'mock', 'path': '/music'}]}
    if permissions is not None:
        payload['permissions'] = permissions
    payload.update(patch)
    response = client.post('/api/mcp/tokens', headers=owner, json=payload)
    assert response.status_code == 200, response.json
    data = response.json['data']
    return data['secret'], data['token']['id']


def rpc(client, secret, method='tools/call', params=None, **headers):
    return client.post('/mcp', headers={'Authorization': 'Bearer '+secret,
                       'Accept': 'application/json, text/event-stream', **headers},
                       json={'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params or {}})


def call(client, secret, name, args=None):
    response = rpc(client, secret, params={'name': name, 'arguments': args or {}})
    assert response.status_code == 200
    return response.json['result']


def value(result):
    assert not result['isError'], result
    return json.loads(result['content'][0]['text'])


def test_one_time_digest_and_isolation(client, owner, other):
    secret, tid = mint(client, owner)
    row = db.session.get(AgentToken, tid)
    assert secret not in row.digest and len(row.digest) == 64
    listed = client.get('/api/mcp/tokens', headers=owner).json
    assert secret not in json.dumps(listed) and 'digest' not in json.dumps(listed)
    assert client.get('/api/mcp/tokens', headers=other).json['data']['items'] == []
    assert client.delete('/api/mcp/tokens/'+tid, headers=other).status_code == 404
    assert client.delete('/api/mcp/tokens/'+tid, headers=owner).status_code == 200
    assert rpc(client, secret).status_code == 401


def test_default_read_and_scope(client, owner):
    secret, _ = mint(client, owner)
    data = value(call(client, secret, 'library_search'))
    assert [s['id'] for s in data['items']] == ['1']
    assert call(client, secret, 'song_get', {'song_id': '2'})['isError']
    assert call(client, secret, 'song_get', {'song_id': '3'})['isError']
    names = [t['name'] for t in rpc(client, secret, 'tools/list').json['result']['tools']]
    assert 'metadata_edit' not in names
    assert call(client, secret, 'metadata_edit', {'song_id':'1','expected_version':1,'patch':{'title':'x'}})['isError']


@pytest.mark.parametrize('bad', ['/music/../secret', '/music/%2e%2e', 'C:/music', '/music\\a', '/music/./a'])
def test_bad_scope(client, owner, bad):
    response = client.post('/api/mcp/tokens', headers=owner, json={'name':'a',
        'expires_at': (datetime.utcnow()+timedelta(days=1)).isoformat()+'Z',
        'scopes':[{'source_id':'mock','path':bad}]})
    assert response.status_code == 400


def test_live_account_intersection(client, owner):
    secret, _ = mint(client, owner, ['metadata.write'])
    user = db.session.get(User, 'admin')
    user.role = 'user'
    db.session.commit()
    assert call(client, secret, 'metadata_edit', {'song_id':'1','expected_version':1,'patch':{'title':'x'}})['isError']
    user.is_active = False
    db.session.commit()
    assert rpc(client, secret, 'tools/list').status_code == 401


def test_forged_jwt_role_not_authority(client, other):
    response = client.post('/api/mcp/tokens', headers=other, json={'name':'x',
        'permissions':['metadata.write'], 'expires_at':(datetime.utcnow()+timedelta(days=1)).isoformat()+'Z'})
    assert response.status_code == 403


def test_transport(client, owner):
    secret, _ = mint(client, owner)
    assert rpc(client, secret, 'initialize', {'protocolVersion':'2025-06-18','clientInfo':{},'capabilities':{}}).json['result']['protocolVersion'] == '2025-06-18'
    assert rpc(client, secret, 'ping').json['result'] == {}
    assert rpc(client, secret, Origin='https://evil.invalid').status_code == 403
    assert rpc(client, secret, **{'MCP-Protocol-Version':'invalid'}).status_code == 400
    assert rpc(client, secret, Accept='application/json').status_code == 406
    assert client.get('/mcp', headers={'Authorization':'Bearer '+secret}).status_code == 405
    assert client.post('/mcp', headers={'Authorization':'Bearer '+secret,'Accept':'application/json, text/event-stream'},
        json={'jsonrpc':'2.0','method':'notifications/initialized'}).status_code == 202
    assert rpc(client, owner['Authorization'].split()[1], 'tools/list').status_code == 401
    assert client.get('/api/mcp/tokens', headers={'Authorization':'Bearer '+secret}).status_code == 401


def test_lyrics_fill_replace_and_metadata_bypass(client, owner):
    secret, tid = mint(client, owner, ['lyrics.fill', 'lyrics.replace', 'lyrics.read', 'metadata.write'])
    content = '[00:01.00]hello'
    assert value(call(client, secret, 'lyrics_fill', {'song_id':'1','expected_version':1,'text':content}))['version'] == 2
    assert call(client, secret, 'lyrics_fill', {'song_id':'1','expected_version':2,'text':'overwrite'})['isError']
    assert call(client, secret, 'lyrics_replace', {'song_id':'1','expected_version':1,'text':'stale'})['isError']
    assert call(client, secret, 'metadata_edit', {'song_id':'1','expected_version':2,'patch':{'manual_lyrics_id':'bypass'}})['isError']
    assert value(call(client, secret, 'lyrics_read', {'song_id':'1'}))['text'] == content
    assert value(call(client, secret, 'lyrics_replace', {'song_id':'1','expected_version':2,
        'file_base64':base64.b64encode(b'[00:02.00]new').decode(),'filename':'song.lrc'}))['version'] == 3
    audits = client.get('/api/mcp/audits', headers=owner).json['data']['items']
    assert len(audits) == 6
    assert content not in json.dumps(audits) and tid in json.dumps(audits)
    assert secret not in json.dumps(audits)


def test_cover_fill_separate_permissions(client, owner):
    from PIL import Image
    stream = io.BytesIO()
    Image.new('RGB', (2,2)).save(stream, format='PNG')
    raw = base64.b64encode(stream.getvalue()).decode()
    secret, _ = mint(client, owner, ['cover.fill','cover.read'])
    assert not call(client, secret, 'cover_fill', {'song_id':'1','expected_version':1,'base64':raw})['isError']
    assert call(client, secret, 'cover_fill', {'song_id':'1','expected_version':2,'base64':raw})['isError']
    assert call(client, secret, 'cover_replace', {'song_id':'1','expected_version':2,'base64':raw})['isError']
    assert value(call(client, secret, 'cover_read', {'song_id':'1'}))['base64'] == raw


def test_personal_batch_and_rollback(client, owner, other):
    secret, _ = mint(client, owner, ['playlists.read','playlists.write','favorites.read','favorites.write'])
    playlist = value(call(client, secret, 'playlists', {'action':'create','name':'mine'}))
    pid = playlist['id']
    assert call(client, secret, 'playlists', {'action':'add','playlist_id':pid,'song_ids':['1','3']})['isError']
    assert value(call(client, secret, 'playlists', {'action':'get','playlist_id':pid}))['songs'] == []
    assert not call(client, secret, 'playlists', {'action':'add','playlist_id':pid,'song_ids':['1']})['isError']
    assert not call(client, secret, 'playlists', {'action':'reorder','playlist_id':pid,'song_ids':['1']})['isError']
    assert value(call(client, secret, 'favorites', {'action':'add','song_ids':['1']}))['count'] == 1
    assert call(client, secret, 'favorites', {'action':'add','song_ids':['1','2']})['isError']
    other_secret, _ = mint(client, other, ['playlists.read','favorites.read'])
    assert call(client, other_secret, 'playlists', {'action':'get','playlist_id':pid})['isError']
    assert value(call(client, other_secret, 'favorites', {'action':'list'}))['items'] == []


def test_upload_plugin_gate_and_session_owner(app, client, owner):
    def handler(ctx, args):
        session = upload_session(ctx, args['session_id'])
        return {'state': session.state}
    register_upload_tool(app, 'music_upload_status', {'session_id':{'type':'string'}}, ['session_id'], handler)
    secret, tid = mint(client, owner, ['music.upload'])
    session = AgentUploadSession(token_id=tid,user_id='admin',source_id='mock',target_path='/music',
        expires_at=datetime.utcnow()+timedelta(hours=1))
    db.session.add(session)
    db.session.commit()
    args = {'session_id':session.id,'source_id':'mock','target_path':'/music'}
    assert value(call(client, secret, 'music_upload_status', args))['state'] == 'pending'
    secret2, _ = mint(client, owner, ['music.upload'])
    assert call(client, secret2, 'music_upload_status', args)['isError']
    assert call(client, secret, 'music_upload_status', dict(args,target_path='/musical'))['isError']


def test_expiry_with_account_library_scope(client, owner):
    secret, tid = mint(client, owner, scopes=[])
    assert len(value(call(client, secret, 'library_search'))['items']) == 3
    row = db.session.get(AgentToken, tid)
    row.expires_at = datetime.utcnow()-timedelta(seconds=1)
    db.session.commit()
    assert rpc(client, secret, 'tools/list').status_code == 401


def test_metadata_and_browse(client, owner):
    secret, _ = mint(client, owner, ['metadata.write', 'library.read'])
    result = value(call(client, secret, 'metadata_edit', {'song_id':'1', 'expected_version':1,
                   'patch':{'title':'Changed','artist':'An artist','album':'An album','year':'2026'}}))
    assert result['song']['title'] == 'Changed'
    assert value(call(client, secret, 'library_browse', {'kind':'artists'}))['items'] == ['An artist']
    assert value(call(client, secret, 'library_search', {'format':'flac'}))['items'] == []
    assert call(client, secret, 'metadata_edit', {'song_id':'1', 'expected_version':1,
               'patch':{'title':'stale'}})['isError']
