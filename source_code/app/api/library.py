
from flask import Blueprint, request, current_app, send_file
import threading
from urllib.parse import unquote
from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.metadata_audit import MetadataEditAudit
from app.services.storage_engine import StorageEngine
from app.utils.metadata import parse_audio_metadata
from app.utils.common import api_response, api_error, BizCode
from app.utils.cache import save_cover_to_cache, save_cover_file, get_cover_absolute_path
import math

bp = Blueprint('library', __name__, url_prefix='/api/library')

# [v3.4.4] Enhanced Status
SCAN_STATE = {
    "isScanning": False,
    "currentSourceId": None,
    "processedCount": 0,
    "currentFile": "",
    "errors": []
}

def scan_single_source(app, source_id, source_config, source_type):
    """单源扫描逻辑"""
    try:
        SCAN_STATE["currentSourceId"] = source_id
        
        adapter = StorageEngine.get_adapter(source_type, source_config)
        
        # [v3.5.9] Use Context Manager for persistent connections (SFTP/FTP optimization)
        success, latency, msg = adapter.connect()
        if not success:
            SCAN_STATE["errors"].append(f"Source {source_id} unavailable: {msg}")
            return

        def traverse(path):
            if not SCAN_STATE["isScanning"]: return
            
            try:
                files = adapter.list_files(path)
            except Exception as e:
                # [Fix] Catch and log errors, but don't crash thread
                err_msg = str(e)
                print(f"[Scan Error] Failed to list {path}: {err_msg}")
                # If root fails, it's a critical source error
                if path == '/' or path == adapter.root_path:
                    SCAN_STATE["errors"].append(f"Root scan failed: {err_msg}")
                return

            if not files: return

            for f in files:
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
            SCAN_STATE["currentFile"] = file_info['name']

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
                        SCAN_STATE["processedCount"] += 1
                        return
                
                # ... Proceed with metadata parsing ...

                # [Optimization] Reduce read size for SFTP (10MB -> 2MB is enough for ID3v2/FLAC)
                header_bytes = adapter.read_bytes(full_path, start=0, length=2 * 1024 * 1024)

                if header_bytes:
                    meta = parse_audio_metadata(header_bytes, file_info['name'])
                    
                    # [Smart Scan] Local Deep Scan Fallback
                    if s_type == 'local':
                        is_poor_metadata = (meta.get('title') == file_info['name'])
                        if is_poor_metadata:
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
                        SCAN_STATE["processedCount"] += 1
                    except Exception as e:
                        db.session.rollback()
                        SCAN_STATE["errors"].append(f"DB Error {file_info['name']}")

        # Start traverse with Persistent Session
        with adapter:
             traverse('/')

    except Exception as e:
        print(f"Error scanning source {source_id}: {e}")
        SCAN_STATE["errors"].append(str(e))

def scanner_task(app, target_source_id=None):
    """后台扫描线程"""
    with app.app_context():
        SCAN_STATE["isScanning"] = True
        SCAN_STATE["processedCount"] = 0
        SCAN_STATE["errors"] = []
        SCAN_STATE["currentFile"] = "Initializing..."
        SCAN_STATE["currentSourceId"] = None

        try:
            sources_to_scan = []
            
            if target_source_id:
                src = db.session.get(StorageSource, target_source_id)
                if src: sources_to_scan.append(src)
            else:
                sources_to_scan = StorageSource.query.filter_by(status='connected').all()

            if not sources_to_scan:
                SCAN_STATE["errors"].append("No valid storage sources found.")
            
            for source in sources_to_scan:
                print(f">>> Scanning Source: {source.name} ({source.type})")
                scan_single_source(app, source.id, source.config, source.type)

        except Exception as e:
            print(f"Scanner Task Fatal Error: {e}")
            SCAN_STATE["errors"].append(str(e))
        finally:
            SCAN_STATE["isScanning"] = False
            SCAN_STATE["currentFile"] = "Done"
            SCAN_STATE["currentSourceId"] = None
            print(">>> [Library Scanner] Finished.")

@bp.route('/actions/scan', methods=['POST'])
def start_scan():
    """触发扫描"""
    if SCAN_STATE["isScanning"]:
        return api_error("Scan already in progress", BizCode.SCAN_BUSY)

    data = request.get_json() or {}
    target_id = data.get('targetSourceId')
    
    app = current_app._get_current_object()

    thread = threading.Thread(target=scanner_task, args=(app, target_id))
    thread.daemon = True
    thread.start()

    return api_response(data=None, message="Scanner started")

@bp.route('/status', methods=['GET'])
def get_scan_status():
    return api_response(data=SCAN_STATE)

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
    role = (request.headers.get('X-Role', 'user') or 'user').strip().lower()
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
def update_song_metadata(id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error('Song not found', BizCode.NOT_FOUND, 404)

    payload = request.get_json() or {}
    mode = payload.get('mode', 'db_only')
    patch = payload.get('patch', {})
    actor = request.headers.get('X-Actor', 'default-user')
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
def batch_update_song_metadata():
    payload = request.get_json() or {}
    mode = payload.get('mode', 'db_only')
    ids = payload.get('ids', [])
    patch = payload.get('patch', {})
    actor = request.headers.get('X-Actor', 'default-user')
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
def rollback_song_metadata(id, audit_id):
    media = db.session.get(MediaFile, id)
    if not media:
        return api_error('Song not found', BizCode.NOT_FOUND, 404)

    audit = db.session.get(MetadataEditAudit, audit_id)
    if not audit or audit.song_id != id:
        return api_error('Audit record not found', BizCode.NOT_FOUND, 404)

    actor = request.headers.get('X-Actor', 'default-user')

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


@bp.route('/covers/<string:cover_id>', methods=['GET'])
def get_cover_image(cover_id):
    file_path = get_cover_absolute_path(cover_id)
    if not file_path:
        return "Cover not found", 404
    return send_file(file_path, max_age=86400 * 30)
