
from flask import Blueprint, request, current_app, send_file
import io
import os
import time
import threading
import json
from datetime import datetime, timedelta
from urllib.parse import unquote
from sqlalchemy import or_, update
from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.metadata_audit import MetadataEditAudit
from app.models.upload_history import UploadHistory
from app.models.scan_state import ScanState
from app.services.storage_engine import StorageEngine
from app.utils.auth import current_user_id, current_user_role, require_auth, require_role
from app.utils.metadata import parse_audio_metadata, normalize_audio_codec, merge_audio_codec
from app.utils.common import api_response, api_error, BizCode
from app.utils.cache import save_cover_to_cache, get_cover_absolute_path, save_lyrics_file, read_lyrics_file
from app.services.song_cover_service import remember_embedded, apply_cover, snapshot_existing, asset_by_id
from werkzeug.exceptions import RequestEntityTooLarge
import math

bp = Blueprint('library', __name__, url_prefix='/api/library')

from app.services.library_scan_state import _scan_row, _scan_state_dict, _update_scan_state, _append_scan_error, _bump_scan_counts, _claim_scan
from app.services.library_scanner import scan_single_source, scanner_task, _normalize_webdav_media_paths
from app.services.library_search import filter_and_page_library

@bp.route('/actions/scan', methods=['POST'])
@require_role('admin')
def start_scan():
    """触发扫描

    body 参数:
      - targetSourceId: 可选，仅扫描指定源
      - limit: 可选 int，处理 N 首后立即停止（用于试扫）
      - filePath: 可选 str，仅刮削单个文件（绝对路径）
    """
    data = request.get_json(silent=True) or {}
    target_id = data.get('targetSourceId')
    target_path = data.get('filePath')
    limit_raw = data.get('limit')
    try:
        limit = int(limit_raw) if limit_raw is not None else None
        if limit is not None and limit <= 0:
            limit = None
    except (TypeError, ValueError):
        limit = None

    # 单文件模式必须指定源（否则不知道读哪个适配器）
    if target_path and not target_id:
        return api_error("filePath requires targetSourceId", BizCode.PARAM_ERROR)

    if not _claim_scan(limit=limit, target_path=target_path):
        return api_error("Scan already in progress", BizCode.SCAN_BUSY)

    app = current_app._get_current_object()

    try:
        thread = threading.Thread(
            target=scanner_task,
            kwargs={
                'app': app,
                'target_source_id': target_id,
                'limit': limit,
                'target_path': target_path,
            },
        )
        thread.daemon = True
        thread.start()
    except Exception:
        current_app.logger.exception('Failed to start library scanner')
        _append_scan_error('Failed to start scanner thread')
        _update_scan_state(isScanning=False, phase="error", phaseDetail="无法启动扫描线程")
        return api_error("Failed to start scanner thread", BizCode.SERVER_ERROR, 500)

    return api_response(
        data={'limit': limit, 'targetSourceId': target_id, 'filePath': target_path},
        message="Scanner started",
    )

@bp.route('/actions/scan/stop', methods=['POST'])
@require_role('admin')
def stop_scan():
    """请求停止当前扫描。worker 会在下一轮检查时退出"""
    state = _scan_state_dict()
    if not state["isScanning"]:
        return api_error("No scan in progress", BizCode.PARAM_ERROR)
    _update_scan_state(stopRequested=True, phase="stopping", phaseDetail="已收到停止请求")
    return api_response(data=None, message="Stop requested")

@bp.route('/status', methods=['GET'])
def get_scan_status():
    return api_response(data=_scan_state_dict())

