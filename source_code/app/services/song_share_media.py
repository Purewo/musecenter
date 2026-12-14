"""Restricted facade over existing storage streams; never exposes storage URLs."""
import ipaddress
import re
import socket
import logging
import time
from urllib.parse import urljoin, urlsplit, unquote

import requests
from flask import Response, has_request_context, request, redirect
from werkzeug.http import parse_range_header
from urllib3.exceptions import ReadTimeoutError, ProtocolError

from app.services import song_share_service as shares
from app.services.media_range import byte_range
from app.services.storage_engine import StorageEngine

REDIRECTS = {301, 302, 303, 307, 308}
logger = logging.getLogger(__name__)


def _interruption_kind(error):
    # requests wraps urllib3 read failures inside ConnectionError.args. Inspect
    # types only: exception text can contain credentials and signed URLs.
    pending, seen = [error], set()
    kinds = set()
    while pending and len(seen) < 16:
        item = pending.pop()
        if not isinstance(item, BaseException) or id(item) in seen:
            continue
        seen.add(id(item))
        if isinstance(item, (requests.exceptions.ReadTimeout, ReadTimeoutError, TimeoutError)):
            kinds.add('upstream_read_timeout')
        if isinstance(item, (requests.exceptions.ChunkedEncodingError, ProtocolError)):
            kinds.add('upstream_truncated')
        pending.extend([item.__cause__, item.__context__, *item.args])
    if 'upstream_read_timeout' in kinds:
        return 'upstream_read_timeout'
    return 'upstream_truncated' if 'upstream_truncated' in kinds else 'upstream_read_error'


def _close(resource):
    if resource is not None:
        try:
            resource.close()
        except Exception:
            pass


def _next_data(iterator):
    for chunk in iterator:
        if chunk:
            return chunk
    return b''


def _unavailable(status=502):
    if status == 404:
        return shares.ShareError(404, 40401, '歌曲不可用')
    if status == 503:
        return shares.ShareError(503, 50300, '歌曲暂不可用')
    return shares.ShareError(502, 50200, '歌曲暂不可用')


def _redirect_target(base, location):
    if not isinstance(location, str) or len(location) > 8192 or '\\' in location or any(ord(c) <= 32 for c in location):
        raise _unavailable()
    target = urljoin(base, location)
    parsed = urlsplit(target)
    original = urlsplit(base)
    if (parsed.scheme not in {'http', 'https'} or not parsed.hostname or parsed.username
            or parsed.password or parsed.fragment or (original.scheme == 'https' and parsed.scheme != 'https')):
        raise _unavailable()
    port = parsed.port or (443 if parsed.scheme == 'https' else 80)
    origin = (parsed.scheme, parsed.hostname.lower(), port)
    old_origin = (original.scheme, (original.hostname or '').lower(), original.port or (443 if original.scheme == 'https' else 80))
    if origin != old_origin:
        # A trusted configured source may be private. Cross-origin redirects may
        # only point to public hosts, never localhost/LAN/metadata destinations.
        host = parsed.hostname.lower().rstrip('.')
        if host == 'localhost' or host.endswith(('.localhost', '.local', '.internal')):
            raise _unavailable()
        addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        if not addresses or any(not ipaddress.ip_address(a[4][0]).is_global for a in addresses):
            raise _unavailable()
    return target


def _follow_redirects(upstream, range_header):
    """Separate session: no adapter auth, cookies, netrc or recipient credentials."""
    session = None
    try:
        if upstream.status_code not in REDIRECTS:
            return upstream, None
        session = requests.Session()
        session.trust_env = False
        for _ in range(3):
            if upstream.status_code not in REDIRECTS:
                return upstream, session
            target = _redirect_target(upstream.url, upstream.headers.get('Location'))
            _close(upstream)
            headers = {'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache'}
            if range_header:
                headers['Range'] = range_header
            session.cookies.clear()
            upstream = session.get(target, headers=headers, stream=True,
                                   allow_redirects=False, timeout=(5, 15))
        if upstream.status_code in REDIRECTS:
            raise _unavailable()
        return upstream, session
    except Exception:
        _close(upstream)
        _close(session)
        raise


