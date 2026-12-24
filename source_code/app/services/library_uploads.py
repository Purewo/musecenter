"""Song upload orchestration, preserving per-file commits and failure history."""

import hashlib
import os
from flask import request
from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.upload_history import UploadHistory
from app.services.storage_engine import StorageEngine
from app.utils.metadata import parse_audio_metadata, merge_audio_codec
from app.utils.cache import save_cover_to_cache
from app.services.song_cover_service import remember_embedded
from app.utils.common import api_response, api_error, BizCode


ALLOWED_AUDIO_EXTENSIONS = {'.mp3', '.flac', '.m4a', '.wav'}
WRITABLE_SOURCE_TYPES = {'local', 'webdav'}


def _same_existing_upload(adapter, source, storage_path, target_path, filename, file_data):
    """Return True for identical bytes, False for a different file, None when absent."""
    if source.type == 'webdav':
        items = adapter.list_files(target_path)
        existing = next((item for item in items
                         if isinstance(item.get('name'), str)
                         and item['name'].casefold() == filename.casefold()
                         and item.get('type') != 'dir'), None)
        if existing is None:
            return None
        if existing.get('size') != len(file_data):
            return False
        for offset in range(0, len(file_data), 64 * 1024):
            expected = file_data[offset:offset + 64 * 1024]
            chunk = adapter.read_bytes(storage_path, start=offset, length=len(expected))
            if chunk is None or bytes(chunk)[:len(expected)] != expected:
                raise OSError('existing file verification failed')
        return True
    existing_data = adapter.read_bytes(storage_path)
    if existing_data is None:
        return None
    return hashlib.sha256(existing_data).hexdigest() == hashlib.sha256(file_data).hexdigest()

def _process_one_upload(file_storage, source, target_path_raw, actor, *,
                        idempotent=False, expected_sha256=None, before_commit=None):
    """处理单个文件的上传：写存储 + 入库 + 落历史。

    返回 (ok_payload | None, failed_payload | None)。两者必有其一。
    """
    filename = file_storage.filename if file_storage else None
    file_size = None
    dest_path = None
    source_id = source.id if source else None

    def _record(status, song_id=None, error=None, dest=None):
        try:
            db.session.add(UploadHistory(
                kind='song',
                status=status,
                filename=filename,
                file_size=file_size,
                song_id=song_id,
                source_id=source_id,
                target_path=dest or target_path_raw,
                actor=actor or 'system',
                error=error,
            ))
            db.session.commit()
        except Exception:
            db.session.rollback()

    if not file_storage or not file_storage.filename:
        msg = 'audio file required'
        _record('failed', error=msg)
        return None, {'filename': filename, 'error': msg}

    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_AUDIO_EXTENSIONS:
        msg = f'unsupported format, allowed: {", ".join(ALLOWED_AUDIO_EXTENSIONS)}'
        _record('failed', error=msg)
        return None, {'filename': filename, 'error': msg}

    file_data = file_storage.read()
    file_size = len(file_data)
    dest_path = target_path_raw.rstrip('/') + '/' + filename
    file_sha256 = hashlib.sha256(file_data).hexdigest()
    if expected_sha256 and file_sha256 != expected_sha256:
        msg = 'checksum mismatch'
        _record('failed', error=msg)
        return None, {'filename': filename, 'error': msg}

    try:
        adapter = StorageEngine.get_adapter(source.type, source.config)
        storage_path = dest_path
        if source.type == 'webdav' and hasattr(adapter, 'canonical_path'):
            storage_path = adapter.canonical_path(dest_path)
        if idempotent:
            try:
                matches = _same_existing_upload(
                    adapter, source, storage_path, target_path_raw, filename, file_data,
                )
            except Exception:
                err = 'duplicate destination check failed'
                _record('failed', error=err, dest=storage_path)
                return None, {'filename': filename, 'error': err}
            if matches is not None:
                if not matches:
                    err = 'duplicate destination'
                    _record('failed', error=err, dest=storage_path)
                    return None, {'filename': filename, 'error': err}
                success, msg = True, 'already contains identical bytes'
            else:
                success, msg = adapter.write_file(dest_path, file_data)
        else:
            success, msg = adapter.write_file(dest_path, file_data)
        if not success:
            err = f'write failed: {msg}'
            _record('failed', error=err, dest=storage_path)
            return None, {'filename': filename, 'error': err}
    except Exception as e:
        err = f'upload error: {str(e)}'
        _record('failed', error=err, dest=storage_path if 'storage_path' in locals() else dest_path)
        return None, {'filename': filename, 'error': err}

    meta = parse_audio_metadata(file_data, filename)

    existing = MediaFile.query.filter_by(source_id=source_id, file_path=storage_path).first()
    legacy = None
    if storage_path != dest_path:
        legacy = MediaFile.query.filter_by(source_id=source_id, file_path=dest_path).first()
        if existing is None and legacy is not None:
            legacy.file_path = storage_path
            existing = legacy
        elif existing is not None and legacy is not None and existing.id != legacy.id:
            db.session.delete(legacy)

    media = existing if existing else MediaFile(file_path=storage_path, source_id=source_id)

    media.file_name = filename
    media.file_size = file_size
    media.mime_type = meta.get('mimeType', 'audio/mpeg')
    media.title = meta.get('title')
    media.artist = meta.get('artist')
    media.album = meta.get('album')
    media.duration = meta.get('duration')
    media.bitrate = meta.get('bitrate')
    media.sample_rate = meta.get('sampleRate')
    media.bits_per_sample = meta.get('bitsPerSample', 0)
    media.channels = meta.get('channels', 0)
    media.codec = merge_audio_codec(media.codec, meta.get('codec'))
    media.year = meta.get('year')
    media.genre = meta.get('genre')
    media.track_number = meta.get('trackNumber', 0)

    cover_data = meta.get('coverBase64')
    remember_embedded(media, cover_data)
    if cover_data:
        cover_id = save_cover_to_cache(cover_data, source='embedded', entity='songs')
        if cover_id:
            media.cover_id = cover_id
            media.cover_source = 'embedded'

    db.session.add(media)
    if before_commit:
        db.session.flush()
        before_commit({
            'id': media.id,
            'title': media.title,
            'artist': media.artist,
            'album': media.album,
            'duration': media.duration,
            'filePath': media.file_path,
            'sourceId': media.source_id,
            'filename': filename,
        }, media)
    db.session.commit()

    _record('success', song_id=media.id, dest=storage_path)

    return {
        'id': media.id,
        'title': media.title,
        'artist': media.artist,
        'album': media.album,
        'duration': media.duration,
        'filePath': media.file_path,
        'sourceId': media.source_id,
        'filename': filename,
    }, None


