"""Tests for user profile nickname & avatar upload + song share avatar integration."""
import io
from pathlib import Path

from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource

# Minimal valid 1x1 PNG bytes
TINY_PNG = (
    b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01'
    b'\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0'
    b'\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82'
)


def test_update_nickname_and_upload_avatar_flows_into_share(client, auth_headers, default_user, app):
    # 1. Update nickname
    res = client.put('/api/user/profile', json={'nickname': '云端乐评人'}, headers=auth_headers)
    assert res.status_code == 200
    body = res.get_json()['data']
    assert body['nickname'] == '云端乐评人'
    assert body['user']['nickname'] == '云端乐评人'
    assert 'username' not in body

    # Reject empty / overly long nickname
    assert client.put('/api/user/profile', json={'nickname': '   '}, headers=auth_headers).status_code == 400
    assert client.put('/api/user/profile', json={'nickname': 'a' * 33}, headers=auth_headers).status_code == 400

    # 2. Upload avatar
    res = client.post(
        '/api/user/avatar',
        data={'file': (io.BytesIO(TINY_PNG), 'me.png')},
        content_type='multipart/form-data',
        headers=auth_headers,
    )
    assert res.status_code == 200
    avatar_url = res.get_json()['data']['avatarUrl']
    assert avatar_url.startswith('/api/user/avatars/u_')

    # 3. Avatar is publicly readable via /api/user/avatars/<filename>
    img_res = client.get(avatar_url)
    assert img_res.status_code == 200
    assert len(img_res.data) > 0

    # 4. /api/auth/me reflects updated nickname & avatarUrl
    me = client.get('/api/auth/me', headers=auth_headers).get_json()['data']['user']
    assert me['nickname'] == '云端乐评人'
    assert me['avatarUrl'] == avatar_url

    # 5. Song share immediately serves the updated nickname & avatar via /api/shares/<token>/avatar
    src = StorageSource(id='src-prof', name='Local', type='local', status='connected', config_json='{}')
    db.session.add(src)
    song = MediaFile(source_id='src-prof', file_path='/music/demo.flac', title='Demo', artist='Artist', duration=120)
    db.session.add(song)
    db.session.commit()

    created = client.post('/api/shares', json={'songId': str(song.id)}, headers=auth_headers)
    assert created.status_code == 200
    share_data = created.get_json()['data']
    assert share_data['sharer']['nickname'] == '云端乐评人'
    assert share_data['sharer']['avatarUrl'] == f"/api/shares/{share_data['shareToken']}/avatar"
    share_avatar_res = client.get(share_data['sharer']['avatarUrl'])
    assert share_avatar_res.status_code == 200

    # 6. Reject non-image uploads & path traversal
    bad = client.post(
        '/api/user/avatar',
        data={'file': (io.BytesIO(b'not an image'), 'hack.png')},
        content_type='multipart/form-data',
        headers=auth_headers,
    )
    assert bad.status_code == 400
    assert client.get('/api/user/avatars/..%2F..%2Fetc%2Fpasswd').status_code in (400, 404, 405)
    assert client.get('/api/user/avatars/..secret.png').status_code == 404
    assert client.get('/api/user/avatars/missing.png').status_code == 404

    # Cleanup uploaded avatar file created under test static folder
    fname = avatar_url.rsplit('/', 1)[-1]
    p = Path(app.static_folder) / 'avatars' / fname
    if p.exists():
        p.unlink()
