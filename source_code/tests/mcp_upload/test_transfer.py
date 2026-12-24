import hashlib
import json
import os
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest

from app.extensions import db
from app.mcp.security import AgentError
from app.models.agent import AgentUploadSession, AgentToken
from app.models.media import MediaFile
from app.mcp_upload import _check_local_path, _temp_path


def _audio(label=b'a'):
    return b'ID3\x04\x00\x00\x00\x00\x00\x00' + label


def _call(client, headers, name, arguments):
    response = client.post('/mcp', headers={
        **headers, 'Accept': 'application/json, text/event-stream',
    }, json={
        'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call',
        'params': {'name': name, 'arguments': arguments},
    })
    assert response.status_code == 200
    result = response.get_json()['result']
    text = result['content'][0]['text']
    return {'error': text} if result.get('isError') else json.loads(text)


def _prepare(client, headers, payloads):
    return _call(client, headers, 'music_upload_prepare', {
        'source_id': 'mock', 'target_path': '/incoming',
        'files': [{'name': name, 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()}
                  for name, data in payloads],
    })


def _put(client, headers, session, index, payload):
    file = session['files'][index]
    return client.put(file['upload_url'], headers={**headers, 'Content-Type': 'application/octet-stream'}, data=payload)


def _commit(client, headers, session):
    return _call(client, headers, 'music_upload_commit', {
        'session_id': session['session_id'], 'source_id': 'mock', 'target_path': '/incoming',
    })


def test_single_upload_is_out_of_band_scoped_and_idempotent(app, client, owner_headers):
    payload = _audio()
    session = _prepare(client, owner_headers, [('one.mp3', payload)])
    assert session['state'] == 'pending'
    assert 'audio' not in json.dumps(session).lower()
    uploaded = _put(client, owner_headers, session, 0, payload)
    assert uploaded.status_code == 200
    assert uploaded.get_json()['data']['status'] == 'uploaded'
    replay = _put(client, owner_headers, session, 0, _audio(b'z'))
    assert replay.status_code == 200
    assert replay.get_json()['data']['replayed'] is True

    status = client.get(f"/api/mcp/upload-sessions/{session['session_id']}", headers=owner_headers)
    assert status.status_code == 200
    assert status.get_json()['data']['files'][0]['bytes_received'] == len(payload)
    committed = _commit(client, owner_headers, session)
    assert committed['state'] == 'completed'
    assert committed['files'][0]['status'] == 'committed'
    repeated = _commit(client, owner_headers, session)
    assert repeated['replayed'] is True
    assert app.extensions['mcp_upload_test_adapter'].write_count == 1
    with app.app_context():
        assert MediaFile.query.filter_by(source_id='mock').count() == 1


def test_batch_returns_per_file_partial_results_and_resumes(app, client, owner_headers):
    first, second = _audio(b'a'), _audio(b'b')
    session = _prepare(client, owner_headers, [('a.mp3', first), ('b.mp3', second)])
    assert _put(client, owner_headers, session, 0, first).status_code == 200
    partial = _commit(client, owner_headers, session)
    assert partial['state'] == 'partial'
    assert [item['status'] for item in partial['files']] == ['committed', 'pending']
    assert _put(client, owner_headers, session, 1, second).status_code == 200
    complete = _commit(client, owner_headers, session)
    assert complete['state'] == 'completed'
    assert [item['status'] for item in complete['files']] == ['committed', 'committed']
    assert app.extensions['mcp_upload_test_adapter'].write_count == 2
    with app.app_context():
        assert MediaFile.query.filter_by(source_id='mock').count() == 2


def test_duplicate_destination_does_not_overwrite_or_add_duplicate_song(app, client, owner_headers):
    original, conflict = _audio(b'first'), _audio(b'second')
    one = _prepare(client, owner_headers, [('same.mp3', original)])
    assert _put(client, owner_headers, one, 0, original).status_code == 200
    assert _commit(client, owner_headers, one)['state'] == 'completed'
    two = _prepare(client, owner_headers, [('same.mp3', conflict)])
    assert _put(client, owner_headers, two, 0, conflict).status_code == 200
    result = _commit(client, owner_headers, two)
    assert result['state'] == 'pending'
    assert result['files'][0]['error'] == 'duplicate_destination'
    assert result['files'][0]['retryable'] is False
    adapter = app.extensions['mcp_upload_test_adapter']
    assert adapter.files['/incoming/same.mp3'] == original
    with app.app_context():
        assert MediaFile.query.filter_by(source_id='mock').count() == 1


