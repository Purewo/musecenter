"""Format persistence contract; synthetic headers/PCM, no external storage.

M4A and FLAC are minimal metadata headers, not playback fixtures. They test
Mutagen identification rather than claiming an AAC/ALAC encoding or decoding.
"""
import io
import socket
import struct
import wave
from unittest.mock import Mock

import pytest

from app.services import library_scanner
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.utils.metadata import (
    audio_format_info, merge_audio_codec, parse_audio_metadata,
)


def synthetic_audio(kind):
    if kind == 'wav':
        data = io.BytesIO()
        with wave.open(data, 'wb') as stream:
            stream.setnchannels(1)
            stream.setsampwidth(2)
            stream.setframerate(8000)
            stream.writeframes(b'\0\0' * 16000)
        return data.getvalue()
    if kind == 'mp3':
        return (b'\xff\xfb\x90\x04' + b'\0' * 413) * 5
    if kind == 'flac':
        # STREAMINFO: block sizes, frame sizes, 44.1kHz/2ch/16bit/44100 samples.
        stream_info = (struct.pack('>HH', 4096, 4096) + b'\0' * 6
                       + ((44100 << 44) | (1 << 41) | (15 << 36) | 44100).to_bytes(8, 'big')
                       + b'\0' * 16)
        return b'fLaC\x80\x00\x00\x22' + stream_info
    if kind == 'm4a':
        def atom(name, data):
            return struct.pack('>I4s', len(data) + 8, name) + data
        mdhd = atom(b'mdhd', b'\0' * 12 + struct.pack('>II', 44100, 44100) + b'\0' * 4)
        hdlr = atom(b'hdlr', b'\0' * 8 + b'soun' + b'\0' * 12)
        return (atom(b'ftyp', b'M4A \0\0\0\0M4A ')
                + atom(b'moov', atom(b'trak', atom(b'mdia', mdhd + hdlr))))
    raise AssertionError(kind)