@bp.route('/songs', methods=['GET'])
def list_library_songs():
    """
    获取歌曲列表
    [Filter] sourceId: 可选，按源 ID 筛选；q: 可选，在当前源范围内匹配展示曲名、歌手及文件名
    """
    page = request.args.get('page', 1, type=int)
    page_size = request.args.get('pageSize', 20, type=int)
    source_id = request.args.get('sourceId')
    search_term = (request.args.get('q') or '').strip()

    query = MediaFile.query.order_by(MediaFile.created_at.desc())
    
    # [Logic] Exact filtering by sourceId if provided
    if source_id:
        query = query.filter_by(source_id=source_id)

    if search_term:
        page = max(page, 1)
        page_size = min(page_size, 100) if page_size > 0 else 20
        items, total = filter_and_page_library(query, search_term, page, page_size)
    else:
        pagination = query.paginate(page=page, per_page=page_size, error_out=False)
        items, total = pagination.items, pagination.total

    # [v3.5.2] Preload Source Info (Status + Type) for UI Icons
    all_sources = db.session.query(StorageSource.id, StorageSource.status, StorageSource.type).all()
    source_meta_map = {s.id: {'status': s.status, 'type': s.type} for s in all_sources}

    items = [media.to_dict(source_meta_map) for media in items]

    total_pages = int(math.ceil(total / page_size)) if page_size > 0 else 0
    has_next_page = page < total_pages

    return api_response(data={
        "list": items,
        "pagination": {
            "page": page,
            "pageSize": page_size,
            "total": total,
            "totalPages": total_pages,
            "hasNextPage": has_next_page
        }
    })

