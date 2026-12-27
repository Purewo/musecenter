"""Owner-only retrieval of media selected by a fixed KuGou business operation."""

import base64
import hmac
import json
import re
from urllib.parse import urlsplit

from cryptography.fernet import Fernet, InvalidToken

from flask import Response, redirect, url_for
from werkzeug.exceptions import BadGateway, NotFound, RequestedRangeNotSatisfiable

from app.services import kugou_client
from app.services.kugou_access import owner_id, signing_secret


_TTL = 3600
_RANGE = re.compile(r"bytes=(?:[0-9]{1,18}-[0-9]{0,18}|-[0-9]{1,18})")
_IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp", "image/gif"})
_AUDIO_TYPES = frozenset({
    "audio/mpeg", "audio/mp3", "audio/flac", "audio/x-flac", "audio/mp4", "audio/x-m4a",
    "audio/wav", "audio/x-wav", "audio/x-matroska", "video/mp4", "video/x-matroska",
    "application/octet-stream",
})


def _scope():
    if not kugou_client.media_configured():
        return None
    actor = owner_id()
    binding = kugou_client.get_kugou_binding() if actor else None
    if binding and binding["enabled"]:
        return [actor, binding["baseUrl"], binding["updatedAt"].isoformat()]
    return None


def _cipher():
    key = hmac.digest(signing_secret(), b"musecenter:kugou-media:v1", "sha256")
    return Fernet(base64.urlsafe_b64encode(key))


def _issue(url, kind, scope):
    if not scope or not url or not kugou_client.is_approved_media_url(url):
        return None
    token = _cipher().encrypt(json.dumps([scope, kind, url]).encode()).decode()
    return url_for("kugou.kugou_media", token=token)


def _protect_artwork(records, scope):
    for record in records:
        for field in ("coverUrl", "coverUrlHd", "previewCoverUrl", "userAvatar"):
            if field in record:
                record[field] = _issue(record[field], "image", scope)
        if "images" in record:
            record["images"] = [
                link for url in record["images"] if (link := _issue(url, "image", scope))
            ]


def protect_artwork(records):
    _protect_artwork(records, _scope())


def protect_audio(data):
    scope = _scope()
    if data.get("matched"):
        _protect_artwork([data["matched"]], scope)
    if not data.get("url"):
        return data
    candidates = list(dict.fromkeys([data["url"], *data.get("backupUrls", [])]))
    urls = [link for url in candidates[:8] if (link := _issue(url, "audio", scope))]
    if not urls:
        raise BadGateway()
    return {**data, "url": urls[0], "backupUrls": urls[1:]}


def _prefer_https_audio_url(url: str) -> str:
    """Upgrade KuGou audio CDN http:// URLs to https:// so HTTPS browsers stream directly without mixed-content blocks."""
    if url.startswith("http://"):
        host = (urlsplit(url).hostname or "").lower()
        if host.endswith(".kugou.com") and not host.endswith(".bssdl.kugou.com"):
            return "https://" + url[len("http://"):]
    return url


def _decrypt_media_token(token: str):
    scope = _scope()
    if not scope or len(token) > 4400:
        raise NotFound()
    try:
        issued_scope, kind, url = json.loads(_cipher().decrypt(token.encode(), ttl=_TTL))
    except (InvalidToken, TypeError, ValueError):
        raise NotFound() from None
    if scope != issued_scope or kind not in ("audio", "image") or not kugou_client.is_approved_media_url(url):
        raise NotFound()
    return kind, url


def resolve_direct_audio_url(token: str) -> str:
    """Resolve an owner-scoped audio media token to its direct CDN URL without proxying audio bytes."""
    kind, url = _decrypt_media_token(token)
    if kind != "audio":
        raise NotFound()
    return _prefer_https_audio_url(url)


def extract_approved_image_url(raw_url: str | None) -> str | None:
    """Extract an approved upstream image URL from either a protected /api/kugou/media/<token> path or direct URL."""
    if not isinstance(raw_url, str):
        return None
    cleaned = raw_url.strip()
    if not cleaned:
        return None
    if cleaned.startswith("/api/kugou/media/"):
        token = cleaned[len("/api/kugou/media/"):]
        try:
            kind, url = _decrypt_media_token(token)
            return url if kind == "image" else None
        except HTTPException:
            return None
    return cleaned if kugou_client.is_approved_media_url(cleaned) else None


def serve(token, range_header, *, allow_redirect=False):
    kind, url = _decrypt_media_token(token)

    # For direct-streaming clients (e.g. Android ExoPlayer opting in via X-Muse-Redirect: 1),
    # issue a 302 redirect straight to the verified KuGou CDN URL so heavy audio streams
    # never consume the user's home-server upload bandwidth!
    if allow_redirect and kind == "audio":
        resp = redirect(_prefer_https_audio_url(url), code=302)
        resp.headers["Cache-Control"] = "no-store"
        resp.headers["Referrer-Policy"] = "no-referrer"
        return resp

    headers = {"Accept-Encoding": "identity"}
    if range_header:
        if kind != "audio" or not _RANGE.fullmatch(range_header):
            raise RequestedRangeNotSatisfiable()
        headers["Range"] = range_header

    session = kugou_client.private_http_session()
    upstream = None
    try:
        upstream = session.get(url, headers=headers, stream=True, timeout=(5, 20), allow_redirects=False)
        if upstream.status_code == 416:
            raise RequestedRangeNotSatisfiable()
        allowed_types = _AUDIO_TYPES if kind == "audio" else _IMAGE_TYPES
        content_type = upstream.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
        if (upstream.status_code not in (200, 206) or content_type not in allowed_types
                or upstream.headers.get("Content-Encoding", "identity").lower() != "identity"):
            raise BadGateway()
        content_range = upstream.headers.get("Content-Range", "")
        if upstream.status_code == 206 and (
            not range_header or not re.fullmatch(r"bytes [0-9]+-[0-9]+/[0-9]+", content_range)
        ):
            raise BadGateway()
    except Exception as error:
        if upstream is not None:
            upstream.close()
        session.close()
        if isinstance(error, RequestedRangeNotSatisfiable):
            raise
        raise BadGateway() from None

    def close():
        upstream.close()
        session.close()

    def stream():
        try:
            yield from upstream.iter_content(chunk_size=65536)
        except Exception:
            return
        finally:
            close()

    response = Response(stream(), status=upstream.status_code, mimetype=content_type)
    response.call_on_close(close)
    if upstream.status_code == 206:
        response.headers["Content-Range"] = content_range
    if upstream.headers.get("Accept-Ranges") == "bytes":
        response.headers["Accept-Ranges"] = "bytes"
    length = upstream.headers.get("Content-Length", "")
    if re.fullmatch(r"[0-9]{1,18}", length):
        response.headers["Content-Length"] = length
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response
