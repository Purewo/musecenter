"""Bounded, token-scoped HTTP transfer for MCP music uploads.

Music bytes travel over this HTTP endpoint and never through an MCP tool result.
The MCP tool only creates a short-lived manifest and commits uploaded files.
"""
import copy
import hashlib
import json
import os
import re
import tempfile
import threading
import uuid
from datetime import datetime, timedelta, timezone

from flask import Blueprint, jsonify, request
from sqlalchemy.orm.exc import StaleDataError
from werkzeug.datastructures import FileStorage
from werkzeug.exceptions import RequestEntityTooLarge

from app.extensions import db
from app.mcp.security import AgentError, authenticate, fail
from app.mcp.tools import register_upload_tool, upload_session
from app.models.agent import AgentUploadSession
from app.models.storage import StorageSource
from app.services.library_uploads import ALLOWED_AUDIO_EXTENSIONS, process_mcp_upload
from app.services.storage_engine import StorageEngine


upload_bp = Blueprint('mcp_upload', __name__)
MAX_FILES = 20
MAX_FILE_BYTES = 64 * 1024 * 1024
MAX_BATCH_BYTES = 128 * 1024 * 1024
SESSION_TTL = timedelta(minutes=30)
TRANSFER_LEASE = timedelta(minutes=10)
WRITABLE_SOURCE_TYPES = {'local', 'webdav'}
_LOCKS = {}
_LOCKS_GUARD = threading.Lock()


def _reply(data, status=200):
    return jsonify({'code': 0, 'message': 'ok', 'data': data}), status


@upload_bp.before_request
def _boundary():
    request.max_content_length = MAX_FILE_BYTES
    origin = request.headers.get('Origin')
    if origin:
        from urllib.parse import urlsplit
        parsed, own = urlsplit(origin), urlsplit(request.host_url)
        if (parsed.scheme, parsed.netloc) != (own.scheme, own.netloc) or parsed.path not in ('', '/'):
            fail('origin_forbidden', 403)


@upload_bp.errorhandler(AgentError)
def _agent_error(exc):
    db.session.rollback()
    return jsonify({'code': exc.code, 'message': exc.code, 'data': None}), exc.status


@upload_bp.errorhandler(RequestEntityTooLarge)
def _too_large(_exc):
    db.session.rollback()
    return jsonify({'code': 'upload_too_large', 'message': 'upload_too_large', 'data': None}), 413


def _manifest(session):
    return copy.deepcopy(session.manifest or {'schema_version': 1, 'files': []})


def _file_record(manifest, file_id):
    for item in manifest.get('files', []):
        if item.get('file_id') == file_id:
            return item
    return None


def _temp_path(session_id, file_id):
    try:
        session_key = str(uuid.UUID(str(session_id)))
        file_key = str(uuid.UUID(str(file_id)))
    except (ValueError, TypeError, AttributeError):
        fail('invalid_upload_id')
    return os.path.join(tempfile.gettempdir(), f'musecenter-mcp-{session_key}-{file_key}.part')


def _safe_remove(path):
    try:
        os.remove(path)
    except FileNotFoundError:
        pass
    except OSError:
        # A later expired-session cleanup will retry; never expose OS paths.
        pass


def _cleanup_session(session):
    for item in (session.manifest or {}).get('files', []):
        try:
            _safe_remove(_temp_path(session.id, item.get('file_id')))
        except AgentError:
            continue


def _scoped_session(ctx, session_id):
    ctx.require('music.upload')
    owned = AgentUploadSession.query.filter_by(
        id=session_id, token_id=ctx.token.id, user_id=ctx.user.id,
    ).first()
    if not owned:
        fail('session_not_found', 404)
    if owned.expires_at <= datetime.utcnow():
        _cleanup_session(owned)
        fail('session_expired', 404)
    return upload_session(ctx, session_id)


