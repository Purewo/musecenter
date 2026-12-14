"""Endpoint security matrix.

Anchors the "anonymous fallback + decorator-on-sensitive" contract by
enumerating representative endpoints and asserting each one's expected
auth level. If a sensitive endpoint is silently relaxed (decorator dropped),
this suite fails immediately.
"""

import pytest

ANONYMOUS_OK = {
    ('GET', '/api/health'),
    ('GET', '/api/home/stats'),
    ('GET', '/api/playlists/'),
    ('GET', '/api/library/songs'),
    ('GET', '/api/library/status'),
    ('POST', '/api/auth/login'),
    ('POST', '/api/auth/register'),
    ('POST', '/api/auth/logout'),
}

REQUIRES_AUTH = {
    ('GET', '/api/auth/me'),
    ('POST', '/api/auth/change-password'),
    ('POST', '/api/playlists/'),
    ('POST', '/api/playlists/abc/tracks'),
    ('POST', '/api/playlists/actions/reorder'),
    ('POST', '/api/player/interactions/play'),
    ('POST', '/api/player/interactions/favorite'),
    ('GET', '/api/user/favorites'),
    ('GET', '/api/user/history'),
    ('POST', '/api/user/favorites/add'),
}

REQUIRES_ADMIN = {
    ('POST', '/api/library/actions/scan'),
    ('POST', '/api/library/songs/upload'),
    ('POST', '/api/storage/sources'),
    ('DELETE', '/api/storage/sources/test-id'),
    ('POST', '/api/storage/sources/test'),
    ('POST', '/api/storage/browse'),
    ('PATCH', '/api/library/songs/1/metadata'),
    ('POST', '/api/library/songs/metadata/batch'),
    ('POST', '/api/library/songs/1/cover'),
    ('DELETE', '/api/library/songs/1/cover'),
    ('POST', '/api/library/songs/1/lyrics'),
    ('DELETE', '/api/library/songs/1/lyrics'),
    ('POST', '/api/library/songs/1/metadata/rollback/1'),
    ('GET', '/api/admin/users'),
    ('PUT', '/api/admin/users/test-id/role'),
    ('PUT', '/api/admin/users/test-id/status'),
}


def _call(client, method, url, headers=None, json_body=None):
    if url == '/api/library/actions/scan':
        # Exercise the real role guard, then stop at parameter validation. This
        # permission matrix must not start a background scan that races the
        # next test's drop_all() on the shared in-memory database.
        json_body = {'filePath': '/auth-fixture.wav'}
    fn = {
        'GET': client.get,
        'POST': client.post,
        'PUT': client.put,
        'PATCH': client.patch,
        'DELETE': client.delete,
    }[method]
    kwargs = {'headers': headers or {}}
    if method in ('POST', 'PUT', 'PATCH') and json_body is not None:
        kwargs['json'] = json_body
    return fn(url, **kwargs)


@pytest.mark.parametrize('method,url', sorted(ANONYMOUS_OK))
def test_anonymous_allowed_endpoints_do_not_return_41001(client, method, url):
    resp = _call(client, method, url, json_body={})
    body = resp.get_json() or {}
    assert body.get('code') != 41001, f'{method} {url} should be reachable anonymously'


@pytest.mark.parametrize('method,url', sorted(REQUIRES_AUTH))
def test_protected_endpoints_reject_anonymous(client, method, url):
    resp = _call(client, method, url, json_body={})
    assert resp.status_code == 401, f'{method} {url} should require auth'
    assert resp.get_json()['code'] == 41001


@pytest.mark.parametrize('method,url', sorted(REQUIRES_AUTH))
def test_protected_endpoints_accept_user_token(client, auth_headers, method, url):
    resp = _call(client, method, url, headers=auth_headers, json_body={})
    body = resp.get_json() or {}
    assert body.get('code') != 41001, f'{method} {url} should accept a user token'


@pytest.mark.parametrize('method,url', sorted(REQUIRES_ADMIN))
def test_admin_endpoints_reject_anonymous(client, method, url):
    resp = _call(client, method, url, json_body={})
    assert resp.status_code == 401
    assert resp.get_json()['code'] == 41001


@pytest.mark.parametrize('method,url', sorted(REQUIRES_ADMIN))
def test_admin_endpoints_reject_normal_user(client, auth_headers, method, url):
    resp = _call(client, method, url, headers=auth_headers, json_body={})
    assert resp.status_code == 403
    assert resp.get_json()['code'] == 41003


@pytest.mark.parametrize('method,url', sorted(REQUIRES_ADMIN))
def test_admin_endpoints_accept_admin_token(client, admin_headers, method, url):
    resp = _call(client, method, url, headers=admin_headers, json_body={})
    body = resp.get_json() or {}
    assert body.get('code') != 41001
    assert body.get('code') != 41003