def test_identical_destination_retry_reuses_existing_storage_and_record(app, client, owner_headers):
    payload = _audio(b'exact')
    first = _prepare(client, owner_headers, [('same.mp3', payload)])
    assert _put(client, owner_headers, first, 0, payload).status_code == 200
    first_result = _commit(client, owner_headers, first)
    second = _prepare(client, owner_headers, [('same.mp3', payload)])
    assert _put(client, owner_headers, second, 0, payload).status_code == 200
    second_result = _commit(client, owner_headers, second)
    assert second_result['state'] == 'completed'
    assert second_result['files'][0]['song_id'] == first_result['files'][0]['song_id']
    assert app.extensions['mcp_upload_test_adapter'].write_count == 1
    with app.app_context():
        assert MediaFile.query.filter_by(source_id='mock').count() == 1


def test_wrong_owner_expiry_scope_and_path_are_rejected(app, client, owner_headers, other_headers):
    payload = _audio()
    session = _prepare(client, owner_headers, [('scope.mp3', payload)])
    hidden = client.get(f"/api/mcp/upload-sessions/{session['session_id']}", headers=other_headers)
    assert hidden.status_code == 404
    outside = _call(client, owner_headers, 'music_upload_prepare', {
        'source_id': 'mock', 'target_path': '/outside',
        'files': [{'name': 'x.mp3', 'size': len(payload), 'sha256': hashlib.sha256(payload).hexdigest()}],
    })
    assert outside['error'] == 'outside_scope'
    traversal = _call(client, owner_headers, 'music_upload_prepare', {
        'source_id': 'mock', 'target_path': '/../incoming',
        'files': [{'name': 'x.mp3', 'size': len(payload), 'sha256': hashlib.sha256(payload).hexdigest()}],
    })
    assert traversal['error'] == 'invalid_path'

    with app.app_context():
        row = db.session.get(AgentUploadSession, session['session_id'])
        staged = _temp_path(row.id, row.manifest['files'][0]['file_id'])
        with open(staged, 'wb') as output:
            output.write(b'partial')
        row.expires_at = datetime.utcnow() - timedelta(seconds=1)
        db.session.commit()
    expired = client.get(f"/api/mcp/upload-sessions/{session['session_id']}", headers=owner_headers)
    assert expired.status_code == 404
    assert not os.path.exists(staged)


def test_cancel_is_idempotent_and_removes_staged_bytes(app, client, owner_headers):
    payload = _audio()
    session = _prepare(client, owner_headers, [('cancel.mp3', payload)])
    assert _put(client, owner_headers, session, 0, payload).status_code == 200
    with app.app_context():
        row = db.session.get(AgentUploadSession, session['session_id'])
        staged = _temp_path(row.id, row.manifest['files'][0]['file_id'])
        assert os.path.isfile(staged)
    args = {'session_id': session['session_id'], 'source_id': 'mock', 'target_path': '/incoming'}
    cancelled = _call(client, owner_headers, 'music_upload_cancel', args)
    assert cancelled['state'] == 'cancelled'
    repeated = _call(client, owner_headers, 'music_upload_cancel', args)
    assert repeated['replayed'] is True
    assert not os.path.exists(staged)


def test_upload_rejects_bad_hash_content_and_unscoped_local_target(tmp_path, app, client, owner_headers):
    payload = _audio()
    session = _prepare(client, owner_headers, [('bad.mp3', payload)])
    wrong_hash = _audio(b'z')
    response = _put(client, owner_headers, session, 0, wrong_hash)
    assert response.status_code == 400
    assert response.get_json()['code'] == 'upload_checksum_mismatch'

    text_payload = b'NOT-AUDIO!!'
    assert len(text_payload) == len(payload)
    text_session = _prepare(client, owner_headers, [('bad-content.mp3', text_payload)])
    invalid_content = _put(client, owner_headers, text_session, 0, text_payload)
    assert invalid_content.status_code == 400
    assert invalid_content.get_json()['code'] == 'invalid_audio_content'

    local_root = tmp_path / 'local-root'
    outside = tmp_path / 'elsewhere' / 'music'
    local_root.mkdir()
    fake_local = SimpleNamespace(root_path=str(local_root), _resolve_path=lambda _path: str(outside))
    with pytest.raises(AgentError) as exc:
        _check_local_path(SimpleNamespace(type='local'), fake_local, '/incoming', 'escape.mp3')
    assert exc.value.code == 'unsafe_destination'


def test_tool_registration_and_revoked_credential(app, client, owner_headers):
    response = client.post('/mcp', headers={
        **owner_headers, 'Accept': 'application/json, text/event-stream',
    }, json={
        'jsonrpc': '2.0', 'id': 1, 'method': 'tools/list', 'params': {},
    })
    names = {tool['name'] for tool in response.get_json()['result']['tools']}
    assert {'music_upload_prepare', 'music_upload_commit', 'music_upload_cancel'} <= names
    with app.app_context():
        token = db.session.get(AgentToken, 'token-owner')
        token.revoked_at = datetime.utcnow()
        db.session.commit()
    response = client.get('/api/mcp/upload-sessions/not-a-session', headers=owner_headers)
    assert response.status_code == 401