def _is_within(root, candidate):
    try:
        root_norm = os.path.normcase(os.path.realpath(root))
        candidate_norm = os.path.normcase(os.path.realpath(candidate))
        return os.path.commonpath((root_norm, candidate_norm)) == root_norm
    except (OSError, ValueError):
        return False


def _check_local_path(source, adapter, target_path, filename=None):
    if source.type != 'local':
        return
    try:
        root = os.path.realpath(adapter.root_path)
        directory = adapter._resolve_path(target_path)
    except Exception:
        fail('unsafe_destination', 400)
    if not _is_within(root, directory) or not os.path.isdir(os.path.realpath(directory)):
        fail('unsafe_destination', 400)
    if filename is not None:
        final_path = os.path.join(directory, filename)
        if os.path.islink(final_path) or not _is_within(root, final_path):
            fail('unsafe_destination', 400)


def _source_target(ctx, source_id, target_path, *, probe=False, filename=None):
    target = ctx.destination(source_id, target_path)
    source = db.session.get(StorageSource, source_id)
    if not source:
        fail('source_not_found', 404)
    if source.type not in WRITABLE_SOURCE_TYPES:
        fail('source_not_writable', 400)
    try:
        adapter = StorageEngine.get_adapter(source.type, source.config)
        _check_local_path(source, adapter, target, filename)
        if probe and source.type == 'webdav':
            adapter.list_files(target)
    except AgentError:
        raise
    except Exception:
        fail('destination_unavailable', 409)
    return source, adapter, target


def _probe_target(source, adapter, target):
    try:
        if source.type == 'local':
            if not os.path.isdir(os.path.realpath(adapter._resolve_path(target))):
                fail('destination_unavailable', 409)
        else:
            adapter.list_files(target)
    except AgentError:
        raise
    except Exception:
        fail('destination_unavailable', 409)


def _validate_filename(name):
    try:
        encoded_length = len(name.encode('utf-8')) if isinstance(name, str) else MAX_FILE_BYTES + 1
    except UnicodeEncodeError:
        fail('invalid_filename')
    if (not isinstance(name, str) or not name or name != name.strip()
            or encoded_length > 255
            or any(c in name for c in ('/', '\\', '%', ':', '\x00'))
            or any(ord(c) < 32 or ord(c) == 127 for c in name)
            or name in ('.', '..') or os.path.basename(name) != name):
        fail('invalid_filename')
    extension = os.path.splitext(name)[1].lower()
    if extension not in ALLOWED_AUDIO_EXTENSIONS:
        fail('unsupported_audio_format')
    return name


def _validate_manifest_files(files, source_id, target, ctx):
    if not isinstance(files, list) or not 1 <= len(files) <= MAX_FILES:
        fail('invalid_file_manifest')
    output, total = [], 0
    seen = set()
    for raw in files:
        if not isinstance(raw, dict) or set(raw) != {'name', 'size', 'sha256'}:
            fail('invalid_file_manifest')
        name = _validate_filename(raw['name'])
        size, digest = raw['size'], raw['sha256']
        if type(size) is not int or not 1 <= size <= MAX_FILE_BYTES:
            fail('invalid_file_size')
        if not isinstance(digest, str) or not re.fullmatch(r'[0-9a-fA-F]{64}', digest):
            fail('invalid_file_checksum')
        key = name.casefold()
        if key in seen:
            fail('duplicate_filename')
        seen.add(key)
        total += size
        if total > MAX_BATCH_BYTES:
            fail('batch_too_large')
        ctx.destination(source_id, target.rstrip('/') + '/' + name)
        output.append({
            'file_id': str(uuid.uuid4()), 'filename': name, 'size': size,
            'sha256': digest.lower(), 'status': 'pending', 'bytes_received': 0,
            'result': None, 'last_error': None,
        })
    return output, total


def _refresh_state(session, manifest):
    statuses = [item.get('status') for item in manifest.get('files', [])]
    if statuses and all(status == 'committed' for status in statuses):
        session.state = 'completed'
    elif any(status == 'committed' for status in statuses):
        session.state = 'partial'
    else:
        session.state = 'pending'


