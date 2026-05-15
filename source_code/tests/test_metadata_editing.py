"""Library metadata-editing API tests (pytest + JWT-aware)."""

import pytest

from app.extensions import db
from app.models.media import MediaFile

ENDPOINT = '/api/library/songs/{}/metadata'


@pytest.fixture
def media_id(default_user, admin_user):
    media = MediaFile(
        source_id='src-1',
        file_path='/music/test-song.mp3',
        file_name='test-song.mp3',
        title='Old Title',
        artist='Old Artist',
        album='Old Album',
        year='2020',
        genre='Old Genre',
        track_number=1,
    )
    db.session.add(media)
    db.session.commit()
    return media.id


def test_normal_user_can_edit_basic_fields(client, media_id, auth_headers):
    """Normal users are now blocked from editing metadata (admin-only)."""
    resp = client.patch(
        ENDPOINT.format(media_id),
        json={'mode': 'db_only', 'patch': {
            'title': 'New Title',
            'artist': 'New Artist',
            'genre': 'Pop',
        }},
        headers=auth_headers,
    )
    assert resp.status_code == 403
    assert resp.get_json()['code'] == 41003


def test_normal_user_cannot_edit_restricted_fields(client, media_id, auth_headers):
    resp = client.patch(
        ENDPOINT.format(media_id),
        json={'mode': 'db_only', 'patch': {'year': '2024'}},
        headers=auth_headers,
    )
    assert resp.status_code == 403
    assert resp.get_json()['code'] == 41003


def test_admin_can_edit_restricted_fields(client, media_id, admin_headers):
    resp = client.patch(
        ENDPOINT.format(media_id),
        json={'mode': 'db_only', 'patch': {
            'year': '2024',
            'trackNumber': 8,
        }},
        headers=admin_headers,
    )
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['code'] == 20000
    assert body['data']['changed']['year']['to'] == '2024'
    assert body['data']['changed']['trackNumber']['to'] == 8


def test_invalid_year_rejected(client, media_id, admin_headers):
    resp = client.patch(
        ENDPOINT.format(media_id),
        json={'mode': 'db_only', 'patch': {'year': '20ab'}},
        headers=admin_headers,
    )
    assert resp.status_code == 400
    assert resp.get_json()['code'] == 40001


def test_invalid_track_number_rejected(client, media_id, admin_headers):
    resp = client.patch(
        ENDPOINT.format(media_id),
        json={'mode': 'db_only', 'patch': {'trackNumber': -1}},
        headers=admin_headers,
    )
    assert resp.status_code == 400
    assert resp.get_json()['code'] == 40001


def test_unknown_field_rejected(client, media_id, admin_headers):
    resp = client.patch(
        ENDPOINT.format(media_id),
        json={'mode': 'db_only', 'patch': {'foo': 'bar'}},
        headers=admin_headers,
    )
    assert resp.status_code == 400
    assert resp.get_json()['code'] == 40001


def test_anonymous_request_is_rejected(client, media_id):
    resp = client.patch(
        ENDPOINT.format(media_id),
        json={'mode': 'db_only', 'patch': {'title': 'X'}},
    )
    assert resp.status_code == 401
    assert resp.get_json()['code'] == 41001