@bp.route('/songs/<int:id>', methods=['GET'])
def get_song_detail(id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error("Song not found", BizCode.NOT_FOUND, 404)

    meta_map = {}
    if media.source_id:
        src = db.session.get(StorageSource, media.source_id)
        if src:
            meta_map[src.id] = {'status': src.status, 'type': src.type}

    return api_response(data=media.to_dict(meta_map))


# Compatibility exports; new callers import the service.
from app.services.library_metadata import (
    EDITABLE_FIELDS,
    BASIC_EDITABLE_FIELDS,
    ADMIN_EDITABLE_FIELDS,
    MAX_TEXT_FIELD_LENGTH,
    MAX_GENRE_LENGTH,
    _get_actor_role,
    _validate_metadata_patch,
    _normalize_text_field,
    _normalize_year,
    _normalize_track_number,
    _apply_metadata_patch,
    _create_metadata_audit,
    _effective_cover_source
)


@bp.route('/songs/<int:id>/metadata', methods=['PATCH'])
@require_role('admin')
def update_song_metadata(id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error('Song not found', BizCode.NOT_FOUND, 404)

    payload = request.get_json() or {}
    mode = payload.get('mode', 'db_only')
    patch = payload.get('patch', {})
    actor = current_user_id()
    role = _get_actor_role()

    if mode != 'db_only':
        return api_error('Only mode=db_only is supported in current stage', BizCode.PARAM_ERROR)

    try:
        _validate_metadata_patch(patch, role)
        changed = _apply_metadata_patch(media, patch)
        if not changed:
            return api_response(data={'id': str(media.id), 'changed': {}}, message='No changes')

        audit = _create_metadata_audit(media.id, mode, actor, changed)
        db.session.commit()
        return api_response(data={'id': str(media.id), 'changed': changed, 'auditId': str(audit.id)}, message='Metadata updated')
    except PermissionError as pe:
        db.session.rollback()
        return api_error(str(pe), BizCode.NO_PERMISSION, 403)
    except ValueError as ve:
        db.session.rollback()
        return api_error(str(ve), BizCode.PARAM_ERROR)
    except Exception as e:
        db.session.rollback()
        return api_error(f'Update failed: {e}', BizCode.SERVER_ERROR)


@bp.route('/songs/metadata/batch', methods=['POST'])
@require_role('admin')
def batch_update_song_metadata():
    payload = request.get_json() or {}
    mode = payload.get('mode', 'db_only')
    ids = payload.get('ids', [])
    patch = payload.get('patch', {})
    actor = current_user_id()
    role = _get_actor_role()

    if mode != 'db_only':
        return api_error('Only mode=db_only is supported in current stage', BizCode.PARAM_ERROR)
    if not isinstance(ids, list) or not ids:
        return api_error('ids array required', BizCode.PARAM_ERROR)

    updated = []
    skipped = []

    try:
        _validate_metadata_patch(patch, role)

        for raw_id in ids:
            media = db.session.get(MediaFile, raw_id)
            if not media:
                skipped.append({'id': str(raw_id), 'reason': 'not_found'})
                continue

            changed = _apply_metadata_patch(media, patch)
            if changed:
                audit = _create_metadata_audit(media.id, mode, actor, changed)
                updated.append({'id': str(media.id), 'changed': changed, 'auditId': str(audit.id)})
            else:
                skipped.append({'id': str(media.id), 'reason': 'no_changes'})

        db.session.commit()
        return api_response(data={
            'updatedCount': len(updated),
            'skippedCount': len(skipped),
            'updated': updated,
            'skipped': skipped
        }, message='Batch metadata update finished')
    except PermissionError as pe:
        db.session.rollback()
        return api_error(str(pe), BizCode.NO_PERMISSION, 403)
    except ValueError as ve:
        db.session.rollback()
        return api_error(str(ve), BizCode.PARAM_ERROR)
    except Exception as e:
        db.session.rollback()
        return api_error(f'Batch update failed: {e}', BizCode.SERVER_ERROR)


@bp.route('/songs/<int:id>/metadata/audits', methods=['GET'])
def get_song_metadata_audits(id):
    limit = request.args.get('limit', 20, type=int)
    if limit < 1:
        limit = 20
    if limit > 100:
        limit = 100

    audits = MetadataEditAudit.query.filter_by(song_id=id).order_by(MetadataEditAudit.id.desc()).limit(limit).all()
    return api_response(data={'list': [a.to_dict() for a in audits]})


@bp.route('/songs/<int:id>/metadata/rollback/<int:audit_id>', methods=['POST'])
@require_role('admin')
def rollback_song_metadata(id, audit_id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error('Song not found', BizCode.NOT_FOUND, 404)

    audit = db.session.get(MetadataEditAudit, audit_id)
    if not audit or audit.song_id != id:
        return api_error('Audit record not found', BizCode.NOT_FOUND, 404)

    actor = current_user_id()

    try:
        rollback_patch = {}
        for key, change in (audit.changes or {}).items():
            rollback_patch[key] = change.get('from')

        changed = _apply_metadata_patch(media, rollback_patch)
        if not changed:
            return api_response(data={'id': str(media.id), 'changed': {}}, message='No rollback changes')

        rollback_audit = _create_metadata_audit(media.id, 'db_only', actor, changed)
        db.session.commit()
        return api_response(data={
            'id': str(media.id),
            'rolledBackFromAuditId': str(audit_id),
            'changed': changed,
            'auditId': str(rollback_audit.id)
        }, message='Rollback completed')
    except ValueError as ve:
        db.session.rollback()
        return api_error(str(ve), BizCode.PARAM_ERROR)
    except Exception as e:
        db.session.rollback()
        return api_error(f'Rollback failed: {e}', BizCode.SERVER_ERROR)


@bp.route('/songs/<int:id>/cover', methods=['POST'])
@require_role('admin')
def upload_song_cover(id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error('Song not found', BizCode.NOT_FOUND, 404)

    file_storage = request.files.get('cover')

    try:
        apply_cover(media, 'upload', file_storage)
        db.session.commit()
        cover_id = media.effective_cover_id
        return api_response(data={
            'id': str(media.id),
            'coverId': cover_id,
            'coverSource': 'manual',
            'coverUrl': f'/api/library/covers/{cover_id}'
        }, message='Song cover uploaded')
    except RequestEntityTooLarge:
        db.session.rollback()
        return api_error('Cover exceeds image byte limit', BizCode.PARAM_ERROR, 413)
    except ValueError as ve:
        db.session.rollback()
        return api_error(str(ve), BizCode.PARAM_ERROR)
    except Exception:
        db.session.rollback()
        current_app.logger.exception('Song cover save failed')
        return api_error('Upload cover failed', BizCode.SERVER_ERROR, 500)


@bp.route('/songs/<int:id>/cover', methods=['DELETE'])
@require_role('admin')
def delete_song_cover(id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error('Song not found', BizCode.NOT_FOUND, 404)

    try:
        # Compatibility operation removes the override and falls back. The editor
        # uses metadata-editor clear instead, which suppresses all fallback.
        snapshot_existing(media)
        had_manual_cover = bool(media.manual_cover_id)
        media.manual_cover_id = None
        media.cover_mode = 'legacy'
        media.cover_source = 'embedded' if media.cover_id else 'none'
        db.session.commit()
    except Exception:
        db.session.rollback()
        current_app.logger.exception('Song cover fallback failed')
        return api_error('Remove cover failed', BizCode.SERVER_ERROR, 500)

    return api_response(data={
        'id': str(media.id),
        'removedManualCover': had_manual_cover,
        'coverSource': _effective_cover_source(media),
        'coverUrl': f'/api/library/covers/{media.effective_cover_id}' if media.effective_cover_id else None
    }, message='Song manual cover removed')


@bp.route('/songs/<int:id>/lyrics', methods=['POST'])
@require_role('admin')
def upload_song_lyrics(id):
    media = db.session.get(MediaFile, id)

    upload_filename = None
    upload_size = None
    if request.content_type and 'multipart' in request.content_type:
        f = request.files.get('lyrics')
        if f:
            upload_filename = f.filename

    def _record(status, error=None):
        try:
            db.session.add(UploadHistory(
                kind='lyrics',
                status=status,
                filename=upload_filename,
                file_size=upload_size,
                song_id=id if media else None,
                source_id=media.source_id if media else None,
                target_path=None,
                actor=current_user_id() or 'system',
                error=error,
            ))
            db.session.commit()
        except Exception:
            db.session.rollback()

    if not media:
        _record('failed', error='Song not found')
        return api_error('Song not found', BizCode.NOT_FOUND, 404)

    lrc_content = None

    if request.content_type and 'multipart' in request.content_type:
        file = request.files.get('lyrics')
        if not file:
            _record('failed', error='lyrics file required')
            return api_error('lyrics file required', BizCode.PARAM_ERROR)
        upload_filename = file.filename
        filename = (file.filename or '').lower()
        if not filename.endswith(('.lrc', '.txt')):
            _record('failed', error='file must be .lrc or .txt')
            return api_error('file must be .lrc or .txt', BizCode.PARAM_ERROR)
        raw = file.read(500 * 1024 + 1)
        upload_size = len(raw)
        if len(raw) > 500 * 1024:
            _record('failed', error='lyrics too large (max 500 KiB UTF-8)')
            return api_error('lyrics too large (max 500 KiB UTF-8)', BizCode.PARAM_ERROR)
        try:
            lrc_content = raw.decode('utf-8-sig')
        except UnicodeDecodeError:
            _record('failed', error='lyrics must be valid UTF-8 text')
            return api_error('lyrics must be valid UTF-8 text', BizCode.PARAM_ERROR)
    else:
        payload = request.get_json(silent=True) or {}
        lrc_content = payload.get('lrcContent') if isinstance(payload, dict) else None

    if not isinstance(lrc_content, str):
        _record('failed', error='lrcContent must be a string')
        return api_error('lrcContent must be a string', BizCode.PARAM_ERROR)
    try:
        upload_size = len(lrc_content.encode('utf-8'))
    except UnicodeEncodeError:
        _record('failed', error='lyrics must be valid UTF-8 text')
        return api_error('lyrics must be valid UTF-8 text', BizCode.PARAM_ERROR)
    if upload_size > 500 * 1024:
        _record('failed', error='lyrics too large (max 500 KiB UTF-8)')
        return api_error('lyrics too large (max 500 KiB UTF-8)', BizCode.PARAM_ERROR)
    if '\x00' in lrc_content:
        _record('failed', error='lyrics must be text without NUL bytes')
        return api_error('lyrics must be text without NUL bytes', BizCode.PARAM_ERROR)
    if not lrc_content.strip():
        _record('failed', error='lyrics content is empty')
        return api_error('lyrics content is empty', BizCode.PARAM_ERROR)

    try:
        lyrics_id = save_lyrics_file(lrc_content)
        if not lyrics_id:
            raise OSError('Lyrics file was not saved')
        media.manual_lyrics_id = lyrics_id
        media.lyrics_source = 'manual'
        db.session.commit()
    except Exception:
        db.session.rollback()
        _record('failed', error='Lyrics could not be saved')
        return api_error('Lyrics could not be saved', BizCode.SERVER_ERROR, 500)

    _record('success')

    return api_response(data={
        'lyricsSource': 'manual',
        'lyricsId': lyrics_id,
    })


@bp.route('/songs/<int:id>/lyrics', methods=['DELETE'])
@require_role('admin')
def delete_song_lyrics(id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error('Song not found', BizCode.NOT_FOUND, 404)

    had_manual = bool(media.manual_lyrics_id)
    try:
        media.manual_lyrics_id = None
        media.lyrics_source = 'none'
        db.session.commit()
    except Exception:
        db.session.rollback()
        return api_error('Lyrics could not be removed', BizCode.SERVER_ERROR, 500)

    return api_response(data={
        'removedManualLyrics': had_manual,
        'lyricsSource': 'none',
    })


ALLOWED_AUDIO_EXTENSIONS = {'.mp3', '.flac', '.m4a', '.wav'}
WRITABLE_SOURCE_TYPES = {'local', 'webdav'}


@bp.route('/upload-config', methods=['GET'])
def upload_config():
    return api_response(data={
        'allowedExtensions': sorted(ALLOWED_AUDIO_EXTENSIONS),
        'softLimitMB': current_app.config.get('UPLOAD_SOFT_LIMIT_MB', 300),
        'hardLimit': None,
    })


from app.services.library_uploads import _process_one_upload, handle_song_upload


@bp.route('/songs/upload', methods=['POST'])
@require_role('admin')
def upload_song():
    files_multi = request.files.getlist('files')
    files_multi = [f for f in files_multi if f and f.filename]

    is_batch = len(files_multi) > 0
    if not is_batch:
        single = request.files.get('file')
        files_multi = [single] if (single and single.filename) else []

    source_id = request.form.get('sourceId')
    target_path_raw = (request.form.get('path', '/').strip() or '/')
    actor = current_user_id()

    return handle_song_upload(files_multi, is_batch, source_id, target_path_raw, actor)


@bp.route('/covers/<string:cover_id>', methods=['GET'])
def get_cover_image(cover_id):
    asset = asset_by_id(cover_id)
    if asset:
        response = send_file(io.BytesIO(asset.data), mimetype=asset.mime_type,
                             etag=asset.id, max_age=86400 * 30)
        response.headers['X-Content-Type-Options'] = 'nosniff'
        return response
    file_path = get_cover_absolute_path(cover_id)
    if not file_path:
        return "Cover not found", 404
    return send_file(file_path, max_age=86400 * 30)


@bp.route('/uploads', methods=['GET'])
@require_role('admin')
def list_upload_history():
    kind = request.args.get('kind')
    status = request.args.get('status')
    try:
        page = max(1, int(request.args.get('page', 1)))
        page_size = max(1, min(200, int(request.args.get('pageSize', 20))))
    except (TypeError, ValueError):
        return api_error('page/pageSize must be integers', BizCode.PARAM_ERROR)

    q = UploadHistory.query
    if kind in ('song', 'lyrics'):
        q = q.filter(UploadHistory.kind == kind)
    if status in ('success', 'failed'):
        q = q.filter(UploadHistory.status == status)

    total = q.count()
    rows = (q.order_by(UploadHistory.created_at.desc())
              .offset((page - 1) * page_size)
              .limit(page_size)
              .all())

    return api_response(data={
        'total': total,
        'page': page,
        'pageSize': page_size,
        'items': [r.to_dict() for r in rows],
    })


@bp.route('/uploads/<int:id>', methods=['DELETE'])
@require_role('admin')
def delete_upload_history(id):
    row = db.session.get(UploadHistory, id)
    if not row:
        return api_error('history record not found', BizCode.NOT_FOUND, 404)
    db.session.delete(row)
    db.session.commit()
    return api_response(data={'id': str(id)}, message='History record deleted')


@bp.route('/uploads', methods=['DELETE'])
@require_role('admin')
def clear_upload_history():
    kind = request.args.get('kind')
    status = request.args.get('status')

    q = UploadHistory.query
    if kind in ('song', 'lyrics'):
        q = q.filter(UploadHistory.kind == kind)
    if status in ('success', 'failed'):
        q = q.filter(UploadHistory.status == status)

    deleted = q.delete(synchronize_session=False)
    db.session.commit()
    return api_response(data={'deleted': deleted}, message='History cleared')
