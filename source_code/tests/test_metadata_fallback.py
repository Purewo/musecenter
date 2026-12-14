"""Filename fallback and upload contract, synthetic audio and memory-only storage."""
import io
import socket

import pytest
from mutagen.flac import FLAC

from app.models.media import MediaFile
from app.models.upload_history import UploadHistory
from app.services import library_uploads
from app.utils.metadata import parse_audio_metadata
from test_audio_format import synthetic_audio, fixture_source, install_scan_adapter


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError('network forbidden in metadata fallback tests')
    monkeypatch.setattr(socket.socket, 'connect', forbidden)
    monkeypatch.setattr(socket, 'create_connection', forbidden)
    monkeypatch.setattr(library_uploads.StorageEngine, 'get_adapter', forbidden)


@pytest.mark.parametrize(('filename', 'expected'), [
    ('song.flac', 'song'), ('song.MP3', 'song'),
    ('song.m4A', 'song'), ('song.WaV', 'song'),
    ('歌手 - 歌.名.FLAC', '歌手 - 歌.名'),
    ('song.flac.mp3', 'song.flac'), ('song.mp3.backup', 'song.mp3.backup'),
    ('song', 'song'), ('song.ogg', 'song.ogg'), ('.flac', '.flac'),
])
def test_missing_tags_strip_only_supported_last_suffix(filename, expected):
    result = parse_audio_metadata(synthetic_audio('flac'), filename)
    assert result['title'] == expected
    assert result['artist'] == 'Unknown Artist'  # no artist inference from hyphen
    assert result['album'] == 'Unknown Album'
    assert result['codec'] == 'flac'


def test_real_tags_preserved_verbatim_even_with_audio_suffix():
    data = io.BytesIO(synthetic_audio('flac'))
    audio = FLAC(data)
    audio['title'] = 'Actual.Title.FLAC'
    audio['artist'] = 'AC/DC'
    audio['album'] = 'Real.Album'
    data.seek(0)
    audio.save(data)
    result = parse_audio_metadata(data.getvalue(), 'Unrelated - filename.FLAC')
    assert (result['title'], result['artist'], result['album']) == (
        'Actual.Title.FLAC', 'AC/DC', 'Real.Album')


def test_parse_error_keeps_clean_fallback_and_unknown_codec():
    result = parse_audio_metadata(b'not audio', 'Track.Name.FLAC')
    assert result['title'] == 'Track.Name'
    assert result['codec'] == 'unknown'


def test_empty_bytes_keep_existing_empty_result_contract():
    assert parse_audio_metadata(b'', 'empty.flac') == {}


def test_upload_preserves_filename_path_format_and_success_history(
        db, client, admin_headers, monkeypatch):
    source = fixture_source(db)
    payload = synthetic_audio('flac')
    writes = []

    class MemoryAdapter:
        def write_file(self, path, content):
            writes.append((path, content))
            return True, 'memory fixture'

    monkeypatch.setattr(library_uploads.StorageEngine, 'get_adapter', lambda *args: MemoryAdapter())
    filename = 'Artist - Song.Name.FLAC'
    response = client.post('/api/library/songs/upload', data={
        'sourceId': source.id, 'path': '/fixture',
        'file': (io.BytesIO(payload), filename),
    }, headers=admin_headers)
    assert response.status_code == 200
    result = response.get_json()['data']
    media = MediaFile.query.filter_by(source_id=source.id).one()
    assert result['title'] == media.title == 'Artist - Song.Name'
    assert result['filename'] == media.file_name == filename
    assert result['filePath'] == media.file_path == '/fixture/' + filename
    assert media.file_size == len(payload)
    assert media.codec == 'flac'
    assert media.artist == result['artist'] == 'Unknown Artist'
    assert media.album == result['album'] == 'Unknown Album'
    assert writes == [('/fixture/' + filename, payload)]
    assert UploadHistory.query.filter_by(song_id=media.id).one().status == 'success'


def test_local_scan_still_retries_full_file_when_header_has_no_title(app, db, monkeypatch):
    from app.api import library
    from app.services import library_scanner
    # Patch the current scanner module; legacy helpers patch the API facade.
    monkeypatch.setattr(library_scanner, '_scan_state_dict', lambda: {'isScanning': True})
    monkeypatch.setattr(library_scanner, '_update_scan_state', lambda **kwargs: None)
    monkeypatch.setattr(library_scanner, '_bump_scan_counts', lambda **kwargs: None)
    monkeypatch.setattr(library_scanner, '_append_scan_error', lambda msg: pytest.fail(msg))
    source = fixture_source(db)
    header = synthetic_audio('flac')
    full = io.BytesIO(header)
    tagged = FLAC(full)
    tagged['title'] = 'Late real title'
    full.seek(0)
    tagged.save(full)
    adapter = install_scan_adapter(monkeypatch, header, 'flac', size=len(full.getvalue()))
    adapter.read_bytes.side_effect = [header, full.getvalue()]
    library.scan_single_source(app, source.id, {}, 'local', limit=1)
    assert adapter.read_bytes.call_count == 2
    assert MediaFile.query.filter_by(source_id=source.id).one().title == 'Late real title'