def _prepare(ctx, args):
    ctx.require('music.upload')
    source, adapter, target = _source_target(ctx, args['source_id'], args['target_path'])
    _probe_target(source, adapter, target)
    files, total = _validate_manifest_files(args.get('files'), source.id, target, ctx)
    active = AgentUploadSession.query.filter_by(
        token_id=ctx.token.id, user_id=ctx.user.id,
    ).filter(AgentUploadSession.expires_at > datetime.utcnow()).filter(
        AgentUploadSession.state.in_(['pending', 'partial', 'committing']),
    ).count()
    if active >= 5:
        fail('upload_session_limit', 409)
    session = AgentUploadSession(
        token_id=ctx.token.id, user_id=ctx.user.id, source_id=source.id,
        target_path=target, expires_at=datetime.utcnow() + SESSION_TTL,
        state='pending', manifest={'schema_version': 1, 'files': files},
    )
    db.session.add(session)
    db.session.flush()
    return {
        'session_id': session.id, 'state': session.state,
        'expires_at': session.expires_at.isoformat() + 'Z',
        'total_bytes': total,
        'files': [{
            'file_id': item['file_id'], 'name': item['filename'], 'size': item['size'],
            'upload_url': f"/api/mcp/upload-sessions/{session.id}/files/{item['file_id']}",
        } for item in files],
    }


def _session_status(ctx, session_id):
    session = _scoped_session(ctx, session_id)
    manifest = _manifest(session)
    files = []
    for item in manifest.get('files', []):
        received = item.get('bytes_received', 0)
        if item.get('status') == 'uploading':
            try:
                received = min(item['size'], os.path.getsize(_temp_path(session.id, item['file_id'])))
            except OSError:
                received = 0
        elif item.get('status') in ('uploaded', 'committed'):
            received = item['size']
        files.append({
            'file_id': item['file_id'], 'name': item['filename'], 'size': item['size'],
            'status': item['status'], 'bytes_received': received,
            'result': item.get('result'), 'error': item.get('last_error'),
        })
    return _reply({'session_id': session.id, 'state': session.state, 'files': files})


def _file_digest(path):
    digest = hashlib.sha256()
    size = 0
    with open(path, 'rb') as stream:
        while True:
            chunk = stream.read(64 * 1024)
            if not chunk:
                break
            size += len(chunk)
            digest.update(chunk)
    return size, digest.hexdigest()


def _valid_audio_header(path, filename):
    extension = os.path.splitext(filename)[1].lower()
    with open(path, 'rb') as stream:
        header = stream.read(12)
    if extension == '.mp3':
        return header.startswith(b'ID3') or (len(header) >= 2 and header[0] == 0xff and header[1] & 0xe0 == 0xe0)
    if extension == '.flac':
        return header.startswith(b'fLaC')
    if extension == '.wav':
        return len(header) >= 12 and header[:4] == b'RIFF' and header[8:12] == b'WAVE'
    if extension == '.m4a':
        return len(header) >= 8 and header[4:8] == b'ftyp'
    return False


def _set_file(session, file_id, **values):
    manifest = _manifest(session)
    item = _file_record(manifest, file_id)
    if not item:
        fail('upload_file_not_found', 404)
    item.update(values)
    session.manifest = manifest
    return item, manifest


def _commit_progress(session):
    try:
        db.session.commit()
    except StaleDataError:
        db.session.rollback()
        fail('session_changed', 409)


