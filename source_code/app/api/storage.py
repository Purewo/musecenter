
import uuid
import os
import requests
from flask import Blueprint, current_app, request, Response, stream_with_context, redirect
from app.utils.auth import current_user_role, require_role
from app.utils.common import api_response, api_error, BizCode
from app.utils.crypto import generate_preview_token, verify_preview_token
from app.extensions import db
from app.models.storage import StorageSource
from app.models.media import MediaFile
from app.services.storage_engine import StorageEngine

# Blueprint prefix is now /api/storage
bp = Blueprint('storage', __name__, url_prefix='/api/storage')

VALID_TYPES = ['local', 'smb', 'ftp', 'webdav', 'sftp']

def validate_config(s_type, config):
    """
    [v3.4.1 Validation Logic]
    """
    if s_type not in VALID_TYPES:
        return False, f"Invalid type '{s_type}'. Must be one of {VALID_TYPES}"

    if s_type == 'local':
        if not config.get('path'):
            return False, "Local storage requires 'path'"
    elif s_type == 'smb':
        if not config.get('host'): return False, "SMB requires 'host'"
        # v3.4.3: Browse allows empty share (Discovery), but Save requires it
    elif s_type in ['webdav', 'ftp', 'sftp']:
        if not config.get('host'): return False, f"{s_type.upper()} requires 'host'"
    
    return True, None

# URL: /api/storage/sources
@bp.route('/sources', methods=['GET'], strict_slashes=False)
def get_sources():
    """获取所有存储源 (Masked passwords)"""
    sources = [s.to_dict(safe=True) for s in StorageSource.query.all()]
    if current_user_role() != 'admin':
        for source in sources:
            source.update(config={}, lastError=None)
    response, status = api_response(data=sources)
    response.headers['Cache-Control'] = 'no-store'
    response.vary.add('Authorization')
    return response, status

# URL: /api/storage/sources
@bp.route('/sources', methods=['POST'], strict_slashes=False)
@require_role('admin')
def add_source():
    """添加存储源"""
    data = request.get_json() or {}
    name = data.get('name')
    s_type = str(data.get('type', '')).lower().strip()
    config = data.get('config', {})

    if not all([name, s_type, config]):
        return api_error("Missing required fields", BizCode.PARAM_ERROR)

    # 1. 字段校验
    is_valid, err_msg = validate_config(s_type, config)
    if not is_valid:
        return api_error(f"Validation Failed: {err_msg}", BizCode.PARAM_ERROR)
    
    # SMB requires share for saving (persisting configuration)
    if s_type == 'smb' and not config.get('share'):
        return api_error("SMB requires 'share' for saving", BizCode.PARAM_ERROR)

    # 2. 验证连通性
    try:
        adapter = StorageEngine.get_adapter(s_type, config)
        success, latency, msg = adapter.connect()
        if not success:
            return api_error(f"Connection failed: {msg}", BizCode.AUTH_FAILED)
    except Exception as e:
        return api_error(str(e), BizCode.SERVER_ERROR)

    # 3. 保存
    new_source = StorageSource(
        id=str(uuid.uuid4()),
        name=name,
        type=s_type,
        status='connected',
        config=config # Setter handles encryption
    )
    
    db.session.add(new_source)
    db.session.commit()

    return api_response(data=new_source.to_dict(safe=True))

# URL: /api/storage/sources/<id>
@bp.route('/sources/<source_id>', methods=['DELETE'])
@require_role('admin')
def delete_source(source_id):
    """删除存储源"""
    cleanup = request.args.get('cleanupData', 'true').lower() == 'true'
    
    source = db.session.get(StorageSource, source_id)
    if not source:
        return api_error("Source not found", BizCode.NOT_FOUND, 404)

    if cleanup:
        # 级联删除该源下的所有歌曲
        MediaFile.query.filter_by(source_id=source_id).delete()
    
    db.session.delete(source)
    db.session.commit()
    
    return api_response(message="Deleted")

