"""Collection list/detail artwork through real Flask and image routes; no browser."""
import base64
import io
import socket
from urllib.parse import quote

import pytest
from PIL import Image

from app.models.media import MediaFile
from app.services.song_cover_service import persist_asset
from app.utils.cache import save_cover_to_cache


@pytest.fixture
def images(app, tmp_path, monkeypatch, db):
    monkeypatch.setitem(app.config, 'CACHE_DIR', str(tmp_path / 'cache'))
    monkeypatch.setattr(socket.socket, 'connect',
                        lambda *a, **kw: pytest.fail('collection lookup must not use network'))
    result = []
    for color in ('red', 'green', 'blue'):
        buf = io.BytesIO()
        Image.new('RGB', (3, 3), color).save(buf, 'PNG')
        result.append(persist_asset(buf.getvalue(), 'image/png').id)
    db.session.commit()
    return sorted(result)


def seed(db, covers):
    rows = []
    for i, cover in enumerate(covers):
        rows.append(MediaFile(source_id='test-source', file_path=f'/fixture/{i}.mp3',
                              title=f'{i:02d} song', artist='冷漠', album='Fixture Album',
                              track_number=i + 1, **cover))
    db.session.add_all(rows)
    db.session.commit()
    return rows


def read_collection(client, kind, headers=None):
    name = '冷漠' if kind == 'artist' else 'Fixture Album'
    listing = client.get('/api/albums/featured' if kind == 'artist' else '/api/albums/',
                         headers=headers)
    detail = client.get('/api/albums/' + quote(name), headers=headers)
    assert listing.status_code == detail.status_code == 200
    assert listing.json['code'] == detail.json['code'] == 20000
    item = next(x for x in listing.json['data']['list'] if x['id'] == name)
    data = detail.json['data']
    typed = client.get('/api/albums/by-id/' + item['collectionId'], headers=headers)
    assert typed.json['data'] == data
    assert item['collectionId'] == data['info']['collectionId']
    assert item['coverUrl'] == data['info']['coverUrl']
    return item, data


@pytest.mark.parametrize('kind', ['album', 'artist'])
@pytest.mark.parametrize('scenario', [
    'later', 'multiple', 'none', 'cleared', 'all_cleared', 'manual', 'original',
    'missing', 'all_missing', 'legacy_cache',
])
def test_collection_cover_contract(client, db, images, kind, scenario):
    low, middle, high = images
    expected = low
    covers = [{}, {'cover_id': low}]
    if scenario == 'multiple':
        covers = [{'cover_id': low}, {'cover_id': high}, {'cover_id': middle}]
        expected = high
    elif scenario == 'none':
        covers, expected = [{}, {}], None
    elif scenario in ('cleared', 'all_cleared'):
        covers = [{'cover_id': high, 'manual_cover_id': middle,
                   'original_cover_asset_id': low, 'cover_mode': 'cleared'},
                  {'cover_id': low} if scenario == 'cleared' else {}]
        expected = low if scenario == 'cleared' else None
    elif scenario == 'manual':
        covers = [{}, {'cover_id': high, 'manual_cover_id': low}]
    elif scenario == 'original':
        covers = [{}, {'original_cover_asset_id': low, 'cover_mode': 'original'}]
    elif scenario in ('missing', 'all_missing'):
        covers = [{'cover_id': 'f' * 64},
                  {'cover_id': low} if scenario == 'missing' else {}]
        expected = low if scenario == 'missing' else None
    elif scenario == 'legacy_cache':
        raw = io.BytesIO()
        Image.new('RGB', (2, 2), 'purple').save(raw, 'PNG')
        expected = save_cover_to_cache('data:image/png;base64,' +
                                      base64.b64encode(raw.getvalue()).decode(),
                                      source='embedded', entity='songs')
        covers = [{}, {'cover_id': expected}]
    rows = seed(db, covers)
    item, data = read_collection(client, kind)
    assert item['coverUrl'] == (f'/api/library/covers/{expected}' if expected else None)
    assert [t['id'] for t in data['tracks']] == [str(r.id) for r in rows]
    if scenario in ('later', 'cleared', 'all_cleared'):
        assert data['tracks'][0]['coverUrl'] is None
    if expected:
        response = client.get(item['coverUrl'])
        assert response.status_code == 200
        assert response.mimetype.startswith('image/')
        Image.open(io.BytesIO(response.data)).verify()


@pytest.mark.parametrize('kind', ['album', 'artist'])
def test_choice_stable_across_track_order_and_requests(client, db, images, kind):
    rows = seed(db, [{'cover_id': images[2]}, {'cover_id': images[0]}])
    first, _ = read_collection(client, kind)
    rows[0].title, rows[1].title = 'Z song', 'A song'
    rows[0].track_number, rows[1].track_number = 2, 1
    db.session.commit()
    second, data = read_collection(client, kind)
    assert first['coverUrl'] == second['coverUrl'] == f'/api/library/covers/{images[2]}'
    assert data['tracks'][0]['id'] == str(rows[1].id)


def test_cover_choice_has_no_account_side_effects(client, db, images, auth_headers,
                                                admin_headers):
    from app.models.playlist import Playlist
    from app.models.user import User
    seed(db, [{}, {'cover_id': images[0]}])
    before_users = User.query.count()
    before_playlists = Playlist.query.count()
    ordinary, _ = read_collection(client, 'artist', auth_headers)
    admin, _ = read_collection(client, 'artist', admin_headers)
    assert ordinary['coverUrl'] == admin['coverUrl']
    assert User.query.count() == before_users
    assert Playlist.query.count() == before_playlists


def test_missing_collection_preserves_contract(client):
    response = client.get('/api/albums/no-such-collection')
    assert response.json['code'] == 404