def process_mcp_upload(file_storage, source, target_path_raw, actor,
                       expected_sha256, before_commit=None):
    """Use the existing library ingestion path with bounded, replay-safe semantics."""
    return _process_one_upload(
        file_storage, source, target_path_raw, actor, idempotent=True,
        expected_sha256=expected_sha256, before_commit=before_commit,
    )


def handle_song_upload(files_multi, is_batch, source_id, target_path_raw, actor):
    def _record_failure(filename, error, dest=None):
        try:
            db.session.add(UploadHistory(
                kind='song',
                status='failed',
                filename=filename,
                file_size=None,
                song_id=None,
                source_id=source_id,
                target_path=dest or target_path_raw,
                actor=actor or 'system',
                error=error,
            ))
            db.session.commit()
        except Exception:
            db.session.rollback()

    if not files_multi:
        if request.content_type and 'multipart' in request.content_type and request.content_length:
            msg = ('multipart parse failed — if filename contains non-ASCII characters, '
                   'ensure the client sends UTF-8 encoded Content-Disposition headers')
            _record_failure(None, msg)
            return api_error(msg, BizCode.PARAM_ERROR)
        _record_failure(None, 'audio file required')
        return api_error('audio file required', BizCode.PARAM_ERROR)

    if not source_id:
        for f in files_multi:
            _record_failure(f.filename, 'sourceId required')
        return api_error('sourceId required', BizCode.PARAM_ERROR)

    source = db.session.get(StorageSource, source_id)
    if not source:
        for f in files_multi:
            _record_failure(f.filename, 'storage source not found')
        return api_error('storage source not found', BizCode.NOT_FOUND, 404)

    if source.type not in WRITABLE_SOURCE_TYPES:
        msg = f'source type "{source.type}" does not support upload'
        for f in files_multi:
            _record_failure(f.filename, msg)
        return api_error(msg, BizCode.SOURCE_OFFLINE)

    if not is_batch:
        ok, failed = _process_one_upload(files_multi[0], source, target_path_raw, actor)
        if failed:
            err = failed['error']
            if 'unsupported format' in err or err == 'audio file required':
                code = BizCode.PARAM_ERROR
            elif err.startswith('write failed'):
                code = BizCode.SOURCE_OFFLINE
            else:
                code = BizCode.SERVER_ERROR
            return api_error(err, code, 500 if code == BizCode.SERVER_ERROR else 400)
        return api_response(data=ok, message='Song uploaded')

    ok_list, failed_list = [], []
    for f in files_multi:
        ok, failed = _process_one_upload(f, source, target_path_raw, actor)
        if ok:
            ok_list.append(ok)
        else:
            failed_list.append(failed)

    return api_response(data={
        'total': len(files_multi),
        'successCount': len(ok_list),
        'failedCount': len(failed_list),
        'ok': ok_list,
        'failed': failed_list,
    }, message=f'Batch upload finished: {len(ok_list)} ok, {len(failed_list)} failed')