# URL: /api/storage/sources/test
@bp.route('/sources/test', methods=['POST'])
@require_role('admin')
def test_connection():
    """测试连通性 (不保存)"""
    data = request.get_json() or {}
    s_type = str(data.get('type', '')).lower().strip()
    config = data.get('config', {})
    
    # 1. 字段校验
    is_valid, err_msg = validate_config(s_type, config)
    if not is_valid:
        return api_response(data={
            "success": False,
            "latencyMs": 0,
            "message": f"Validation Failed: {err_msg}"
        })
        
    # SMB requires share for explicit test unless specifically browsing
    if s_type == 'smb' and not config.get('share'):
        return api_response(data={
            "success": False, 
            "latencyMs": 0, 
            "message": "SMB Share required for test connection (use Browse for discovery)"
        })

    try:
        adapter = StorageEngine.get_adapter(s_type, config)
        success, latency, msg = adapter.connect()
        return api_response(data={
            "success": success,
            "latencyMs": latency,
            "message": msg
        })
    except Exception as e:
        return api_response(data={
            "success": False,
            "latencyMs": 0,
            "message": str(e)
        })

# URL: /api/storage/browse
@bp.route('/browse', methods=['POST'], strict_slashes=False)
@require_role('admin')
def browse_storage():
    """
    [v3.4.3] 无状态远程目录浏览 (File Picker)
    [v3.5.5] SMB Discovery: If type='smb' and 'share' is empty, list shares.
    """
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return api_error("a JSON object is required", BizCode.PARAM_ERROR, http_status=400)
    if "sourceId" in data:
        return _browse_saved_webdav(data)

    s_type = str(data.get('type', '')).lower().strip()
    config = data.get('config', {})
    target_path = data.get('targetPath', '/')

    if s_type not in VALID_TYPES:
        return api_error("Invalid storage type", BizCode.PARAM_ERROR)

    # SMB Special: If targetPath is root and no share name, it will list shares (handled by adapter)
    
    try:
        adapter = StorageEngine.get_adapter(s_type, config)
        
        # Call list_files (stateless)
        files = adapter.list_files(target_path)
        
        # [Fix] Check for None to prevent crashes if adapter fails silently
        if files is None:
             raise Exception("Remote returned no response (Check permissions/logs)")

        # Sanitization
        results = []
        for f in files:
            name = f['name']
            # Filter . and .. and hidden files
            if name in ['.', '..'] or name.startswith('.'): 
                continue
            
            # Optional: Filter non-music files (return dir or supported audio or share)
            if f['type'] == 'file':
                ext = os.path.splitext(name)[1].lower()
                if ext not in ['.mp3', '.flac', '.m4a', '.wav', '.ogg', '.wma']:
                    continue

            results.append(f)
            
        return api_response(data=results)

    except Exception as e:
        # Map specific connection errors
        msg = str(e)
        if "Authentication failed" in msg or "Access denied" in msg:
            return api_error("Authentication failed", BizCode.AUTH_FAILED)
        elif "timed out" in msg:
             return api_error("Connection timed out", BizCode.SERVER_ERROR)
             
        return api_error(f"Browse failed: {msg}", BizCode.SERVER_ERROR)


def _browse_saved_webdav(data):
    source_id = data["sourceId"]
    target = data.get("targetPath", "/")
    if (not isinstance(source_id, str) or not isinstance(target, str)
            or len(target) > 1024 or not target.startswith("/")
            or any(ch in target for ch in ("%", ":", "\\", "?", "#"))
            or any(ord(ch) < 32 for ch in target)
            or any(part in (".", "..") for part in target.split("/"))):
        return api_error("invalid sourceId or directory", BizCode.PARAM_ERROR, http_status=400)
    source = db.session.get(StorageSource, source_id)
    if not source or source.type != "webdav":
        return api_error("WebDAV source not found", BizCode.NOT_FOUND, http_status=404)
    target = "/" + "/".join(part for part in target.split("/") if part)
    try:
        adapter = StorageEngine.get_adapter(source.type, source.config)
        entries = adapter.list_files(adapter.canonical_path(target))
        directories = []
        for entry in entries:
            name = entry["name"]
            if entry["type"] != "dir" or name.startswith(".") or not name:
                continue
            if any(ch in name for ch in ("/", "\\", "%", ":", "?", "#")) or any(ord(ch) < 32 for ch in name):
                continue
            directories.append({"name": name, "path": target.rstrip("/") + "/" + name, "type": "dir"})
        return api_response(data=directories)
    except Exception:
        current_app.logger.warning("Saved WebDAV directory listing failed")
        return api_error("WebDAV directory unavailable", BizCode.SOURCE_OFFLINE, http_status=502)

