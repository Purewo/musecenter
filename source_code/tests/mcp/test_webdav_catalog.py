import base64
import io
import json

import pytest
from PIL import Image

from app.extensions import db
from app.models.agent import AgentAudit, AgentToken
from app.models.media import MediaFile
from app.models.playlist import Playlist, PlaylistTrack
from app.models.storage import StorageSource
from app.models.user import Favorite
from test_protocol import call, mint, value

DAV_SCOPE = [{'source_id': 'dav', 'path': '/music'}]


@pytest.fixture
def dav_catalog(app):
    db.session.add_all([
        StorageSource(id='dav', name='Synthetic WebDAV', type='webdav', config_json=json.dumps({
            'host': 'vault.invalid', 'port': 8443, 'root': '/service-root',
            'username': 'fixture-login', 'password': 'fixture-secret',
        })),
        StorageSource(id='dav2', name='Second source', type='webdav',
                      config_json='{"host":"second.invalid"}'),
    ])
    tracks = [
        (10, 'dav', 'webdav://vault.invalid.unconfigured.invalid/music/external.mp3'),
        (11, 'dav', 'webdav://fixture-login:fixture-secret@vault.invalid/music/auth.mp3'),
        (12, 'dav', 'webdav://vault.invalid/music/../escape.mp3'),
        (13, 'dav', 'webdav://vault.invalid/music/%2e%2e/encoded.mp3'),
        (14, 'dav', 'webdav://vault.invalid/music/query.mp3?token=fixture-secret'),
        (15, 'dangling', 'webdav://vault.invalid/music/deleted.mp3'),
        (16, 'mock', 'webdav://vault.invalid/music/local.mp3'),
        (17, 'dav', 'https://vault.invalid:8443/music/http.mp3'),
        (18, 'dav', 'webdav://second.invalid/music/wrong-source.mp3'),
        (21, 'dav', 'webdav://vault.invalid/music/春 日.flac'),
        (22, 'dav', 'webdav://vault.invalid/musical/sibling.mp3'),
        (23, 'dav2', 'webdav://second.invalid/music/second.mp3'),
    ]
    db.session.add_all(MediaFile(id=i, source_id=source, file_path=uri, file_name=f'{i}.flac',
                                 title=f'DAV {i}', artist=f'Artist {i}', album=f'Album {i}')
                       for i, source, uri in tracks)
    db.session.add_all([
        Playlist(id='owner-list', user_id='admin', name='Owner'),
        Playlist(id='other-list', user_id='other', name='Other'),
        PlaylistTrack(playlist_id='owner-list', song_id=21),
        PlaylistTrack(playlist_id='owner-list', song_id=11),
        PlaylistTrack(playlist_id='other-list', song_id=21),
        Favorite(user_id='admin', song_id=21),
        Favorite(user_id='admin', song_id=14),
        Favorite(user_id='other', song_id=23),
    ])
    db.session.commit()


def read(client, secret, tool, **args):
    result = value(call(client, secret, tool, args))
    serialized = json.dumps(result)
    for private in ('webdav://', 'vault.invalid', 'second.invalid', 'fixture-secret',
                    'fixture-login', 'service-root'):
        assert private not in serialized
    return result


def test_upgraded_original_token_search_browse_and_details(app, client, owner, dav_catalog):
    secret, token_id = mint(client, owner, scopes=[])
    db.session.get(AgentToken, token_id).library_scope_mode = None
    db.session.commit()
    search = {'query': 'DAV', 'source_id': 'dav', 'folder': '/music', 'limit': 1}
    assert read(client, secret, 'library_search', **search)['items'] == []
    upgraded = app.test_cli_runner().invoke(args=['mcp-legacy-library-scope', '--user-id',
        'admin', '--token-id', token_id])
    assert upgraded.exit_code == 0, upgraded.exception
    assert [song['id'] for song in read(client, secret, 'library_search', **search)['items']] == ['21']
    assert [song['id'] for song in read(client, secret, 'library_search', query='DAV')['items']] == [
        '21', '22', '23']
    assert read(client, secret, 'song_get', song_id='21')['id'] == '21'
    assert read(client, secret, 'lyrics_read', song_id='21')['missing']
    assert call(client, secret, 'song_get', {'song_id': '12'})['isError']
    assert read(client, secret, 'library_browse', kind='artists')['items'] == [
        'Artist 21', 'Artist 22', 'Artist 23']
    assert read(client, secret, 'library_browse', kind='albums')['items'] == [
        'Album 21', 'Album 22', 'Album 23']
    assert [item for item in read(client, secret, 'library_browse', kind='folders')['items']
            if item['source_id'].startswith('dav')] == [
        {'source_id': 'dav', 'path': '/music'},
        {'source_id': 'dav', 'path': '/musical'},
        {'source_id': 'dav2', 'path': '/music'},
    ]