def _upload_file(session_id, file_id):
    ctx = authenticate()
    ctx.require('music.upload')
    session = _scoped_session(ctx, session_id)
    source, adapter, target = _source_target(
        ctx, session.source_id, session.target_path, filename=None,
    )
    if session.state in ('cancelled', 'completed'):
        manifest = _manifest(session)
        item = _file_record(manifest, file_id)
        if item and item.get('status') == 'committed':
            return _reply({'file_id': file_id, 'status': 'committed', 'bytes_received': item['size'], 'replayed': True})
        fail('session_closed', 409)
    manifest = _manifest(session)
    item = _file_record(manifest, file_id)
    if not item:
        fail('upload_file_not_found', 404)
    ctx.destination(source.id, target.rstrip('/') + '/' + item['filename'])
    _check_local_path(source, adapter, target, item['filename'])
    if request.content_length is None:
        fail('content_length_required', 411)
    if request.content_length != item['size']:
        fail('upload_size_mismatch', 400)
    temp_path = _temp_path(session.id, file_id)
    if item['status'] == 'committed':
        return _reply({'file_id': file_id, 'status': 'committed', 'bytes_received': item['size'], 'replayed': True})
    if item['status'] == 'uploaded' and os.path.isfile(temp_path):
        try:
            size, digest = _file_digest(temp_path)
            if size == item['size'] and digest == item['sha256']:
                return _reply({'file_id': file_id, 'status': 'uploaded', 'bytes_received': size, 'replayed': True})
        except OSError:
            pass
        _safe_remove(temp_path)
    if item['status'] == 'uploading':
        try:
            size, digest = _file_digest(temp_path)
            if size == item['size'] and digest == item['sha256']:
                _set_file(session, file_id, status='uploaded', bytes_received=size,
                          started_at=None, last_error=None)
                _commit_progress(session)
                return _reply({'file_id': file_id, 'status': 'uploaded', 'bytes_received': size, 'replayed': True})
        except OSError:
            size = 0
        started_at = item.get('started_at')
        if started_at:
            try:
                started = datetime.fromisoformat(started_at.replace('Z', '+00:00'))
                if datetime.now(timezone.utc) - started < TRANSFER_LEASE:
                    fail('upload_in_progress', 409)
            except ValueError:
                pass
        _safe_remove(temp_path)
    elif os.path.exists(temp_path):
        _safe_remove(temp_path)

    if session.state == 'committing':
        fail('commit_in_progress', 409)
    _set_file(session, file_id, status='uploading', started_at=datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'),
              bytes_received=0, last_error=None)
    _commit_progress(session)
    received, digest = 0, hashlib.sha256()
    try:
        with open(temp_path, 'xb') as output:
            while True:
                chunk = request.stream.read(64 * 1024)
                if not chunk:
                    break
                received += len(chunk)
                if received > item['size']:
                    raise ValueError('upload_size_mismatch')
                output.write(chunk)
                digest.update(chunk)
            output.flush()
            os.fsync(output.fileno())
        if received != item['size']:
            raise ValueError('upload_size_mismatch')
        if digest.hexdigest() != item['sha256']:
            raise ValueError('upload_checksum_mismatch')
        if not _valid_audio_header(temp_path, item['filename']):
            raise ValueError('invalid_audio_content')
    except ValueError as exc:
        _safe_remove(temp_path)
        code = str(exc) if str(exc) in ('upload_size_mismatch', 'upload_checksum_mismatch', 'invalid_audio_content') else 'upload_invalid'
        db.session.refresh(session)
        _set_file(session, file_id, status='pending', bytes_received=0, started_at=None, last_error=code)
        _commit_progress(session)
        fail(code, 400)
    except OSError:
        _safe_remove(temp_path)
        db.session.refresh(session)
        _set_file(session, file_id, status='pending', bytes_received=0, started_at=None, last_error='transfer_io_error')
        _commit_progress(session)
        fail('transfer_io_error', 503)
    db.session.refresh(session)
    _set_file(session, file_id, status='uploaded', bytes_received=received, started_at=None, last_error=None)
    _commit_progress(session)
    return _reply({'file_id': file_id, 'status': 'uploaded', 'bytes_received': received})


@upload_bp.route('/api/mcp/upload-sessions/<string:session_id>', methods=['GET'])
def upload_status(session_id):
    return _session_status(authenticate(), session_id)