# =========================================================================
#  Preview Sign / Stream (v3.5.7)
# =========================================================================

@bp.route('/preview/sign', methods=['POST'])
@require_role('admin')
def sign_preview_url():
    """
    生成预览 Token
    Request: { type, config, targetPath }
    """
    data = request.get_json() or {}
    if not data.get('type') or not data.get('config') or not data.get('targetPath'):
        return api_error("Missing parameters", BizCode.PARAM_ERROR)
    
    token = generate_preview_token(data, expiration=600) # 10 min
    
    host_url = request.host_url.rstrip('/')
    if host_url.startswith('http://'):
        host_url = 'https://' + host_url[len('http://'):]
    stream_url = f"{host_url}/api/storage/preview/stream?token={token}"
    
    return api_response(data={
        "token": token,
        "expiresIn": 600,
        "streamUrl": stream_url
    })

@bp.route('/preview/stream', methods=['GET'])
def preview_stream():
    """
    通过 Token 预览流 (无需数据库)
    Query: token, mode
    """
    token = request.args.get('token')
    mode = request.args.get('mode', 'redirect')
    
    if not token:
        return Response("Token required", status=401)
    
    data = verify_preview_token(token, max_age=600)
    if not data:
        return Response("Invalid or expired token", status=401)
        
    s_type = data.get('type')
    config = data.get('config')
    path = data.get('targetPath')
    
    try:
        adapter = StorageEngine.get_adapter(s_type, config)
        range_header = request.headers.get('Range')
        
        # Upstream can be a Flask Response (SMB/Local/FTP) or Requests Response (WebDAV)
        upstream = adapter.get_stream_response(path, range_header)
        
        resp = None
        
        # [Case A] Requests Response (WebDAV) - Needs wrapping or redirecting
        if hasattr(upstream, 'status_code'):
             # [Optimization] Handle 302 Found (Direct Link)
            if upstream.status_code in [301, 302, 303, 307, 308]:
                redirect_url = upstream.headers.get('Location')
                
                if mode == 'proxy' and redirect_url:
                    print(f">>> [Storage] Proxy Mode: Following redirect -> {redirect_url[:50]}...")
                    try:
                        headers = {}
                        if range_header: headers['Range'] = range_header
                        upstream = requests.get(redirect_url, headers=headers, stream=True, timeout=20)
                    except Exception as e:
                        return Response(f"Proxy redirect failed: {e}", status=502)
                        
                elif redirect_url:
                    print(f">>> [Storage] Preview Redirect: {redirect_url}")
                    return redirect(redirect_url)

            if upstream.status_code >= 400:
                return Response(f"Upstream error: {upstream.status_code}", status=upstream.status_code)

            def generate():
                for chunk in upstream.iter_content(chunk_size=8192):
                    yield chunk
            
            # Forward essential headers
            headers = {
                k: v for k, v in upstream.headers.items()
                if k.lower() not in ['content-encoding', 'content-length', 'transfer-encoding', 'connection']
            }
            if 'Content-Length' in upstream.headers:
                headers['Content-Length'] = upstream.headers['Content-Length']
            if 'Content-Range' in upstream.headers:
                headers['Content-Range'] = upstream.headers['Content-Range']
                
            resp = Response(
                stream_with_context(generate()),
                status=upstream.status_code,
                headers=headers,
                mimetype=upstream.headers.get('Content-Type', 'application/octet-stream')
            )
            
        # [Case B] Flask Response (SMB/Local/FTP) - Already wrapped
        elif isinstance(upstream, Response):
            resp = upstream
        else:
            return Response("Unknown upstream response type", status=502)

        # Force correct MIME type for audio playback if upstream is generic
        # (Browsers are strict about Content-Type for range requests)
        if not resp.mimetype or resp.mimetype == 'application/octet-stream':
            ext = os.path.splitext(path)[1].lower()
            if ext == '.mp3': resp.headers['Content-Type'] = 'audio/mpeg'
            elif ext == '.flac': resp.headers['Content-Type'] = 'audio/flac'
            elif ext == '.m4a': resp.headers['Content-Type'] = 'audio/mp4'
            
        return resp
        
    except Exception as e:
        return Response(f"Preview Error: {e}", status=500)
