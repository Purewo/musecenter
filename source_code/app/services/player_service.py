from flask import Response, stream_with_context, redirect
import json
import requests
from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.services.storage_engine import StorageEngine


def stream_file(track_id, range_header=None, mode='redirect'):
    """ 
    流式传输音频文件 (支持多源 + WebDAV 302 直链优化)
    Args:
        mode: 'redirect' (Default) or 'proxy'
    """
    # 1. 查库获取歌曲信息及 Source ID
    media = db.session.get(MediaFile, track_id)
    if not media:
        return Response("Song not found in library", status=404)

    # 2. 获取对应的 Storage Source 配置
    source = db.session.get(StorageSource, media.source_id)
    if not source:
        if media.source_id == 'default-id':
             return Response("Storage source missing (Legacy data?)", status=502)
        return Response("Storage source not found", status=404)

    # [v3.4.2] Graceful Degradation
    if source.status != 'connected':
        error_resp = {
            "code": 50300,
            "message": f"Storage source '{source.name}' is currently offline.",
            "data": None
        }
        return Response(
            json.dumps(error_resp), 
            status=503, 
            mimetype='application/json'
        )

    # 3. 获取适配器
    try:
        adapter = StorageEngine.get_adapter(source.type, source.config)
    except Exception as e:
        return Response(f"Adapter error: {e}", status=500)

    # 4. 请求流
    # Adapter returns a flask.Response (Local/SMB/FTP) OR a requests.Response (WebDAV)
    upstream = adapter.get_stream_response(media.file_path, range_header)

    # Older upload records used an unqualified path such as /song.flac for
    # WebDAV. Resolve that legacy path against the source root so already
    # uploaded songs remain playable without a manual rescan.
    if source.type == 'webdav' and hasattr(adapter, 'canonical_path'):
        failed_upstream = upstream is None or (
            hasattr(upstream, 'status_code') and upstream.status_code >= 400
        )
        if failed_upstream:
            canonical = adapter.canonical_path(media.file_path)
            if canonical != media.file_path:
                upstream = adapter.get_stream_response(canonical, range_header)
                if upstream is not None and (
                    not hasattr(upstream, 'status_code') or upstream.status_code < 400
                ):
                    media.file_path = canonical
                    db.session.commit()

    if not upstream:
        return Response("Upstream connection failed", status=502)

    # [Case A] Adapter returned a ready-made Flask Response (Local, SMB, FTP)
    # These protocols typically don't return 302 redirects, so they are always proxied by the backend naturally.
    if isinstance(upstream, Response):
        if media.mime_type:
            upstream.headers['Content-Type'] = media.mime_type
        return upstream

    # [Case B] Adapter returned a requests.Response (WebDAV)
    if hasattr(upstream, 'status_code'):
        
        # [Optimization] Handle 302 Found (Direct Link)
        if upstream.status_code in [301, 302, 303, 307, 308]:
            redirect_url = upstream.headers.get('Location')
            
            if mode == 'proxy' and redirect_url:
                # [Proxy Mode] Manually follow redirect and stream through backend
                # This solves CORS issues for audio analysis or internal-only access.
                print(f">>> [Player] Proxy Mode: Following redirect -> {redirect_url[:50]}...")
                try:
                    proxy_headers = {}
                    if range_header: proxy_headers['Range'] = range_header
                    
                    # Create a new request to the target URL
                    # We stream the content from the final destination
                    upstream = requests.get(redirect_url, headers=proxy_headers, stream=True, timeout=20)
                    
                    # Code continues below to stream `upstream` (which is now the resolved response)
                except Exception as e:
                    return Response(f"Proxy redirect failed: {e}", status=502)
            
            elif redirect_url:
                # [Redirect Mode] Default behavior: Send 302 to client
                print(f">>> [Player] 302 HIT! Redirecting Client to: {redirect_url}")
                return redirect(redirect_url)
            else:
                print(f">>> [Player] 302 received but no Location header found.")

        if upstream.status_code >= 400:
            return Response(f"Upstream error: {upstream.status_code}", status=upstream.status_code)

        # Proxy stream (for 200, 206, or followed 302)
        def generate_net():
            for chunk in upstream.iter_content(chunk_size=8192):
                yield chunk

        excluded_headers = ['content-encoding', 'content-length', 'transfer-encoding', 'connection']
        headers = [
            (name, value) for (name, value) in upstream.headers.items()
            if name.lower() not in excluded_headers
        ]
        
        if 'Content-Length' in upstream.headers:
            headers.append(('Content-Length', upstream.headers['Content-Length']))
        if 'Content-Range' in upstream.headers:
             headers.append(('Content-Range', upstream.headers['Content-Range']))

        return Response(
            stream_with_context(generate_net()),
            status=upstream.status_code,
            headers=headers,
            content_type=media.mime_type or upstream.headers.get('Content-Type')
        )
    
    # [Case C] Handle raw file-like objects (Legacy fallback)
    if hasattr(upstream, 'read'): 
        def generate_local():
            with upstream as f:
                while True:
                    chunk = f.read(8192)
                    if not chunk: break
                    yield chunk
        return Response(stream_with_context(generate_local()), mimetype=media.mime_type)

    return Response("Unknown stream type", status=500)