def _headers(upstream, range_header):
    """Strict byte headers only. Never forward Location, cookies, paths or tokens."""
    status = upstream.status_code
    headers = {}
    if status not in {200, 206, 416}:
        raise _unavailable(404 if status == 404 else 503 if status in {501, 503} else 502)
    if upstream.headers.get('Content-Encoding', 'identity').lower() not in {'', 'identity'}:
        raise _unavailable()
    length = upstream.headers.get('Content-Length')
    if length is not None:
        if not re.fullmatch(r'[0-9]{1,19}', length):
            raise _unavailable()
        headers['Content-Length'] = str(int(length))
    if status == 206:
        match = re.fullmatch(r'bytes ([0-9]{1,19})-([0-9]{1,19})/([0-9]{1,19})', upstream.headers.get('Content-Range', ''))
        if not match or not range_header:
            raise _unavailable()
        start, end, total = map(int, match.groups())
        bounds = byte_range(total, range_header)
        if not bounds or not bounds[2] or (start, end + 1) != bounds[:2] or not 0 <= start <= end < total:
            raise _unavailable()
        if length is not None and int(length) != end - start + 1:
            raise _unavailable()
        headers.update({'Content-Range': f'bytes {start}-{end}/{total}', 'Content-Length': str(end - start + 1)})
    if status == 416:
        match = re.fullmatch(r'bytes \*/([0-9]{1,19})', upstream.headers.get('Content-Range', ''))
        if not match or not range_header or byte_range(int(match[1]), range_header) is not None:
            raise _unavailable()
        headers.update({'Content-Range': f'bytes */{int(match[1])}', 'Content-Length': '0'})
    # Only advertise upstream seek support when it is actually declared.
    if (upstream.headers.get('Accept-Ranges', '').lower() == 'bytes' and not (range_header and status == 200)) or status in {206, 416}:
        headers['Accept-Ranges'] = 'bytes'
    return headers


def _public_direct_target(upstream, source_url, config):
    """Only verified credential-free cross-origin HTTPS redirect capabilities.

    Source URLs (which may embed storage credentials) are never exported.
    DNS is checked again for the final URL; browser resolution remains external.
    """
    target = upstream.url
    parsed, source = urlsplit(target), urlsplit(source_url)
    if parsed.scheme != 'https' or parsed.hostname == source.hostname:
        return None
    decoded = unquote(target)
    for key, value in config.items():
        if (any(word in key.lower() for word in ('password', 'secret', 'token', 'username', 'login', 'authorization'))
                and isinstance(value, str) and value and value in decoded):
            return None
    # Force the existing cross-origin public-address check even for a final hop.
    return _redirect_target('https://direct-validation.invalid/', target)


