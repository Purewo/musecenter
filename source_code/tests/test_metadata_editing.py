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


@pytest.mark.parametrize('genre,year,track_number', [
    ('Old Genre', '2020', 1),
    (None, None, None),
    ('', '', 0),
])
def test_song_detail_returns_editable_metadata(client, media_id, genre, year, track_number):
    media = db.session.get(MediaFile, media_id)
    media.genre = genre
    media.year = year
    media.track_number = track_number
    db.session.commit()

    resp = client.get(f'/api/library/songs/{media_id}')

    assert resp.status_code == 200
    data = resp.get_json()['data']
    assert data['genre'] == genre
    assert data['year'] == year
    assert data['trackNumber'] == track_number


def test_title_edit_preserves_other_metadata_in_detail(client, media_id, admin_headers):
    resp = client.patch(
        ENDPOINT.format(media_id),
        json={'mode': 'db_only', 'patch': {'title': 'New Title'}},
        headers=admin_headers,
    )
    assert resp.status_code == 200

    data = client.get(f'/api/library/songs/{media_id}').get_json()['data']
    assert data['title'] == 'New Title'
    assert data['genre'] == 'Old Genre'
    assert data['year'] == '2020'
    assert data['trackNumber'] == 1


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
            'genre': 'Pop',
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

    data = client.get(f'/api/library/songs/{media_id}').get_json()['data']
    assert data['genre'] == 'Pop'
    assert data['year'] == '2024'
    assert data['trackNumber'] == 8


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


def test_batch_audit_and_rollback_use_shared_service(client, media_id, admin_headers):
    from app.models.metadata_audit import MetadataEditAudit
    from app.services import library_metadata
    from app.api import library
    assert library._apply_metadata_patch is library_metadata._apply_metadata_patch
    response = client.post('/api/library/songs/metadata/batch', headers=admin_headers,
                           json={'ids': [media_id, 999999], 'patch': {'title': 'Batch'}})
    assert response.status_code == 200
    assert response.json['data']['updatedCount'] == response.json['data']['skippedCount'] == 1
    audit = MetadataEditAudit.query.filter_by(song_id=media_id).one()
    assert audit.changes['title'] == {'from': 'Old Title', 'to': 'Batch'}
    rollback = client.post(f'/api/library/songs/{media_id}/metadata/rollback/{audit.id}', headers=admin_headers)
    assert rollback.status_code == 200
    assert db.session.get(MediaFile, media_id).title == 'Old Title'
    assert MetadataEditAudit.query.count() == 2


def test_validation_rollback_leaves_no_partial_patch(client, media_id, admin_headers):
    from app.models.metadata_audit import MetadataEditAudit
    response = client.patch(ENDPOINT.format(media_id), headers=admin_headers,
                            json={'patch': {'title': 'Temporary', 'year': 'invalid'}})
    assert response.status_code == 400
    assert db.session.get(MediaFile, media_id).title == 'Old Title'
    assert MetadataEditAudit.query.count() == 0
