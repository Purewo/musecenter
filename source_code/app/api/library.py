
from flask import Blueprint, request, current_app, send_file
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
from app.utils.metadata import parse_audio_metadata
from app.utils.common import api_response, api_error, BizCode
from app.utils.cache import save_cover_to_cache, save_cover_file, get_cover_absolute_path, save_lyrics_file, read_lyrics_file
import math

bp = Blueprint('library', __name__, url_prefix='/api/library')

# [v3.4.4] Enhanced Status
# phase 取值（机器可读，前端按值显示对应文案）：
#   idle              空闲
#   queued            收到请求但还没起线程
#   connecting        正在连存储源
#   listing           正在 PROPFIND / 列目录
#   processing        正在逐文件刮削
#   stopping          收到 stop，正在收尾
#   done              正常结束
#   error             致命错误结束
_SCAN_LOCK = threading.Lock()
_STALE_SCAN_AFTER = timedelta(minutes=30)


def _scan_row():
    row = db.session.get(ScanState, 1)
    if row is None:
        row = ScanState.default()
        db.session.add(row)
        db.session.commit()
    return row


def _scan_state_dict(row=None):
    row = row or _scan_row()
    try:
        errors = json.loads(row.errors_json or "[]")
    except (TypeError, ValueError):
        errors = []
    return {
        "isScanning": bool(row.is_scanning),
        "phase": row.phase or "idle",
        "phaseDetail": row.phase_detail or "",
        "currentSourceId": row.current_source_id,
        "currentFile": row.current_file or "",
        "processedCount": row.processed_count or 0,
        "discoveredCount": row.discovered_count or 0,
        "errors": errors,
        "limit": row.scan_limit,
        "targetPath": row.target_path,
        "stopRequested": bool(row.stop_requested),
        "startedAt": row.started_at.timestamp() if row.started_at else None,
        "lastUpdatedAt": row.last_updated_at.timestamp() if row.last_updated_at else None,
    }


def _update_scan_state(**kwargs):
    """Persist only the changed fields so all Gunicorn workers share state."""
    with _SCAN_LOCK:
        row = _scan_row()
        field_map = {
            "isScanning": "is_scanning",
            "phase": "phase",
            "phaseDetail": "phase_detail",
            "currentSourceId": "current_source_id",
            "currentFile": "current_file",
            "processedCount": "processed_count",
            "discoveredCount": "discovered_count",
            "limit": "scan_limit",
            "targetPath": "target_path",
            "stopRequested": "stop_requested",
        }
        for key, value in kwargs.items():
            if key == "errors":
                setattr(row, "errors_json", json.dumps(value, ensure_ascii=False))
            elif key in field_map:
                setattr(row, field_map[key], value)
        row.last_updated_at = datetime.utcnow()
        db.session.commit()


def _append_scan_error(message):
    row = _scan_row()
    try:
        errors = json.loads(row.errors_json or "[]")
    except (TypeError, ValueError):
        errors = []
    errors.append(str(message))
    _update_scan_state(errors=errors)


def _bump_scan_counts(processed=0, discovered=0, phase_detail=None):
    with _SCAN_LOCK:
        row = _scan_row()
        if processed:
            row.processed_count = (row.processed_count or 0) + processed
        if discovered:
            row.discovered_count = (row.discovered_count or 0) + discovered
        if phase_detail is not None:
            row.phase_detail = phase_detail
        row.last_updated_at = datetime.utcnow()
        db.session.commit()


def _claim_scan(limit=None, target_path=None):
    """Atomically claim the singleton scan task across all workers."""
    now = datetime.utcnow()
    stale_before = now - _STALE_SCAN_AFTER
    with _SCAN_LOCK:
        row = _scan_row()
        result = db.session.execute(
            update(ScanState)
            .where(
                ScanState.id == 1,
                or_(
                    ScanState.is_scanning.is_(False),
                    ScanState.last_updated_at.is_(None),
                    ScanState.last_updated_at < stale_before,
                ),
            )
            .values(
                is_scanning=True,
                phase="queued",
                phase_detail="已收到请求，准备启动线程",
                current_source_id=None,
                current_file="",
                processed_count=0,
                discovered_count=0,
                errors_json="[]",
                scan_limit=limit,
                target_path=target_path,
                stop_requested=False,
                started_at=now,
                last_updated_at=now,
            )
        )
        db.session.commit()
        return result.rowcount == 1