def test_webdav_read_restriction_and_personal_collections(client, owner, other, dav_catalog):
    scopes = [{'source_id': 'dav', 'path': '/music'}]
    permissions = ['library.read', 'playlists.read', 'favorites.read']
    secret, _ = mint(client, owner, permissions, scopes=scopes)
    assert [s['id'] for s in read(client, secret, 'library_search')['items']] == ['21']
    assert read(client, secret, 'library_browse', kind='folders')['items'] == scopes
    assert call(client, secret, 'song_get', {'song_id': '22'})['isError']
    assert call(client, secret, 'song_get', {'song_id': '23'})['isError']
    playlist = read(client, secret, 'playlists', action='get', playlist_id='owner-list')
    assert [song['id'] for song in playlist['songs']] == ['21']
    assert call(client, secret, 'playlists', {'action': 'get', 'playlist_id': 'other-list'})['isError']
    assert [s['id'] for s in read(client, secret, 'favorites', action='list')['items']] == ['21']
    other_secret, _ = mint(client, other, permissions, scopes=[])
    assert [s['id'] for s in read(client, other_secret, 'favorites', action='list')['items']] == ['23']
    assert call(client, other_secret, 'playlists', {'action': 'get', 'playlist_id': 'owner-list'})['isError']


@pytest.mark.parametrize('legacy', [False, True])
def test_empty_scope_does_not_authorize_writes(app, client, owner, dav_catalog, legacy):
    from app.mcp.tools import register_upload_tool

    register_upload_tool(app, 'music_upload_catalog_probe', {}, [], lambda ctx, args: {})
    permissions = ['library.read', 'metadata.write', 'lyrics.fill', 'cover.fill',
                   'favorites.read', 'favorites.write', 'playlists.read', 'playlists.write', 'music.upload']
    secret, token_id = mint(client, owner, permissions, scopes=[])
    if legacy:
        db.session.get(AgentToken, token_id).library_scope_mode = None
        db.session.commit()
        assert call(client, secret, 'song_get', {'song_id': '21'})['isError']
    else:
        assert read(client, secret, 'song_get', song_id='21')['id'] == '21'
    edit = {'song_id': '21', 'expected_version': 1, 'patch': {'title': 'write attempt'}}
    assert call(client, secret, 'metadata_edit', edit)['isError']
    assert call(client, secret, 'lyrics_fill', {
        'song_id': '21', 'expected_version': 1, 'text': 'write attempt'})['isError']
    assert call(client, secret, 'cover_fill', {
        'song_id': '21', 'expected_version': 1, 'base64': 'AA=='})['isError']
    assert call(client, secret, 'favorites', {'action': 'remove', 'song_ids': ['21']})['isError']
    assert call(client, secret, 'playlists', {
        'action': 'remove', 'playlist_id': 'owner-list', 'song_ids': ['21']})['isError']
    assert call(client, secret, 'music_upload_catalog_probe', {
        'source_id': 'dav', 'target_path': 'webdav://vault.invalid/music/dest'})['isError']
    assert call(client, secret, 'music_upload_catalog_probe', {
        'source_id': 'dav', 'target_path': '/music/dest'})['isError']
    assert db.session.get(MediaFile, 21).title == 'DAV 21'


def error_code(client, secret, tool, **args):
    result = call(client, secret, tool, args)
    assert result['isError'], result
    return result['content'][0]['text']


def test_explicitly_scoped_webdav_asset_writes_and_readback(client, owner, dav_catalog):
    permissions = ['library.read', 'metadata.write', 'lyrics.read', 'lyrics.fill',
                   'lyrics.replace', 'cover.read', 'cover.fill', 'cover.replace']
    secret, token_id = mint(client, owner, permissions, scopes=DAV_SCOPE)
    edit = {'song_id': '21', 'expected_version': 1, 'patch': {'title': 'Updated song'}}
    assert read(client, secret, 'song_get', song_id='21')['title'] == 'DAV 21'
    updated = read(client, secret, 'metadata_edit', **edit)
    assert updated['song']['title'] == read(client, secret, 'song_get', song_id='21')['title'] == 'Updated song'
    assert error_code(client, secret, 'metadata_edit', **edit) == 'version_conflict'

    for song_id in ('10', '11', '12', '13', '14', '18', '22', '23', '999'):
        assert error_code(client, secret, 'metadata_edit', **dict(edit, song_id=song_id)) == 'song_not_found'
    read_only, _ = mint(client, owner, ['library.read'], scopes=DAV_SCOPE)
    assert error_code(client, read_only, 'metadata_edit', **edit) == 'permission_denied'
    for outside_id in ('9223372036854775808', '9' * 100):
        assert error_code(client, secret, 'metadata_edit', **dict(edit, song_id=outside_id)) == 'song_not_found'

    lyric = '[00:01.00]Synthetic'
    assert read(client, secret, 'lyrics_fill', song_id='21', expected_version=2, text=lyric)['version'] == 3
    assert read(client, secret, 'lyrics_read', song_id='21')['text'] == lyric
    assert error_code(client, secret, 'lyrics_fill', song_id='21', expected_version=3,
                      text='second fill') == 'already_present'
    assert read(client, secret, 'lyrics_replace', song_id='21', expected_version=3, text='replacement')['version'] == 4
    assert read(client, secret, 'lyrics_read', song_id='21')['text'] == 'replacement'

    image = io.BytesIO()
    Image.new('RGB', (2, 2), 'blue').save(image, format='PNG')
    cover = {'song_id': '21', 'expected_version': 4, 'base64': base64.b64encode(image.getvalue()).decode()}
    assert read(client, secret, 'cover_fill', **cover)['version'] == 5
    assert read(client, secret, 'cover_read', song_id='21')['base64'] == cover['base64']
    assert error_code(client, secret, 'cover_replace', **cover) == 'version_conflict'
    replacement = io.BytesIO()
    Image.new('RGB', (2, 2), 'red').save(replacement, format='PNG')
    replacement_cover = base64.b64encode(replacement.getvalue()).decode()
    assert read(client, secret, 'cover_replace', song_id='21', expected_version=5,
                base64=replacement_cover)['version'] == 6
    assert read(client, secret, 'cover_read', song_id='21')['base64'] == replacement_cover
    audits = {(row.operation, row.outcome) for row in AgentAudit.query.filter_by(token_id=token_id)}
    assert {('metadata_edit', 'success'), ('metadata_edit', 'version_conflict'),
            ('metadata_edit', 'song_not_found'), ('lyrics_fill', 'success'),
            ('cover_fill', 'success')} <= audits