@upload_bp.route('/api/mcp/upload-sessions/<string:session_id>/files/<string:file_id>', methods=['PUT'])
def upload_bytes(session_id, file_id):
    return _upload_file(session_id, file_id)


def _binding(ctx, session, args):
    target = ctx.destination(args['source_id'], args['target_path'])
    if session.source_id != args['source_id'] or session.target_path != target:
        fail('session_destination_mismatch', 403)
    return target


def _safe_success(payload, item):
    return {
        'song_id': str(payload['id']), 'filename': item['filename'],
        'size': item['size'], 'status': 'committed',
    }


def _failure_code(error):
    text = str(error or '').lower()
    if 'duplicate destination check failed' in text:
        return 'storage_read_failed'
    if 'duplicate destination' in text or 'file already exists' in text:
        return 'duplicate_destination'
    if 'checksum mismatch' in text:
        return 'upload_checksum_mismatch'
    if 'unsupported format' in text:
        return 'unsupported_audio_format'
    return 'storage_write_failed'


def _retryable(code):
    return code not in {
        'duplicate_destination', 'upload_checksum_mismatch',
        'unsupported_audio_format', 'staged_file_invalid',
    }


def _commit_lock(session_id):
    with _LOCKS_GUARD:
        return _LOCKS.setdefault(session_id, threading.Lock())


def _commit(ctx, args):
    ctx.require('music.upload')
    session_id = args['session_id']
    with _commit_lock(session_id):
        session = _scoped_session(ctx, session_id)
        target = _binding(ctx, session, args)
        if session.state == 'cancelled':
            fail('session_closed', 409)
        if session.state == 'completed':
            manifest = _manifest(session)
            return {'session_id': session.id, 'state': 'completed', 'files': [
                item.get('result') or {'filename': item['filename'], 'status': item['status']}
                for item in manifest.get('files', [])
            ], 'replayed': True}
        if session.state == 'committing':
            started_at = (_manifest(session)).get('commit_started_at')
            if started_at:
                try:
                    started = datetime.fromisoformat(started_at.replace('Z', '+00:00'))
                    if datetime.now(timezone.utc) - started < TRANSFER_LEASE:
                        fail('commit_in_progress', 409)
                except ValueError:
                    pass
        source, adapter, target = _source_target(ctx, session.source_id, target)
        _probe_target(source, adapter, target)
        manifest = _manifest(session)
        manifest['commit_started_at'] = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')
        session.manifest = manifest
        session.state = 'committing'
        _commit_progress(session)
        try:
            for item in _manifest(session).get('files', []):
                session = db.session.merge(session)
                manifest = _manifest(session)
                item = _file_record(manifest, item['file_id'])
                if item['status'] == 'committed':
                    _safe_remove(_temp_path(session.id, item['file_id']))
                    continue
                if item['status'] != 'uploaded':
                    continue
                staged = _temp_path(session.id, item['file_id'])
                try:
                    staged_size, staged_digest = _file_digest(staged)
                except OSError:
                    _set_file(session, item['file_id'], status='pending', bytes_received=0,
                              last_error='staged_file_missing')
                    _commit_progress(session)
                    continue
                if staged_size != item['size'] or staged_digest != item['sha256'] or not _valid_audio_header(staged, item['filename']):
                    _safe_remove(staged)
                    _set_file(session, item['file_id'], status='pending', bytes_received=0,
                              last_error='staged_file_invalid')
                    _commit_progress(session)
                    continue
                ctx.destination(source.id, target.rstrip('/') + '/' + item['filename'])
                _check_local_path(source, adapter, target, item['filename'])
                stream = open(staged, 'rb')
                file_storage = FileStorage(stream=stream, filename=item['filename'],
                                           content_type='application/octet-stream')

                def mark_committed(payload, _media, file_id=item['file_id']):
                    current_manifest = _manifest(session)
                    current_item = _file_record(current_manifest, file_id)
                    if current_item and current_item['status'] != 'committed':
                        current_item['status'] = 'committed'
                        current_item['bytes_received'] = current_item['size']
                        current_item['result'] = _safe_success(payload, current_item)
                        current_item['last_error'] = None
                    session.manifest = current_manifest
                    session.state = 'committing'

                try:
                    success, failed = process_mcp_upload(
                        file_storage, source, target, f'mcp:{ctx.token.id}',
                        expected_sha256=item['sha256'], before_commit=mark_committed,
                    )
                finally:
                    stream.close()
                if success:
                    _safe_remove(staged)
                else:
                    db.session.refresh(session)
                    current_manifest = _manifest(session)
                    current_item = _file_record(current_manifest, item['file_id'])
                    if current_item['status'] != 'committed':
                        current_item['last_error'] = _failure_code(failed.get('error'))
                        session.manifest = current_manifest
                        _commit_progress(session)
        except Exception:
            db.session.rollback()
            try:
                fresh = AgentUploadSession.query.filter_by(
                    id=session_id, token_id=ctx.token.id, user_id=ctx.user.id,
                ).first()
                if fresh and fresh.state == 'committing':
                    current_manifest = _manifest(fresh)
                    current_manifest.pop('commit_started_at', None)
                    _refresh_state(fresh, current_manifest)
                    fresh.manifest = current_manifest
                    db.session.commit()
            except Exception:
                db.session.rollback()
            raise
        db.session.refresh(session)
        final_manifest = _manifest(session)
        final_manifest.pop('commit_started_at', None)
        _refresh_state(session, final_manifest)
        session.manifest = final_manifest
        _commit_progress(session)
        results = []
        for item in final_manifest.get('files', []):
            if item['status'] == 'committed':
                results.append(item['result'])
            elif item['status'] == 'uploaded':
                error = item.get('last_error') or 'storage_write_failed'
                results.append({'filename': item['filename'], 'status': 'failed',
                                'error': error, 'retryable': _retryable(error)})
            else:
                results.append({'filename': item['filename'], 'status': 'pending',
                                'error': item.get('last_error') or 'file_not_uploaded', 'retryable': True})
        return {'session_id': session.id, 'state': session.state, 'files': results}