def _normalize_webdav_media_paths(source_id, adapter):
    """Migrate legacy WebDAV media rows to source-qualified paths."""
    if not hasattr(adapter, 'canonical_path'):
        return

    changed = False
    rows = MediaFile.query.filter_by(source_id=source_id).all()
    for media in rows:
        canonical = adapter.canonical_path(media.file_path)
        if canonical == media.file_path:
            continue

        duplicate = MediaFile.query.filter_by(
            source_id=source_id,
            file_path=canonical,
        ).first()
        if duplicate and duplicate.id != media.id:
            db.session.delete(media)
        else:
            media.file_path = canonical
        changed = True

    if changed:
        db.session.commit()


def scan_single_source(app, source_id, source_config, source_type, limit=None, target_path=None):
    """单源扫描逻辑

    limit: 命中数量上限后立即停止
    target_path: 仅扫描该指定文件路径（绝对路径），用于单文件刮削
    """
    try:
        _update_scan_state(
            currentSourceId=source_id,
            phase="connecting",
            phaseDetail=f"正在连接存储源 {source_id[:8]}...",
        )

        adapter = StorageEngine.get_adapter(source_type, source_config)

        if source_type == 'webdav':
            _normalize_webdav_media_paths(source_id, adapter)

        # [v3.5.9] Use Context Manager for persistent connections (SFTP/FTP optimization)
        success, latency, msg = adapter.connect()
        if not success:
            _append_scan_error(f"Source {source_id} unavailable: {msg}")
            _update_scan_state(phase="error", phaseDetail=f"连接失败: {msg}")
            return

        _update_scan_state(
            phase="listing",
            phaseDetail=f"已连接 ({latency}ms)，正在列出目录 /",
        )

        shared_check = {"at": 0.0, "state": None}

        def _should_stop():
            now_mono = time.monotonic()
            if shared_check["state"] is None or now_mono - shared_check["at"] >= 0.5:
                shared_check["state"] = _scan_state_dict()
                shared_check["at"] = now_mono
            state = shared_check["state"]
            return bool(
                state.get("stopRequested")
                or not state.get("isScanning")
                or (limit is not None and state.get("processedCount", 0) >= limit)
            )

        def traverse(path):
            if _should_stop():
                return

            _update_scan_state(
                phase="listing",
                phaseDetail=f"PROPFIND {path}",
            )

            try:
                files = adapter.list_files(path)
            except Exception as e:
                # [Fix] Catch and log errors, but don't crash thread
                err_msg = str(e)
                print(f"[Scan Error] Failed to list {path}: {err_msg}")
                # If root fails, it's a critical source error
                if path == '/' or path == adapter.root_path:
                    _append_scan_error(f"Root scan failed: {err_msg}")
                return

            if not files: return

            _bump_scan_counts(discovered=len(files))

            for f in files:
                if _should_stop():
                    return
                rel_path = f['path']

                if f['type'] == 'directory':
                    # [Fix] Prevent deep recursion on system folders.
                    # Since rel_path might be a URI (sftp://...), we check the folder name directly.
                    if f['name'] in ['proc', 'sys', 'dev', 'run', 'tmp', 'boot', 'etc', 'var']:
                        continue
                    traverse(rel_path)
                elif f['name'].lower().endswith(('.flac', '.mp3', '.m4a', '.wav')):
                    process_audio_file(adapter, f, source_id, source_type)

        def process_audio_file(adapter, file_info, src_id, s_type):
            full_path = file_info['path']
            _update_scan_state(
                phase="processing",
                phaseDetail=f"读取元数据 (header 2MB)",
                currentFile=file_info['name'],
            )

            with app.app_context():
                # [CRITICAL P0 FIX] Data Pollution Prevention
                # Must filter by source_id AND file_path to support multi-source same-path scenarios
                existing = db.session.query(MediaFile).filter_by(
                    source_id=src_id,
                    file_path=full_path
                ).first()

                if existing:
                    # Update existing record
                    if existing.file_size == file_info['size']:
                        # Skip parsing if size hasn't changed (Optimistic check)
                        db.session.commit()
                        _bump_scan_counts(processed=1, phase_detail="已跳过 (size 未变)")
                        return

                # ... Proceed with metadata parsing ...

                # [Optimization] Reduce read size for SFTP (10MB -> 2MB is enough for ID3v2/FLAC)
                header_bytes = adapter.read_bytes(full_path, start=0, length=2 * 1024 * 1024)

                if header_bytes:
                    _update_scan_state(phaseDetail="解析元数据中")
                    meta = parse_audio_metadata(header_bytes, file_info['name'])

                    # [Smart Scan] Local Deep Scan Fallback
                    if s_type == 'local':
                        is_poor_metadata = (meta.get('title') == file_info['name'])
                        if is_poor_metadata:
                            _update_scan_state(phaseDetail="本地源元数据不全，全文件重读")
                            full_bytes = adapter.read_bytes(full_path, start=0, length=None)
                            if full_bytes and len(full_bytes) > len(header_bytes):
                                meta = parse_audio_metadata(full_bytes, file_info['name'])

                    if not existing:
                        media = MediaFile(file_path=full_path, source_id=src_id)
                    else:
                        media = existing

                    media.file_name = file_info['name']
                    media.file_size = file_info['size']
                    media.mime_type = file_info.get('mimeType', 'audio/mpeg')
                    media.title = meta.get('title')
                    media.artist = meta.get('artist')
                    media.album = meta.get('album')
                    media.duration = meta.get('duration')
                    media.cover_id = save_cover_to_cache(meta.get('coverBase64'), source='embedded', entity='songs') if meta.get('coverBase64') else None
                    if media.cover_id:
                        media.cover_source = 'embedded'
                    elif not media.manual_cover_id:
                        media.cover_source = 'none'

                    if not existing:
                        db.session.add(media)

                    try:
                        db.session.commit()
                        _bump_scan_counts(processed=1, phase_detail="已入库")
                    except Exception as e:
                        db.session.rollback()
                        _append_scan_error(f"DB Error {file_info['name']}")
                else:
                    _append_scan_error(f"Read failed {file_info['name']}")
                    _update_scan_state(phaseDetail=f"读取 header 失败: {file_info['name']}")

        # Start traverse with Persistent Session
        with adapter:
            if target_path:
                # 单文件模式：直接构造 file_info 跑 process_audio_file
                file_name = target_path.rstrip('/').split('/')[-1]
                file_info = {
                    'name': file_name,
                    'path': target_path,
                    'type': 'file',
                    'size': 0,  # process_audio_file 会重新读 header；size 字段在 existing 比较时若不一致也会触发重解析
                    'mimeType': 'application/octet-stream'
                }
                process_audio_file(adapter, file_info, source_id, source_type)
            else:
                traverse('/')

    except Exception as e:
        print(f"Error scanning source {source_id}: {e}")
        _append_scan_error(str(e))

