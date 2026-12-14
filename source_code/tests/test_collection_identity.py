import pytest
from urllib.parse import quote
from app.models.media import MediaFile
from app.services.collection_identity import collection_id, decode_collection_id


def seed(db, artist, album, title='song'):
    row = MediaFile(source_id='fixture', file_path=f'/{artist}/{album}/{title}', artist=artist, album=album, title=title)
    db.session.add(row)
    db.session.commit()
    return row


@pytest.mark.parametrize('name', ['冷漠', 'AC/DC', 'A%_?# / B', 'Straße', '  Name  ', 'featured', 'by-id/v1.x'])
@pytest.mark.parametrize('kind', ['artist', 'album'])
def test_roundtrip(kind, name):
    key = collection_id(kind, name)
    assert decode_collection_id(key) == (kind, name.strip().casefold() if kind == 'artist' else name)
    assert '/' not in key


@pytest.mark.parametrize('bad', ['x', 'v1.', 'v1.W10', 'v1.%%%%', 'v1.WyJ4IiwieSJd'])
def test_bad(bad):
    with pytest.raises(ValueError):
        decode_collection_id(bad)


def test_collision_and_exact_members(client, db):
    a = seed(db, '冷漠', 'Other')
    b = seed(db, 'Other', '冷漠')
    seed(db, '冷漠然', 'Other2')
    c = seed(db, '冷漠 / 合作者; 冷漠', 'Other3')
    assert client.get('/api/albums/' + quote('冷漠')).status_code == 409
    for kind, expected in [('artist', {str(a.id), str(c.id)}), ('album', {str(b.id)})]:
        key = collection_id(kind, '冷漠')
        response = client.get('/api/albums/by-id/' + key).json
        assert {t['id'] for t in response['data']['tracks']} == expected
        assert response['data']['info']['collectionId'] == key


def test_casefold_special_and_legacy(client, db):
    a = seed(db, 'Straße; STRASSE; AC/DC', 'A/B%?#')
    seed(db, 'Strassel', 'Other')
    for name in ['STRASSE', 'AC/DC']:
        response = client.get('/api/albums/by-id/' + collection_id('artist', name)).json
        assert [t['id'] for t in response['data']['tracks']] == [str(a.id)]
        assert client.get('/api/albums/' + quote(name, safe='')).json['code'] == 20000
    assert client.get('/api/albums/by-id/' + collection_id('album', 'A/B%?#')).json['code'] == 20000
    assert client.get('/api/albums/by-id/bad').status_code == 400


def test_null_and_unknown(client, db):
    seed(db, None, None)
    seed(db, 'unknown artist', 'unknown album')
    assert client.get('/api/albums/featured').json['data']['list'] == []
    assert client.get('/api/albums/').json['data']['list'] == []