def _cancel(ctx, args):
    ctx.require('music.upload')
    session = _scoped_session(ctx, args['session_id'])
    _binding(ctx, session, args)
    if session.state == 'completed':
        fail('session_already_completed', 409)
    if session.state == 'cancelled':
        return {'session_id': session.id, 'state': 'cancelled', 'replayed': True}
    if session.state == 'committing':
        started_at = (_manifest(session)).get('commit_started_at')
        if started_at:
            try:
                started = datetime.fromisoformat(started_at.replace('Z', '+00:00'))
                if datetime.now(timezone.utc) - started < TRANSFER_LEASE:
                    fail('commit_in_progress', 409)
            except ValueError:
                pass
    session.state = 'cancelled'
    _commit_progress(session)
    _cleanup_session(session)
    return {'session_id': session.id, 'state': 'cancelled'}


def init_app(app):
    properties = {
        'files': {
            'type': 'array', 'maxItems': MAX_FILES,
            'items': {'type': 'object', 'properties': {
                'name': {'type': 'string', 'maxLength': 255},
                'size': {'type': 'integer'}, 'sha256': {'type': 'string', 'maxLength': 64},
            }, 'required': ['name', 'size', 'sha256'], 'additionalProperties': False},
        },
    }
    register_upload_tool(app, 'music_upload_prepare', properties, ['files'], _prepare)
    register_upload_tool(app, 'music_upload_commit', {
        'session_id': {'type': 'string', 'maxLength': 36},
    }, ['session_id'], _commit)
    register_upload_tool(app, 'music_upload_cancel', {
        'session_id': {'type': 'string', 'maxLength': 36},
    }, ['session_id'], _cancel)
    app.register_blueprint(upload_bp)