def scanner_task(app, target_source_id=None, limit=None, target_path=None):
    """后台扫描线程

    limit: 全局命中上限（跨源累计）
    target_path: 仅扫描指定文件路径（绝对路径，单文件刮削）
    """
    with app.app_context():
        _update_scan_state(
            isScanning=True, processedCount=0, discoveredCount=0, errors=[],
            currentFile="", currentSourceId=None,
            limit=limit, targetPath=target_path, stopRequested=False,
            phase="queued",
            phaseDetail="启动扫描线程",
        )

        try:
            sources_to_scan = []

            if target_source_id:
                src = db.session.get(StorageSource, target_source_id)
                if src: sources_to_scan.append(src)
            else:
                sources_to_scan = StorageSource.query.filter_by(status='connected').all()

            if not sources_to_scan:
                _append_scan_error("No valid storage sources found.")
                _update_scan_state(phase="error", phaseDetail="没有可扫描的存储源")

            for source in sources_to_scan:
                state = _scan_state_dict()
                if state.get("stopRequested"):
                    break
                if limit is not None and state.get("processedCount", 0) >= limit:
                    break
                print(f">>> Scanning Source: {source.name} ({source.type})")
                scan_single_source(
                    app, source.id, source.config, source.type,
                    limit=limit, target_path=target_path,
                )

        except Exception as e:
            print(f"Scanner Task Fatal Error: {e}")
            _append_scan_error(str(e))
            _update_scan_state(phase="error", phaseDetail=f"致命错误: {e}")
        finally:
            state = _scan_state_dict()
            stopped = state.get("stopRequested")
            final_phase = "done"
            final_detail = f"完成，共处理 {state['processedCount']} 首"
            if stopped:
                final_phase = "done"
                final_detail = f"已停止，已处理 {state['processedCount']} 首"
            elif state["errors"]:
                # 保留 error 状态如果之前已设置；否则标记为 done with errors
                if state.get("phase") != "error":
                    final_detail = f"完成（{state['processedCount']} 首，{len(state['errors'])} 个错误）"

            _update_scan_state(
                isScanning=False,
                currentFile="",
                currentSourceId=None,
                phase=final_phase,
                phaseDetail=final_detail,
            )
            print(">>> [Library Scanner] Finished.")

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
    [Filter] sourceId: 可选，按源 ID 筛选
    """
    page = request.args.get('page', 1, type=int)
    page_size = request.args.get('pageSize', 20, type=int)
    source_id = request.args.get('sourceId')

    query = MediaFile.query.order_by(MediaFile.created_at.desc())
    
    # [Logic] Exact filtering by sourceId if provided
    if source_id:
        query = query.filter_by(source_id=source_id)

    pagination = query.paginate(page=page, per_page=page_size, error_out=False)

    # [v3.5.2] Preload Source Info (Status + Type) for UI Icons
    all_sources = db.session.query(StorageSource.id, StorageSource.status, StorageSource.type).all()
    source_meta_map = {s.id: {'status': s.status, 'type': s.type} for s in all_sources}

    items = [media.to_dict(source_meta_map) for media in pagination.items]

    total_pages = int(math.ceil(pagination.total / page_size)) if page_size > 0 else 0
    has_next_page = page < total_pages

    return api_response(data={
        "list": items,
        "pagination": {
            "page": page,
            "pageSize": page_size,
            "total": pagination.total,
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


EDITABLE_FIELDS = {
    'title': 'title',
    'artist': 'artist',
    'album': 'album',
    'year': 'year',
    'genre': 'genre',
    'trackNumber': 'track_number'
}

BASIC_EDITABLE_FIELDS = {'title', 'artist', 'album', 'genre'}
ADMIN_EDITABLE_FIELDS = {'year', 'trackNumber'}
MAX_TEXT_FIELD_LENGTH = 256
MAX_GENRE_LENGTH = 64


def _get_actor_role():
    role = (current_user_role() or 'user').strip().lower()
    if role in ('admin', 'maintainer'):
        return 'admin'
    return 'user'


def _validate_metadata_patch(patch, role):
    if not isinstance(patch, dict) or not patch:
        raise ValueError('patch object required')

    unknown_fields = [key for key in patch.keys() if key not in EDITABLE_FIELDS]
    if unknown_fields:
        raise ValueError(f'Unsupported metadata fields: {", ".join(unknown_fields)}')

    allowed_fields = set(BASIC_EDITABLE_FIELDS)
    if role == 'admin':
        allowed_fields |= ADMIN_EDITABLE_FIELDS

    forbidden_fields = [key for key in patch.keys() if key not in allowed_fields]
    if forbidden_fields:
        raise PermissionError(f'No permission to edit fields: {", ".join(forbidden_fields)}')


def _normalize_text_field(value, field_name, max_len=MAX_TEXT_FIELD_LENGTH):
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f'{field_name} must be string or null')
    normalized = value.strip()
    if len(normalized) > max_len:
        raise ValueError(f'{field_name} length must be <= {max_len}')
    return normalized or None


def _normalize_year(value):
    if value is None:
        return None
    if isinstance(value, int):
        year_text = str(value)
    elif isinstance(value, str):
        year_text = value.strip()
    else:
        raise ValueError('year must be string, integer, or null')

    if not year_text:
        return None
    if not year_text.isdigit() or len(year_text) != 4:
        raise ValueError('year must be a 4-digit number')
    return year_text


def _normalize_track_number(value):
    if value is None:
        return 0
    try:
        track_number = int(value)
    except Exception:
        raise ValueError('trackNumber must be integer')
    if track_number < 0 or track_number > 999:
        raise ValueError('trackNumber must be between 0 and 999')
    return track_number


def _apply_metadata_patch(media, patch):
    changed = {}
    for req_key, model_field in EDITABLE_FIELDS.items():
        if req_key not in patch:
            continue

        new_val = patch.get(req_key)
        if req_key in ('title', 'artist', 'album'):
            new_val = _normalize_text_field(new_val, req_key)
        elif req_key == 'genre':
            new_val = _normalize_text_field(new_val, req_key, MAX_GENRE_LENGTH)
        elif req_key == 'year':
            new_val = _normalize_year(new_val)
        elif req_key == 'trackNumber':
            new_val = _normalize_track_number(new_val)

        old_val = getattr(media, model_field)
        if old_val != new_val:
            setattr(media, model_field, new_val)
            changed[req_key] = {'from': old_val, 'to': new_val}
    return changed


def _create_metadata_audit(song_id, mode, actor, changes):
    audit = MetadataEditAudit(song_id=song_id, mode=mode, actor=actor)
    audit.changes = changes
    db.session.add(audit)
    return audit


def _effective_cover_source(media):
    if media.manual_cover_id:
        return 'manual'
    return media.cover_source or 'none'


def _validate_cover_upload(file_storage):
    if not file_storage:
        raise ValueError('cover file required')

    content_type = (file_storage.content_type or '').lower()
    filename = (file_storage.filename or '').lower()
    allowed_types = {'image/jpeg', 'image/png'}
    allowed_suffixes = ('.jpg', '.jpeg', '.png')

    if content_type not in allowed_types and not filename.endswith(allowed_suffixes):
        raise ValueError('cover file must be jpg or png')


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
        _validate_cover_upload(file_storage)
        cover_id = save_cover_file(file_storage, source='manual', entity='songs')
        if not cover_id:
            return api_error('Failed to save cover file', BizCode.SERVER_ERROR)

        media.manual_cover_id = cover_id
        media.cover_source = 'manual'
        db.session.commit()
        return api_response(data={
            'id': str(media.id),
            'coverId': cover_id,
            'coverSource': 'manual',
            'coverUrl': f'/api/library/covers/{cover_id}'
        }, message='Song cover uploaded')
    except ValueError as ve:
        db.session.rollback()
        return api_error(str(ve), BizCode.PARAM_ERROR)
    except Exception as e:
        db.session.rollback()
        return api_error(f'Upload cover failed: {e}', BizCode.SERVER_ERROR)


@bp.route('/songs/<int:id>/cover', methods=['DELETE'])
@require_role('admin')
def delete_song_cover(id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error('Song not found', BizCode.NOT_FOUND, 404)

    had_manual_cover = bool(media.manual_cover_id)
    media.manual_cover_id = None
    media.cover_source = 'embedded' if media.cover_id else 'none'

    db.session.commit()

    return api_response(data={
        'id': str(media.id),
        'removedManualCover': had_manual_cover,
        'coverSource': _effective_cover_source(media),
        'coverUrl': f'/api/library/covers/{media.cover_id}' if media.cover_id else None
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
        raw = file.read()
        upload_size = len(raw)
        if len(raw) > 500 * 1024:
            _record('failed', error='file too large (max 500KB)')
            return api_error('file too large (max 500KB)', BizCode.PARAM_ERROR)
        lrc_content = raw.decode('utf-8', errors='replace')
    else:
        payload = request.get_json(silent=True) or {}
        lrc_content = payload.get('lrcContent')
        if lrc_content:
            upload_size = len(lrc_content.encode('utf-8'))

    if not lrc_content or not lrc_content.strip():
        _record('failed', error='lyrics content is empty')
        return api_error('lyrics content is empty', BizCode.PARAM_ERROR)

    lyrics_id = save_lyrics_file(lrc_content)
    media.manual_lyrics_id = lyrics_id
    media.lyrics_source = 'manual'
    db.session.commit()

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
    media.manual_lyrics_id = None
    media.lyrics_source = 'none'
    db.session.commit()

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


def _process_one_upload(file_storage, source, target_path_raw, actor):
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

    try:
        adapter = StorageEngine.get_adapter(source.type, source.config)
        storage_path = dest_path
        if source.type == 'webdav' and hasattr(adapter, 'canonical_path'):
            storage_path = adapter.canonical_path(dest_path)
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
    media.codec = meta.get('codec')
    media.year = meta.get('year')
    media.genre = meta.get('genre')
    media.track_number = meta.get('trackNumber', 0)

    cover_data = meta.get('coverBase64')
    if cover_data:
        cover_id = save_cover_to_cache(cover_data, source='embedded', entity='songs')
        if cover_id:
            media.cover_id = cover_id
            media.cover_source = 'embedded'

    db.session.add(media)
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


@bp.route('/covers/<string:cover_id>', methods=['GET'])
def get_cover_image(cover_id):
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