@pytest.fixture(autouse=True)
def no_external_storage(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError('network access forbidden in format tests')
    monkeypatch.setattr(socket.socket, 'connect', forbidden)
    monkeypatch.setattr(socket, 'create_connection', forbidden)
    monkeypatch.setattr(library_scanner.StorageEngine, 'get_adapter', forbidden)


@pytest.mark.parametrize('kind', ['flac', 'mp3', 'm4a', 'wav'])
def test_identifies_tagless_headers_without_relying_on_extension(kind):
    result = parse_audio_metadata(synthetic_audio(kind), 'misleading.mp3')
    assert result['codec'] == kind
    assert result['duration'] >= 0


def test_wave_technical_metadata_survives_missing_tags():
    result = parse_audio_metadata(synthetic_audio('wav'), 'plain.wav')
    assert result['duration'] == 2
    assert result['sampleRate'] == 8000
    assert result['bitsPerSample'] == 16
    assert result['channels'] == 1


@pytest.mark.parametrize('filename', ['unknown.bin', 'pretend.flac', 'pretend.mp3', 'pretend.m4a', 'pretend.wav'])
def test_invalid_bytes_do_not_become_verified_formats(filename):
    assert parse_audio_metadata(b'not audio', filename)['codec'] == 'unknown'


@pytest.mark.parametrize(('codec', 'filename', 'expected'), [
    (' flac ', 'wrong.mp3', ('FLAC', 'codec')),
    ('M4A', 'wrong.wav', ('M4A', 'codec')),
    ('wave', 'wrong.mp3', ('WAV', 'codec')),
    ('alac', 'wrong.m4a', ('ALAC', 'codec')),
    (None, 'historic.FLAC', ('FLAC', 'filename')),
    ('unknown', 'historic.m4a', ('M4A', 'filename')),
    ('', 'historic.wav', ('WAV', 'filename')),
    ('unknown', 'file.bin', (None, 'unknown')),
    (None, None, (None, 'unknown')),
    (None, '/api/player/stream?id=300', (None, 'unknown')),
    (None, '/api/player/stream?id=300.mp3', (None, 'unknown')),
    (None, 'https://storage.invalid/music.flac?sig=hidden', (None, 'unknown')),
    (None, 'song.mp3?sig=hidden', (None, 'unknown')),
    (None, 'song.flac#fragment', (None, 'unknown')),
    (None, '/folder/song.flac', (None, 'unknown')),
    (None, 'C:\\folder\\song.flac', (None, 'unknown')),
    ('/api/player/stream?id=300', 'file.bin', (None, 'unknown')),
    ('lossless', 'file.bin', (None, 'unknown')),
])
def test_display_contract(codec, filename, expected):
    assert audio_format_info(codec, filename) == expected


@pytest.mark.parametrize('bad', [None, '', 'unknown', 'UNKNOWN', 'lossless', '/api/player/stream?id=300'])
def test_unknown_parse_preserves_existing_format(bad):
    assert merge_audio_codec('FLAC', bad) == 'FLAC'
    assert merge_audio_codec(None, bad) is None


def fixture_source(db):
    source = StorageSource(id='format-fixture', name='Isolated fixture', type='local',
                           status='connected', config_json='{}')
    db.session.add(source)
    db.session.commit()
    return source


def install_scan_adapter(monkeypatch, payload, kind, size=None):
    adapter = Mock()
    adapter.connect.return_value = (True, 0, 'fixture')
    adapter.__enter__ = Mock(return_value=adapter)
    adapter.__exit__ = Mock(return_value=False)
    adapter.list_files.return_value = [dict(path='/fixture.' + kind, name='fixture.' + kind,
                                           type='file', size=len(payload) if size is None else size)]
    adapter.read_bytes.return_value = payload
    monkeypatch.setattr(library_scanner.StorageEngine, 'get_adapter', lambda *args: adapter)
    monkeypatch.setattr(library_scanner, '_scan_state_dict', lambda: {'isScanning': True})
    monkeypatch.setattr(library_scanner, '_update_scan_state', lambda **kwargs: None)
    monkeypatch.setattr(library_scanner, '_bump_scan_counts', lambda **kwargs: None)
    monkeypatch.setattr(library_scanner, '_append_scan_error', lambda msg: pytest.fail(msg))
    return adapter


@pytest.mark.parametrize('kind', ['flac', 'mp3', 'm4a', 'wav'])
def test_scan_persists_then_list_and_detail_return_format(app, db, client, auth_headers, monkeypatch, kind):
    source = fixture_source(db)
    adapter = install_scan_adapter(monkeypatch, synthetic_audio(kind), kind)
    library_scanner.scan_single_source(app, source.id, {}, 'local', limit=1)
    media = MediaFile.query.filter_by(source_id=source.id).one()
    assert media.codec == kind
    assert adapter.read_bytes.called
    for response, key in [(client.get('/api/library/songs', headers=auth_headers), 'list'),
                          (client.get(f'/api/library/songs/{media.id}', headers=auth_headers), None)]:
        assert response.status_code == 200
        data = response.get_json()['data']
        data = data[key][0] if key else data
        assert data['codec'] == kind
        assert data['audioFormat'] == kind.upper()
        assert data['audioFormatSource'] == 'codec'
        assert 'filePath' not in data and 'file_name' not in data


@pytest.mark.parametrize('old_codec', [None, '', 'unknown', 'UNKNOWN'])
def test_unchanged_size_missing_format_is_reparsed(app, db, monkeypatch, old_codec):
    source = fixture_source(db)
    payload = synthetic_audio('wav')
    media = MediaFile(source_id=source.id, file_path='/fixture.wav', file_name='fixture.wav',
                      file_size=len(payload), codec=old_codec, title='Edited title', artist='Edited artist',
                      album='Edited album', duration=99, cover_id='embedded-cover', manual_cover_id='manual-cover')
    db.session.add(media)
    db.session.commit()
    adapter = install_scan_adapter(monkeypatch, payload, 'wav')
    library_scanner.scan_single_source(app, source.id, {}, 'local', limit=1)
    db.session.expire_all()
    assert db.session.get(MediaFile, media.id).codec == 'wav'
    assert adapter.read_bytes.called
    assert (media.title, media.artist, media.album, media.duration) == ('Edited title', 'Edited artist', 'Edited album', 99)
    assert (media.cover_id, media.manual_cover_id) == ('embedded-cover', 'manual-cover')


def test_unchanged_unrecognized_audio_stays_unknown_and_is_not_permanently_skipped(app, db, monkeypatch):
    source = fixture_source(db)
    payload = b'not audio'
    media = MediaFile(source_id=source.id, file_path='/fixture.flac', file_name='fixture.flac',
                      file_size=len(payload), codec='unknown', title='Keep title')
    db.session.add(media)
    db.session.commit()
    adapter = install_scan_adapter(monkeypatch, payload, 'flac')
    for attempt in range(2):
        library_scanner.scan_single_source(app, source.id, {}, 'local', limit=1)
        assert media.codec == 'unknown'
        assert media.title == 'Keep title'
    assert adapter.read_bytes.call_count >= 2
    assert media.to_dict()['audioFormatSource'] == 'filename'


def test_unknown_new_scan_does_not_persist_filename_as_identified_codec(app, db, monkeypatch):
    source = fixture_source(db)
    install_scan_adapter(monkeypatch, b'not audio', 'flac')
    library_scanner.scan_single_source(app, source.id, {}, 'local', limit=1)
    media = MediaFile.query.filter_by(source_id=source.id).one()
    assert media.codec is None
    assert media.to_dict()['audioFormatSource'] == 'filename'


def test_unchanged_size_known_format_keeps_fast_path(app, db, monkeypatch):
    source = fixture_source(db)
    payload = synthetic_audio('wav')
    media = MediaFile(source_id=source.id, file_path='/fixture.wav', file_name='fixture.wav',
                      file_size=len(payload), codec='wav', title='Preserved title')
    db.session.add(media)
    db.session.commit()
    adapter = install_scan_adapter(monkeypatch, payload, 'wav')
    library_scanner.scan_single_source(app, source.id, {}, 'local', limit=1)
    assert not adapter.read_bytes.called
    assert media.title == 'Preserved title'


def test_changed_size_bad_parse_does_not_erase_scan_format(app, db, monkeypatch):
    source = fixture_source(db)
    media = MediaFile(source_id=source.id, file_path='/fixture.flac', file_name='fixture.flac',
                      file_size=100, codec='flac', manual_cover_id='keep-cover')
    db.session.add(media)
    db.session.commit()
    install_scan_adapter(monkeypatch, b'not audio', 'flac')
    library_scanner.scan_single_source(app, source.id, {}, 'local', limit=1)
    db.session.expire_all()
    assert media.codec == 'flac'
    assert media.manual_cover_id == 'keep-cover'


@pytest.mark.parametrize('kind', ['flac', 'mp3', 'm4a', 'wav'])
def test_upload_uses_same_identification_and_persistence(db, client, admin_headers, monkeypatch, kind):
    source = fixture_source(db)
    adapter = Mock()
    adapter.write_file.return_value = (True, 'fixture')
    monkeypatch.setattr(library_scanner.StorageEngine, 'get_adapter', lambda *args: adapter)
    response = client.post('/api/library/songs/upload', data={
        'sourceId': source.id, 'path': '/',
        'file': (io.BytesIO(synthetic_audio(kind)), 'fixture.' + kind),
    }, headers=admin_headers)
    assert response.status_code == 200
    media = MediaFile.query.filter_by(source_id=source.id).one()
    assert media.codec == kind
    assert media.to_dict()['audioFormat'] == kind.upper()
    assert adapter.write_file.call_count == 1


def test_upload_unknown_does_not_erase_existing_codec(db, client, admin_headers, monkeypatch):
    source = fixture_source(db)
    media = MediaFile(source_id=source.id, file_path='/fixture.flac', file_name='fixture.flac', codec='flac')
    db.session.add(media)
    db.session.commit()
    adapter = Mock()
    adapter.write_file.return_value = (True, 'fixture')
    monkeypatch.setattr(library_scanner.StorageEngine, 'get_adapter', lambda *args: adapter)
    response = client.post('/api/library/songs/upload', data={
        'sourceId': source.id, 'path': '/', 'file': (io.BytesIO(b'not audio'), 'fixture.flac'),
    }, headers=admin_headers)
    assert response.status_code == 200
    db.session.expire_all()
    assert media.codec == 'flac'


def test_historical_details_use_stored_name_only_without_io(db, client, auth_headers):
    source = fixture_source(db)
    media = MediaFile(source_id=source.id, file_path='/private/folder/song.flac', file_name='song.FLAC',
                      codec='unknown', file_size=123456, bitrate=999, mime_type='audio/mpeg')
    db.session.add(media)
    db.session.commit()
    response = client.get(f'/api/library/songs/{media.id}', headers=auth_headers)
    data = response.get_json()['data']
    assert data['audioFormat'] == 'FLAC'
    assert data['audioFormatSource'] == 'filename'
    assert media.codec == 'unknown'  # read-only compatibility, no backfill
    media.file_name = 'unknown'
    assert media.to_dict()['audioFormat'] is None  # path/size/MIME not consulted