def _stream_media(grant, validate, expired, range_header=None, head=False, complete=False, strict=True, prefer_redirect=False):
    """The caller resolves the grant first; no song/path/mode override is accepted."""
    upstream, session, iterator = None, None, None
    response_owned = False
    disconnected = request.environ.get('musecenter.client_disconnected') if has_request_context() else None
    try:
        if range_header:
            if len(range_header) > 4096:
                raise shares.ShareError(400, 40000, '请求无效')
            parsed = parse_range_header(range_header)
            if parsed is None or parsed.units != 'bytes' or len(parsed.ranges) != 1:
                range_header = None
        if head:
            range_header = None
        adapter = StorageEngine.get_adapter(grant.source.type, grant.source.config)
        upstream = adapter.get_stream_response(grant.song.file_path, range_header)
        # Legacy WebDAV upload paths are resolved read-only: never invalidate the
        # parent's target fingerprint by committing a canonicalized file_path.
        if (grant.source.type == 'webdav' and (upstream is None or upstream.status_code == 404)
                and hasattr(adapter, 'canonical_path')):
            canonical = adapter.canonical_path(grant.song.file_path)
            if canonical != grant.song.file_path:
                _close(upstream)
                upstream = adapter.get_stream_response(canonical, range_header)
        if upstream is None:
            raise _unavailable()
        source_url = None
        if (prefer_redirect and not complete and grant.source.type == 'webdav'
                and not isinstance(upstream, Response) and upstream.status_code in REDIRECTS):
            source_url = upstream.url
        if not isinstance(upstream, Response):
            upstream, session = _follow_redirects(upstream, range_header)
        headers = _headers(upstream, range_header)
        status = upstream.status_code
        direct_url = None
        if source_url and status in {200, 206}:
            try:
                direct_url = _public_direct_target(upstream, source_url, grant.source.config)
            except Exception:
                pass  # Public direct eligibility failure leaves the verified proxy open.
        if complete:
            if status != 200 or upstream.headers.get('Content-Range') or not headers.get('Content-Length') or int(headers['Content-Length']) <= 0:
                raise shares.ShareError(422, 42200, '无法确认完整长度')
            if int(headers['Content-Length']) > 256 * 1024 * 1024:
                raise shares.ShareError(413, 41300, '歌曲超过缓存上限')
        mime = grant.song.mime_type or ''
        # Treat stored MIME as data too; no arbitrary executable content type.
        mime = mime if re.fullmatch(r'audio/[a-zA-Z0-9.+-]+', mime) else 'application/octet-stream'
        if not head and status != 416:
            iterator = iter(upstream.response) if isinstance(upstream, Response) else iter(upstream.iter_content(chunk_size=65536))
            # Open/read failures must fail before a success response is sent.
            first = _next_data(iterator)
            if not first and headers.get('Content-Length') != '0':
                raise _unavailable()
        else:
            first = b''
        # Adapter work, stat/read and redirects can cross the expiry boundary.
        validate()

        if direct_url:
            response = redirect(direct_url, code=302)
            response.headers['X-Playback-Mode'] = 'redirect'
            # finally closes the verification stream/session before returning.
            return response

        def close():
            _close(iterator)
            _close(upstream)
            _close(session)

        def generate():
            sent = 0
            started = time.monotonic()
            reason = None
            try:
                chunk = first
                remaining = int(headers['Content-Length']) if 'Content-Length' in headers else None
                while chunk:
                    if expired():
                        reason = 'authorization_ended'
                        raise OSError('Media authorization ended')
                    if remaining is not None:
                        chunk = chunk[:remaining]
                        remaining -= len(chunk)
                    if not chunk:
                        return
                    sent += len(chunk)
                    yield chunk
                    if remaining == 0:
                        return
                    if expired():
                        reason = 'authorization_ended'
                        raise OSError('Media authorization ended')
                    chunk = _next_data(iterator)
                if strict and remaining not in {None, 0}:
                    reason = 'upstream_truncated'
                    raise OSError('Incomplete media response')
            except GeneratorExit:
                # WSGI close can mean seek, pause, track change or disconnect;
                # it does not prove a storage failure.
                reason = 'downstream_closed'
                raise
            except Exception as error:
                reason = ('downstream_closed' if disconnected is not None and disconnected.is_set()
                          else reason or _interruption_kind(error))
                # Headers may already be sent: terminate without injecting error
                # strings or retrying a private endpoint with renewed authority.
                if strict:
                    raise OSError('Media transfer interrupted') from None
                return
            finally:
                if reason:
                    log = logger.info if reason == 'downstream_closed' else logger.warning
                    log('media_transfer kind=%s bytes_yielded=%d expected_bytes=%s elapsed_ms=%d status=%d ranged=%s',
                        reason, sent, headers.get('Content-Length', 'unknown'),
                        int((time.monotonic() - started) * 1000), status, bool(range_header))
                close()

        # This iterator only uses resolved scalars and stream resources; it has
        # no request-local work and must not retain Flask context across sends.
        response = Response(generate() if not head and status != 416 else b'',
                            status=status, headers=headers, content_type=mime)
        # A bytes body makes Werkzeug infer length=0 for HEAD; retain the
        # corresponding GET representation's real length instead.
        response.headers.update(headers)
        response.call_on_close(close)
        if head or status == 416:
            close()
        response_owned = True
        return response
    except shares.ShareError:
        raise
    except FileNotFoundError:
        raise _unavailable(404)
    except Exception:
        raise _unavailable()
    finally:
        if not response_owned:
            _close(iterator)
            _close(upstream)
            _close(session)


def stream_song_share(grant, token, range_header=None, head=False):
    expires_at = grant.share.expires_at
    return _stream_media(grant, lambda: shares.resolve_song_share(token, expected_song_id=grant.song.id),
                         lambda: shares.now_epoch() >= expires_at, range_header, head)


def library_grant(track_id):
    """Preserve the existing public library read policy; never accepts URLs."""
    from types import SimpleNamespace
    song, source = shares._available_song(shares._song_id(track_id))
    return SimpleNamespace(song=song, source=source)


def stream_library_file(track_id, range_header=None, head=False, complete=False, mode='proxy'):
    if mode not in {'proxy', 'redirect'}:
        raise shares.ShareError(400, 40000, '请求无效')
    grant = library_grant(track_id)
    if complete and range_header:
        raise shares.ShareError(400, 40000, '完整获取不接受Range')
    response = _stream_media(grant, lambda: library_grant(track_id), lambda: False,
                             range_header, head, complete=complete, strict=True,
                             prefer_redirect=mode == 'redirect')
    response.headers.setdefault('X-Playback-Mode', 'proxy')
    if mode == 'redirect' and response.headers['X-Playback-Mode'] == 'proxy':
        response.headers['X-Playback-Fallback'] = 'complete-requires-proxy' if complete else 'direct-unavailable'
    return response