def test_scoped_webdav_personal_writes_are_atomic_and_owner_only(client, owner, other, dav_catalog):
    permissions = ['playlists.read', 'playlists.write', 'favorites.read', 'favorites.write']
    secret, _ = mint(client, other, permissions, scopes=DAV_SCOPE)
    assert error_code(client, secret, 'playlists', action='remove', playlist_id='owner-list',
                      song_ids=['21']) == 'playlist_not_found'
    assert error_code(client, secret, 'favorites', action='add', song_ids=['21', '22']) == 'song_not_found'
    assert read(client, secret, 'favorites', action='list')['items'] == []
    assert read(client, secret, 'favorites', action='add', song_ids=['21'])['count'] == 1
    assert [song['id'] for song in read(client, secret, 'favorites', action='list')['items']] == ['21']
    assert read(client, secret, 'favorites', action='remove', song_ids=['21'])['count'] == 1
    assert read(client, secret, 'playlists', action='reorder', playlist_id='other-list', song_ids=['21'])
    result = read(client, secret, 'playlists', action='remove', playlist_id='other-list', song_ids=['21'])
    assert result['songs'] == [] and result['trackCount'] == 0
    owner_secret, _ = mint(client, owner, permissions, scopes=DAV_SCOPE)
    assert [song['id'] for song in read(client, owner_secret, 'favorites', action='list')['items']] == ['21']


def test_catalog_pagination_advances_by_visible_rows(client, owner, dav_catalog):
    db.session.add_all([
        MediaFile(id=24, source_id='dav', file_path='webdav://vault.invalid/music/z.flac',
                  file_name='z.flac', title='DAV 24', artist='Artist 21', album='Album 21'),
        MediaFile(id=25, source_id='dav', file_path='webdav://vault.invalid/music/live/live.flac',
                  file_name='live.flac', title='Other', artist='Artist 21', album='Album 21'),
    ])
    db.session.commit()
    secret, _ = mint(client, owner, scopes=DAV_SCOPE)
    first = read(client, secret, 'library_search', query='DAV', limit=1)
    assert [s['id'] for s in first['items']] == ['21']
    assert first['has_more'] and first['next_offset'] == 1
    last = read(client, secret, 'library_search', query='DAV', limit=1, offset=first['next_offset'])
    assert [s['id'] for s in last['items']] == ['24']
    assert not last['has_more'] and last['next_offset'] is None
    folders = read(client, secret, 'library_browse', kind='folders', limit=2)
    assert folders['items'] == DAV_SCOPE and folders['pagination_unit'] == 'songs'
    assert folders['has_more'] and folders['next_offset'] == 2
    last_folders = read(client, secret, 'library_browse', kind='folders',
                        limit=2, offset=folders['next_offset'])
    assert last_folders['items'] == [{'source_id': 'dav', 'path': '/music/live'}]
    assert not last_folders['has_more'] and last_folders['next_offset'] is None
    artists = read(client, secret, 'library_browse', kind='artists', limit=1)
    assert artists['items'] == ['Artist 21'] and not artists['has_more']
    for params in ({'offset': -1}, {'offset': 2**63}, {'limit': 0}, {'limit': 101}):
        assert error_code(client, secret, 'library_search', **params) == 'invalid_pagination'
    empty = read(client, secret, 'library_browse', kind='albums', offset=2**63 - 1)
    assert empty['items'] == [] and empty['next_offset'] is None
