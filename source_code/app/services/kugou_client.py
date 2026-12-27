"""KuGouMusicApi HTTP client with session-cookie loading and Viper-HD fallback chain.

Strictly excludes `viper_tape` (fake master requiring transcoding) per project policy.
"""

import http.cookiejar
import os
import re
import threading
import time
from urllib.parse import urlsplit
from ipaddress import ip_address

import requests
from flask import current_app

from app.extensions import db
from app.models.external_source import ExternalSourceConfig
from app.services.kugou_access import owner_id, signing_secret


# Default quality fallback order: Viper Clear (蝰蛇高清) -> Hi-Res -> FLAC -> 320k -> 128k
# Explicitly excludes `viper_tape`.
QUALITY_FALLBACK_CHAIN = ["viper_clear", "high", "flac", "320", "128"]
FORBIDDEN_QUALITIES = {"viper_tape"}

QUALITY_LABELS = {
    "viper_clear": "蝰蛇超清",
    "high": "Hi-Res 无损",
    "flac": "FLAC 无损",
    "320": "HQ 320k",
    "128": "标准 128k",
}

_cookie_lock = threading.Lock()
_cookie_cache = {"path": None, "mtime": None, "header": ""}

DEFAULT_KUGOU_URL = "http://127.0.0.1:13500"
_LOOPBACK_URL = re.compile(r"(https?)://(127\.0\.0\.1|localhost|\[::1\]):([0-9]{1,5})/?", re.IGNORECASE)
_PROVIDER_OPERATIONS = frozenset({
    "/search/hot", "/search", "/album/detail", "/search/lyric", "/lyric",
    "/song/url", "/audio/accompany/matching", "/comment/music/main",
    "/comment/music", "/comment/rank/topliked", "/comment/rank/newest",
    "/comment/floor",
})


def _loopback_parts(raw):
    match = _LOOPBACK_URL.fullmatch(raw.strip()) if isinstance(raw, str) else None
    if not match:
        return None
    scheme, host, port = match.groups()
    port = int(port)
    if 1024 <= port <= 65535:
        return scheme.lower(), host.lower(), port
    return None


def configured_provider_url() -> str:
    if not owner_id():
        return ""
    parts = _loopback_parts(current_app.config.get("KUGOU_API_BASE_URL"))
    if not parts:
        return ""
    scheme, host, port = parts
    host = "127.0.0.1" if host == "localhost" else host
    return f"{scheme}://{host}:{port}"


def approved_provider_url(raw) -> str:
    return _matching_provider_url(raw, configured_provider_url())


def _matching_provider_url(raw, configured) -> str:
    """Validate submitted or saved spelling against one operator-pinned origin."""
    parts = _loopback_parts(raw)
    if not parts or not configured:
        return ""
    scheme, host, port = parts
    approved_scheme, approved_host, approved_port = _loopback_parts(configured)
    if (scheme, port) == (approved_scheme, approved_port) and host in ("localhost", approved_host):
        return configured
    return ""


def get_kugou_binding() -> dict:
    # Re-read the binding on every operation so workers observe unbinds.
    cfg_url = configured_provider_url()
    row = db.session.get(ExternalSourceConfig, "kugou", populate_existing=True) if cfg_url else None
    enabled = bool(row and row.enabled and _matching_provider_url(row.base_url, cfg_url) == cfg_url)
    return {
        "enabled": enabled,
        "baseUrl": cfg_url if enabled else "",
        "cookiesFile": (current_app.config.get("KUGOU_COOKIES_FILE") or "").strip() if enabled else "",
        "updatedAt": row.updated_at if enabled else None,
    }


def is_kugou_enabled() -> bool:
    return get_kugou_binding()["enabled"]


def _parse_media_url(url: str) -> tuple[str, str, int | None] | None:
    if not isinstance(url, str) or not url or len(url) > 2048 or any(
        c.isspace() or ord(c) < 32 or c == "\\" for c in url
    ):
        return None
    try:
        parts = urlsplit(url)
        scheme = parts.scheme.lower()
        host = (parts.hostname or "").lower().rstrip(".")
        if (scheme not in ("https", "http") or not host or parts.username is not None
                or parts.password is not None or parts.fragment or parts.port == 0):
            return None
        try:
            if not ip_address(host).is_global:
                return None
        except ValueError:
            if "." not in host or host.endswith(".localhost"):
                return None
        return scheme, host, parts.port
    except ValueError:
        return None


def _media_origin(url: str) -> str:
    parsed = _parse_media_url(url)
    if not parsed:
        return ""
    scheme, host, port = parsed
    default_port = 443 if scheme == "https" else 80
    netloc = f"{host}:{port}" if (port and port != default_port) else host
    return f"{scheme}://{netloc}"


def _media_rules() -> tuple[set[str], set[tuple[str, str]]]:
    """Parse KUGOU_MEDIA_ORIGINS into exact origins and safe wildcard domain rules (e.g. https://*.kugou.com)."""
    exact: set[str] = set()
    wildcards: set[tuple[str, str]] = set()
    for raw in current_app.config.get("KUGOU_MEDIA_ORIGINS", []):
        if not isinstance(raw, str):
            continue
        cleaned = raw.strip().rstrip("/").lower()
        if not cleaned:
            continue
        for prefix in ("https://*.", "http://*."):
            if cleaned.startswith(prefix):
                scheme = prefix.split("://", 1)[0]
                suffix = cleaned[len(prefix):].rstrip(".")
                if suffix and "." in suffix and "/" not in suffix and ":" not in suffix and not suffix.endswith(".localhost"):
                    wildcards.add((scheme, suffix))
                break
        else:
            origin = _media_origin(cleaned)
            if origin and cleaned == origin:
                exact.add(origin)
    return exact, wildcards


def media_configured() -> bool:
    exact, wildcards = _media_rules()
    return bool(signing_secret() and (exact or wildcards))


def transfer_availability() -> str | None:
    if not owner_id(admin=True):
        return "OWNER_REQUIRED"
    if not current_app.config.get("KUGOU_ALLOW_TRANSFER") or not media_configured():
        return "TRANSFER_DISABLED"
    if not is_kugou_enabled():
        return "PROVIDER_UNBOUND"
    return None


def is_approved_media_url(url: str) -> bool:
    parsed = _parse_media_url(url)
    if not parsed:
        return False
    scheme, host, port = parsed
    exact, wildcards = _media_rules()
    origin = _media_origin(url)
    if origin in exact:
        return True
    if port is not None and port not in (80, 443):
        return False
    return any(
        w_scheme == scheme and (host == suffix or host.endswith("." + suffix))
        for w_scheme, suffix in wildcards
    )


def can_fetch_media(url: str) -> bool:
    return bool(signing_secret()) and is_approved_media_url(url) and is_kugou_enabled()


def private_http_session():
    session = requests.Session()
    session.trust_env = False
    return session


def load_cookie_header(cookie_file: str) -> str:
    """Read Netscape cookie jar into an HTTP Cookie header string without logging secrets."""
    if not cookie_file or not os.path.isfile(cookie_file):
        return ""
    with _cookie_lock:
        try:
            mtime = os.path.getmtime(cookie_file)
            if _cookie_cache["path"] == cookie_file and _cookie_cache["mtime"] == mtime:
                return _cookie_cache["header"]
            jar = http.cookiejar.MozillaCookieJar()
            jar.load(cookie_file, ignore_discard=True, ignore_expires=True)
            header = "; ".join(f"{c.name}={c.value}" for c in jar if c.name)
            _cookie_cache.update(path=cookie_file, mtime=mtime, header=header)
            return header
        except Exception:
            return ""


def _provider_json(base_url, path, params, headers, timeout):
    if path not in _PROVIDER_OPERATIONS:
        raise ValueError("不支持的酷狗操作")
    try:
        with private_http_session() as session:
            with session.get(base_url + path, params=params, headers=headers,
                             timeout=timeout, allow_redirects=False) as response:
                if response.status_code != 200:
                    raise ValueError
                return response.json()
    except Exception:
        raise RuntimeError("酷狗服务请求失败") from None


def _kugou_get(path: str, params: dict | None = None, timeout: int = 15, with_cookie: bool = True) -> dict:
    binding = get_kugou_binding()
    if not binding["enabled"]:
        raise RuntimeError("酷狗外部源未绑定")
    headers = {"Accept": "application/json"}
    if with_cookie:
        cookie_header = load_cookie_header(binding["cookiesFile"])
        if cookie_header:
            headers["Cookie"] = cookie_header
    return _provider_json(binding["baseUrl"], path, params, headers, timeout)


def test_connection(base_url: str) -> dict:
    # Probe the approved origin before binding, without supplying the cookie.
    clean_url = approved_provider_url(base_url) if owner_id(admin=True) else ""
    result = {
        "online": False,
        "hasSessionCookie": False,
        "latencyMs": None,
        "baseUrl": clean_url,
        "error": "服务地址与服务端配置不符",
    }
    if not clean_url:
        return result
    result["hasSessionCookie"] = bool(load_cookie_header(current_app.config.get("KUGOU_COOKIES_FILE")))
    start = time.monotonic()
    try:
        data = _provider_json(clean_url, "/search/hot", None, {"Accept": "application/json"}, 5)
        online = int(data.get("errcode", -1)) == 0 or int(data.get("status", 0)) == 1
        result.update(online=online, latencyMs=int((time.monotonic() - start) * 1000),
                      error=None if online else "服务响应格式不符合 KuGouMusicApi")
    except Exception:
        result["error"] = "无法连接酷狗服务"
    return result


def normalize_cover_url(raw: str | None, size: int = 480) -> str | None:
    if not raw or not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    cleaned = cleaned.replace("{size}", str(size))
    if cleaned.startswith("http://"):
        cleaned = "https://" + cleaned[len("http://"):]
    return cleaned


def extract_year(publish_date: str | None) -> str | None:
    if not publish_date:
        return None
    m = re.search(r"(19\d{2}|20\d{2})", str(publish_date))
    return m.group(1) if m else None


def clean_kugou_title(song_name: str, singer_name: str) -> str:
    title = (song_name or "").strip()
    # Strip HTML <em> highlight tags if present
    title = re.sub(r"</?em>", "", title).strip()
    if not title:
        return "未命名歌曲"
    # If SongName is formatted as "Artist - Title", strip leading artist prefix
    singer = (singer_name or "").strip()
    if singer and " - " in title:
        left, right = title.split(" - ", 1)
        if left.strip().casefold() == singer.casefold() and right.strip():
            return right.strip()
    return title


def _available_qualities_for_item(item: dict) -> list[str]:
    out = []
    if item.get("ResFileHash") or int(item.get("ResFileSize") or 0) > 0:
        out.append("viper_clear")
        out.append("high")
    if item.get("SQFileHash") or int(item.get("SQFileSize") or 0) > 0:
        if "viper_clear" not in out:
            out.append("viper_clear")
        out.append("flac")
    if item.get("HQFileHash") or int(item.get("HQFileSize") or 0) > 0:
        out.append("320")
    if item.get("FileHash"):
        out.append("128")
    return out or ["128"]


def check_status() -> dict:
    b = get_kugou_binding()
    base_url = b.get("baseUrl") or ""
    cookie_file = b.get("cookiesFile") or ""
    enabled = bool(b.get("enabled"))
    has_cookie = bool(load_cookie_header(cookie_file))
    online = False
    latency_ms = None
    error = None
    if enabled and base_url:
        start = time.monotonic()
        try:
            data = _kugou_get("/search/hot", timeout=5, with_cookie=False)
            online = int(data.get("errcode", -1)) == 0 or int(data.get("status", 0)) == 1
            latency_ms = int((time.monotonic() - start) * 1000)
        except Exception:
            error = "无法连接酷狗服务"
    else:
        error = "未绑定外部源"
    return {
        "enabled": enabled,
        "bound": enabled,
        "online": online,
        "hasSessionCookie": has_cookie,
        "latencyMs": latency_ms,
        "baseUrl": base_url,
        "defaultQuality": QUALITY_FALLBACK_CHAIN[0],
        "qualityFallback": list(QUALITY_FALLBACK_CHAIN),
        "qualityLabels": dict(QUALITY_LABELS),
        "error": error,
    }


def search_songs(keyword: str, page: int = 1, page_size: int = 20) -> dict:
    q = (keyword or "").strip()
    if not q or not is_kugou_enabled():
        return {"list": [], "pagination": {"page": 1, "pageSize": page_size, "total": 0, "hasNextPage": False}}

    page = max(1, int(page))
    page_size = max(1, min(50, int(page_size)))
    raw = _kugou_get("/search", {"keywords": q, "page": page, "pagesize": page_size}, timeout=12)
    data = raw.get("data") if isinstance(raw.get("data"), dict) else {}
    items = data.get("lists") or []
    total = int(data.get("total") or len(items))

    results = []
    for item in items:
        if not isinstance(item, dict):
            continue
        file_hash = (item.get("FileHash") or "").strip()
        if not file_hash:
            continue
        singer = re.sub(r"</?em>", "", str(item.get("SingerName") or "")).strip() or "未知歌手"
        raw_title = str(item.get("OriSongName") or item.get("SongName") or "")
        title = clean_kugou_title(raw_title, singer)
        album = re.sub(r"</?em>", "", str(item.get("AlbumName") or "")).strip()
        publish_date = (item.get("PublishDate") or "").strip() or None
        avail = _available_qualities_for_item(item)
        results.append({
            "hash": file_hash,
            "hqHash": (item.get("HQFileHash") or "").strip() or None,
            "sqHash": (item.get("SQFileHash") or "").strip() or None,
            "resHash": (item.get("ResFileHash") or "").strip() or None,
            "albumId": str(item.get("AlbumID") or "").strip() or None,
            "albumAudioId": str(item.get("MixSongID") or item.get("Audioid") or "").strip() or None,
            "title": title,
            "artist": singer,
            "album": album,
            "duration": int(item.get("Duration") or 0),
            "publishDate": publish_date,
            "year": extract_year(publish_date),
            "coverUrl": normalize_cover_url(item.get("Image"), size=480),
            "coverUrlHd": normalize_cover_url(item.get("Image"), size=800),
            "availableQualities": avail,
            "bestQuality": avail[0] if avail else "128",
            "bestQualityLabel": QUALITY_LABELS.get(avail[0], avail[0]) if avail else "标准",
            "sizes": {
                "high": int(item.get("ResFileSize") or 0),
                "flac": int(item.get("SQFileSize") or 0),
                "320": int(item.get("HQFileSize") or 0),
                "128": int(item.get("FileSize") or 0),
            },
            "privilege": int(item.get("Privilege") or 0),
        })

    return {
        "list": results,
        "pagination": {
            "page": page,
            "pageSize": page_size,
            "total": total,
            "hasNextPage": page * page_size < total,
        },
    }


def get_album_detail(album_id: str | None) -> dict | None:
    if not album_id or str(album_id).strip() in ("", "0"):
        return None
    try:
        raw = _kugou_get("/album/detail", {"id": str(album_id).strip()}, timeout=10)
        data = raw.get("data")
        info = data[0] if isinstance(data, list) and data else (data if isinstance(data, dict) else None)
        if not isinstance(info, dict):
            return None
        publish_date = (info.get("publish_date") or "").strip() or None
        return {
            "albumName": (info.get("album_name") or "").strip() or None,
            "publishDate": publish_date,
            "year": extract_year(publish_date),
            "language": (info.get("language") or "").strip() or None,
            "genre": (info.get("category") or info.get("genre") or "").strip() or None,
            "coverUrl": normalize_cover_url(info.get("sizable_cover"), size=800),
        }
    except Exception:
        return None


def _pick_lyric_candidate(candidates: list[dict], duration_ms: int = 0) -> dict | None:
    valid = [c for c in (candidates or []) if isinstance(c, dict) and c.get("id") and c.get("accesskey")]
    if not valid:
        return None
    if len(valid) == 1:
        return valid[0]

    def _rank(cand: dict) -> tuple:
        c_dur = int(cand.get("duration") or 0)
        score = int(cand.get("score") or 0)
        is_official = 1 if "官方" in str(cand.get("product_from") or "") else 0
        if duration_ms > 0 and c_dur > 0:
            diff = abs(c_dur - duration_ms)
            close = 1 if diff <= 6000 else 0
            return (close, is_official, -diff, score)
        # Note: when duration=0, KuGou sorts shortest clips first with higher score,
        # so prefer official full-length tracks (150s..480s) over short 30s-100s clips.
        normal_full = 1 if 150_000 <= c_dur <= 480_000 else (0 if c_dur < 120_000 else 1)
        return (is_official, normal_full, c_dur, score)

    return max(valid, key=_rank)


def fetch_kugou_lyrics(song_hash: str = "", keyword: str = "", duration_sec: int = 0) -> str | None:
    """Fetch timed LRC lyrics from KuGouMusicApi by hash and/or keyword (keywords param)."""
    if not is_kugou_enabled():
        return None
    clean_hash = (song_hash or "").strip()
    clean_kw = (keyword or "").strip()
    if not clean_hash and not clean_kw:
        return None

    duration_ms = int(duration_sec * 1000) if duration_sec and int(duration_sec) > 0 else 0

    def _try_search(h: str, kw: str) -> list[dict]:
        params = {"man": "yes"}
        if h:
            params["hash"] = h
        if kw:
            params["keywords"] = kw
        if duration_ms > 0:
            params["duration"] = duration_ms
        search_res = _kugou_get("/search/lyric", params, timeout=6)
        return search_res.get("candidates") or []

    def _resolve_hash_from_search(kw: str) -> tuple[str, int]:
        try:
            top_songs = search_songs(kw, page=1, page_size=5).get("list") or []
            if not top_songs:
                return "", 0
            if duration_ms > 0:
                chosen = min(
                    top_songs,
                    key=lambda s: abs(int(s.get("duration") or 0) * 1000 - duration_ms)
                    if int(s.get("duration") or 0) > 0 else 999_999,
                )
            else:
                chosen = top_songs[0]
            h = (chosen.get("hash") or "").strip()
            d_ms = int(chosen.get("duration") or 0) * 1000
            return h, d_ms
        except Exception:
            return "", 0

    try:
        # If neither hash nor duration is known, resolve song hash first to avoid 30s ringtone clips
        if not clean_hash and duration_ms == 0 and clean_kw:
            resolved_h, resolved_d = _resolve_hash_from_search(clean_kw)
            if resolved_h:
                clean_hash = resolved_h
            if resolved_d > 0:
                duration_ms = resolved_d

        cands = _try_search(clean_hash, clean_kw)
        # Some KuGou tracks only return lyrics when queried by FileHash (even if duration was supplied)
        if not cands and not clean_hash and clean_kw:
            resolved_h, resolved_d = _resolve_hash_from_search(clean_kw)
            if resolved_h:
                clean_hash = resolved_h
                if duration_ms == 0 and resolved_d > 0:
                    duration_ms = resolved_d
                cands = _try_search(clean_hash, clean_kw)
        if not cands and clean_hash and clean_kw:
            cands = _try_search("", clean_kw)
        if not cands and " - " in clean_kw:
            # Retry with title part only when "Artist - Title" yields no hit
            _, title_only = clean_kw.split(" - ", 1)
            if title_only.strip():
                cands = _try_search("", title_only.strip())
                if not cands:
                    resolved_h, _ = _resolve_hash_from_search(title_only.strip())
                    if resolved_h:
                        cands = _try_search(resolved_h, title_only.strip())
        best = _pick_lyric_candidate(cands, duration_ms=duration_ms)
        if not best:
            return None
        lyric_res = _kugou_get(
            "/lyric",
            {
                "id": best.get("id"),
                "accesskey": best.get("accesskey"),
                "fmt": "lrc",
                "decode": "true",
            },
            timeout=6,
        )
        content = (lyric_res.get("decodeContent") or "").lstrip("\ufeff").strip()
        return content or None
    except Exception:
        return None


def build_quality_chain(preferred_quality: str | None) -> list[str]:
    """Return ordered quality fallback chain starting from preferred_quality, never including viper_tape."""
    pref = (preferred_quality or QUALITY_FALLBACK_CHAIN[0]).strip().lower()
    if pref in FORBIDDEN_QUALITIES or pref not in QUALITY_FALLBACK_CHAIN:
        pref = QUALITY_FALLBACK_CHAIN[0]
    idx = QUALITY_FALLBACK_CHAIN.index(pref)
    return list(QUALITY_FALLBACK_CHAIN[idx:])


def resolve_song_url(
    song_hash: str,
    album_id: str | None = None,
    album_audio_id: str | None = None,
    preferred_quality: str | None = None,
    expected_duration: int = 0,
    *,
    for_download: bool = False,
) -> dict:
    """Resolve playback, or require an explicit grant from the provider for a file copy."""
    if not song_hash:
        raise ValueError("song hash is required")

    chain = build_quality_chain(preferred_quality)
    last_error = "无法获取酷狗音频链接"
    best_trial_fallback = None

    for quality in chain:
        params = {"hash": song_hash, "quality": quality}
        if album_id and str(album_id).strip() not in ("", "0"):
            params["album_id"] = str(album_id).strip()
        if album_audio_id and str(album_audio_id).strip() not in ("", "0"):
            params["album_audio_id"] = str(album_audio_id).strip()
        try:
            res = _kugou_get("/song/url", params, timeout=14, with_cookie=True)
        except Exception:
            last_error = "无法获取酷狗音频链接"
            continue

        urls = [u for u in (res.get("url") or []) if isinstance(u, str) and u.startswith(("http://", "https://"))]
        backups = [u for u in (res.get("backupUrl") or []) if isinstance(u, str) and u.startswith(("http://", "https://"))]
        if int(res.get("status") or 0) != 1 or not urls:
            last_error = "酷狗服务未返回可播放音频"
            continue

        ext = (res.get("extName") or "").strip().lower()
        if ext not in ("flac", "mp3", "m4a", "wav"):
            # Skip encrypted/non-standard formats (e.g., kgm/ogg) and fall back cleanly
            last_error = "酷狗服务未返回受支持的音频格式"
            continue

        time_len = int(res.get("timeLength") or 0)
        file_size = int(res.get("fileSize") or 0)
        trial_marker = res.get("isTrial")
        is_trial = ((trial_marker is not None and trial_marker is not False) or
                    (expected_duration >= 90 and 0 < time_len <= 65))
        explicit_download_flag = res.get("downloadAllowed")
        download_allowed = (
            (explicit_download_flag is not False) and not is_trial and time_len > 0
            and can_fetch_media(urls[0])
        )
        if for_download and not download_allowed:
            raise PermissionError("TRACK_DOWNLOAD_NOT_AUTHORIZED")
        payload = {
            "url": urls[0],
            "backupUrls": urls[1:] + backups,
            "quality": quality,
            "qualityLabel": QUALITY_LABELS.get(quality, quality),
            "ext": ext,
            "fileSize": file_size,
            "bitRate": int(res.get("bitRate") or 0),
            "duration": time_len,
            "isTrial": is_trial,
            "downloadAllowed": download_allowed,
        }

        # Guard against short 30s/60s trial clips when full song is known to be much longer
        if is_trial:
            if best_trial_fallback is None:
                best_trial_fallback = payload
            last_error = f"{quality}: trial clip only ({time_len}s)"
            continue

        return payload

    if best_trial_fallback is not None:
        return best_trial_fallback
    raise RuntimeError(last_error)


def download_audio_bytes(url: str, backup_urls: list[str] | None = None, progress_cb=None, timeout: int = 120) -> bytes:
    """Download audio stream to memory with backup URL failover and progress callback."""
    candidates = [url] + [u for u in (backup_urls or []) if u and u != url]
    headers = {
        "User-Agent": "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36",
    }
    for candidate in candidates:
        if not can_fetch_media(candidate):
            continue
        try:
            with private_http_session() as session, session.get(
                    candidate, headers=headers, stream=True, timeout=(15, timeout),
                              allow_redirects=False) as resp:
                if resp.status_code != 200:
                    raise RuntimeError("Media server did not return a complete audio response")
                resp.raise_for_status()
                total = int(resp.headers.get("Content-Length") or 0)
                chunks = []
                downloaded = 0
                last_report = 0.0
                for chunk in resp.iter_content(chunk_size=128 * 1024):
                    if not chunk:
                        continue
                    chunks.append(chunk)
                    downloaded += len(chunk)
                    if progress_cb and total > 0:
                        now = time.monotonic()
                        if now - last_report >= 0.35:
                            last_report = now
                            progress_cb(min(1.0, downloaded / total))
                data = b"".join(chunks)
                if len(data) < 4096:
                    raise ValueError(f"downloaded audio too small ({len(data)} bytes)")
                if progress_cb:
                    progress_cb(1.0)
                return data
        except Exception:
            continue
    raise RuntimeError("AUDIO_DOWNLOAD_FAILED")


def download_image_bytes(url: str | None) -> tuple[bytes, str] | None:
    if not url or not can_fetch_media(url):
        return None
    try:
        limit = 10 * 1024 * 1024
        with private_http_session() as session, session.get(
                url, timeout=12, stream=True, allow_redirects=False) as resp:
            if resp.status_code != 200:
                return None
            raw = resp.raw.read(limit + 1, decode_content=True)
            ctype = (resp.headers.get("Content-Type") or "image/jpeg").split(";")[0].strip().lower()
        if not 256 <= len(raw) <= limit:
            return None
        if ctype not in ("image/jpeg", "image/png", "image/jpg"):
            if raw[:8] == b"\x89PNG\r\n\x1a\n":
                ctype = "image/png"
            else:
                ctype = "image/jpeg"
        if ctype == "image/jpg":
            ctype = "image/jpeg"
        return raw, ctype
    except Exception:
        return None


def resolve_accompaniment(
    *,
    song_hash: str | None = None,
    album_id: str | None = None,
    album_audio_id: str | None = None,
    title: str = "",
    artist: str = "",
    query: str = "",
    expected_duration: int = 0,
) -> dict:
    """Resolve KuGou VIP dual-track (伴奏 + 纯人声) MKV or official accompaniment MP3.

    Priority:
      1. `dual_mkv`: KuGou `quality=acappella` Matroska container with 2 aligned MP3 tracks
         (Track 0 = 伴奏, Track 1 = 人声). Enables studio-grade 0%..100% vocal ratio & pure acappella!
      2. `accompany_only`: KuGou `/audio/accompany/matching` -> `/song/url` official pure backing MP3.
      3. `dsp_only`: Graceful client-side real-time DSP vocal suppressor fallback.
    """
    if not media_configured() or not is_kugou_enabled():
        return {
            "mode": "dsp_only",
            "url": None,
            "backupUrls": [],
            "label": "实时伴唱引擎",
            "matched": None,
        }
    h = (song_hash or "").strip()
    aid = (album_id or "").strip() or None
    aaid = (album_audio_id or "").strip() or None
    matched = None
    fname = f"{artist} - {title}".strip(" -")

    if not h:
        kw = (query or "").strip() or f"{title} {artist}".strip()
        if kw:
            try:
                sr = search_songs(kw, page=1, page_size=8)
                candidates = sr.get("list") or []
                if candidates:
                    # Prefer closest duration match when expected_duration is known
                    if expected_duration > 0:
                        candidates.sort(
                            key=lambda c: abs(int(c.get("duration") or 0) - expected_duration)
                            if int(c.get("duration") or 0) > 0
                            else 9999
                        )
                    best = candidates[0]
                    h = (best.get("hash") or "").strip()
                    aid = str(best.get("albumId") or "").strip() or None
                    aaid = str(best.get("albumAudioId") or "").strip() or None
                    fname = f"{best.get('artist') or ''} - {best.get('title') or ''}".strip(" -") or fname
                    matched = {
                        "hash": h,
                        "albumId": aid,
                        "albumAudioId": aaid,
                        "title": best.get("title") or title,
                        "artist": best.get("artist") or artist,
                        "album": best.get("album") or "",
                        "duration": int(best.get("duration") or 0),
                        "coverUrl": best.get("coverUrl"),
                    }
            except Exception:
                pass
    else:
        matched = {
            "hash": h,
            "albumId": aid,
            "albumAudioId": aaid,
            "title": title,
            "artist": artist,
            "album": "",
            "duration": expected_duration,
            "coverUrl": None,
        }

    if not h:
        return {
            "mode": "dsp_only",
            "url": None,
            "backupUrls": [],
            "label": "实时伴唱引擎",
            "matched": None,
        }

    # Priority 1: KuGou VIP magic_acappella dual-track MKV (Track 0 = 伴奏, Track 1 = 人声)
    try:
        params = {"hash": h, "quality": "acappella"}
        if aid and aid != "0":
            params["album_id"] = aid
        if aaid and aaid != "0":
            params["album_audio_id"] = aaid
        res = _kugou_get("/song/url", params, timeout=14, with_cookie=True)
        urls = [u for u in (res.get("url") or []) if isinstance(u, str) and u.startswith(("http://", "https://"))]
        backups = [u for u in (res.get("backupUrl") or []) if isinstance(u, str) and u.startswith(("http://", "https://"))]
        ext = (res.get("extName") or "").strip().lower()
        time_len = int(res.get("timeLength") or 0)
        is_trial = expected_duration >= 90 and 0 < time_len <= 65
        if int(res.get("status") or 0) == 1 and urls and ext == "mkv" and not is_trial:
            return {
                "mode": "dual_mkv",
                "url": urls[0],
                "backupUrls": urls[1:] + backups,
                "ext": "mkv",
                "duration": time_len,
                "fileSize": int(res.get("fileSize") or 0),
                "accompanyTrackIndex": 0,
                "vocalTrackIndex": 1,
                "label": "酷狗原厂分轨",
                "matched": matched,
            }
    except Exception:
        pass

    # Priority 2: KuGou official accompany matching (/audio/accompany/matching -> /song/url)
    try:
        acc_params = {"hash": h, "fileName": fname or "song"}
        if aaid and aaid.isdigit():
            acc_params["mixId"] = aaid
        acc = _kugou_get("/audio/accompany/matching", acc_params, timeout=12, with_cookie=True)
        ad = acc.get("data") or {}
        ah = (ad.get("hash") or "").strip()
        if ah:
            u = _kugou_get("/song/url", {"hash": ah, "quality": "128"}, timeout=14, with_cookie=True)
            urls = [x for x in (u.get("url") or []) if isinstance(x, str) and x.startswith(("http://", "https://"))]
            backups = [x for x in (u.get("backupUrl") or []) if isinstance(x, str) and x.startswith(("http://", "https://"))]
            if int(u.get("status") or 0) == 1 and urls:
                remark = (ad.get("remark") or "官方伴奏").strip()
                return {
                    "mode": "accompany_only",
                    "url": urls[0],
                    "backupUrls": urls[1:] + backups,
                    "ext": (u.get("extName") or "mp3").strip().lower(),
                    "duration": int(u.get("timeLength") or 0),
                    "fileSize": int(u.get("fileSize") or 0),
                    "label": f"酷狗{remark}",
                    "matched": matched,
                }
    except Exception:
        pass

    return {
        "mode": "dsp_only",
        "url": None,
        "backupUrls": [],
        "label": "实时伴唱引擎",
        "matched": matched,
    }


COMMENT_CODE = "fc4be23b4e972707f36b8a828a93ba8a"


def _format_comment_count(count: int, raw_str: str = "") -> str:
    if raw_str:
        return raw_str.strip()
    if count >= 10000:
        return f"{count / 10000:.1f}w".replace(".0w", "w")
    if count >= 1000:
        return "999+"
    return str(max(0, count))


def _safe_kugou_image_url(url: str) -> str:
    """Upgrade http->https only for hosts with valid TLS certs; keep http for *.bssdl.kugou.com."""
    u = (url or "").strip()
    if not u.startswith(("http://", "https://")):
        return ""
    if u.startswith("http://"):
        host = u[len("http://"):].split("/", 1)[0].lower()
        if host.endswith(".bssdl.kugou.com"):
            return u
        return "https://" + u[len("http://"):]
    return u


def _normalize_comment_item(raw: dict, *, is_reply: bool = False) -> dict | None:
    if not isinstance(raw, dict):
        return None
    content = (raw.get("content") or "").strip()
    reply_to_user = ""
    reply_to_content = ""
    if is_reply and "//@" in content:
        main_part, quoted_part = content.split("//@", 1)
        if main_part.strip():
            content = main_part.strip()
        # Show reply-to quote only when replying to another commenter inside the floor (pid != 0)
        try:
            pid_val = int(raw.get("pid") or 0)
        except (TypeError, ValueError):
            pid_val = 0
        if pid_val != 0 and quoted_part.strip():
            if ":" in quoted_part:
                u, q = quoted_part.split(":", 1)
                reply_to_user = u.strip()
                reply_to_content = q.strip()
            else:
                reply_to_user = quoted_part.strip()

    imgs = []
    raw_imgs = raw.get("images")
    if isinstance(raw_imgs, list):
        for img in raw_imgs:
            if isinstance(img, dict):
                u = _safe_kugou_image_url(img.get("url") or "")
                if u:
                    imgs.append(u)
    if not content and not imgs:
        return None
    like_obj = raw.get("like") if isinstance(raw.get("like"), dict) else {}
    like_count = int(like_obj.get("count") or like_obj.get("likenum") or 0)
    avatar = _safe_kugou_image_url(raw.get("user_pic") or "")
    location = (raw.get("location") or "").strip()
    if not location:
        ext_raw = raw.get("extdata")
        if isinstance(ext_raw, str) and ext_raw.startswith("{"):
            try:
                import json
                location = (json.loads(ext_raw).get("city") or "").strip()
            except Exception:
                location = ""
    return {
        "id": str(raw.get("id") or ""),
        "specialChildId": str(raw.get("special_child_id") or "").strip(),
        "commentCode": (raw.get("code") or COMMENT_CODE).strip(),
        "content": content,
        "userName": (raw.get("user_name") or "酷狗乐迷").strip(),
        "userAvatar": avatar or None,
        "likeCount": like_count,
        "replyCount": int(raw.get("reply_num") or 0),
        "addTime": (raw.get("addtime") or "").strip(),
        "location": location.removesuffix("市"),
        "images": imgs[:4],
        "replyToUser": reply_to_user,
        "replyToContent": reply_to_content,
    }


def fetch_song_comments(
    *,
    song_hash: str | None = None,
    album_audio_id: str | None = None,
    title: str = "",
    artist: str = "",
    sort: str = "hot",
    page: int = 1,
    page_size: int = 20,
) -> dict:
    """Fetch KuGou song comments (hot / topliked / newest) with automatic title+artist lookup."""
    if not is_kugou_enabled():
        return {
            "count": 0,
            "strCount": "0",
            "sort": sort,
            "page": page,
            "hasMore": False,
            "list": [],
            "matched": None,
        }
    h = (song_hash or "").strip()
    mix_id = (album_audio_id or "").strip()
    matched = None

    if not mix_id:
        kw = f"{title} {artist}".strip()
        if kw:
            try:
                sr = search_songs(kw, page=1, page_size=5)
                candidates = sr.get("list") or []
                if candidates:
                    best = candidates[0]
                    h = h or (best.get("hash") or "").strip()
                    mix_id = str(best.get("albumAudioId") or "").strip()
                    matched = {
                        "hash": h,
                        "albumAudioId": mix_id,
                        "title": best.get("title") or title,
                        "artist": best.get("artist") or artist,
                    }
            except Exception:
                pass

    if not mix_id:
        return {
            "count": 0,
            "strCount": "0",
            "sort": sort,
            "page": page,
            "hasMore": False,
            "list": [],
            "matched": matched,
        }

    safe_page = max(1, int(page))
    safe_size = max(1, min(50, int(page_size)))
    norm_sort = sort if sort in ("hot", "topliked", "newest") else "hot"

    base_params = {
        "mixsongid": mix_id,
        "code": COMMENT_CODE,
        "page": safe_page,
        "pagesize": safe_size,
    }
    if h:
        base_params["hash"] = h

    endpoints = {
        "hot": ["/comment/music/main", "/comment/music"],
        "topliked": ["/comment/rank/topliked", "/comment/music/main", "/comment/music"],
        "newest": ["/comment/rank/newest", "/comment/music"],
    }[norm_sort]

    data = None
    for ep in endpoints:
        try:
            r = _kugou_get(ep, base_params, timeout=12, with_cookie=True)
            if int(r.get("status") or 0) == 1 and isinstance(r.get("list"), list):
                data = r
                break
        except Exception:
            continue

    if not data:
        return {
            "count": 0,
            "strCount": "0",
            "sort": norm_sort,
            "page": safe_page,
            "hasMore": False,
            "list": [],
            "matched": matched,
        }

    raw_list = data.get("list") or []
    items = [item for item in (_normalize_comment_item(r) for r in raw_list) if item is not None]
    total = int(data.get("count") or data.get("combine_count") or len(items))
    str_count = _format_comment_count(total, str(data.get("str_count") or ""))
    max_page = int(data.get("maxPage") or 0)
    has_more = (safe_page < max_page) if max_page > 0 else (len(raw_list) >= safe_size)

    return {
        "count": total,
        "strCount": str_count,
        "sort": norm_sort,
        "page": safe_page,
        "hasMore": has_more,
        "list": items,
        "matched": matched,
    }


def fetch_comment_replies(
    *,
    special_id: str,
    tid: str,
    mixsongid: str | None = None,
    code: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    """Fetch nested floor replies for a KuGou song comment (/comment/floor)."""
    if not is_kugou_enabled():
        return {"count": 0, "page": 1, "hasMore": False, "list": []}
    sid = (special_id or "").strip()
    thread_id = (tid or "").strip()
    if not sid or not thread_id:
        return {"count": 0, "page": 1, "hasMore": False, "list": []}

    safe_page = max(1, int(page))
    safe_size = max(1, min(50, int(page_size)))
    params = {
        "special_id": sid,
        "tid": thread_id,
        "code": (code or COMMENT_CODE).strip() or COMMENT_CODE,
        "page": safe_page,
        "pagesize": safe_size,
    }
    if mixsongid and mixsongid.strip():
        params["mixsongid"] = mixsongid.strip()

    r = _kugou_get("/comment/floor", params, timeout=12, with_cookie=True)
    if int(r.get("status") or 0) != 1:
        return {"count": 0, "page": safe_page, "hasMore": False, "list": []}

    raw_list = r.get("list") if isinstance(r.get("list"), list) else []
    items = [item for item in (_normalize_comment_item(row, is_reply=True) for row in raw_list) if item is not None]
    total = int(r.get("comments_num") or r.get("count") or len(items))
    has_more = (safe_page * safe_size < total) if total > 0 else (len(raw_list) >= safe_size)
    return {
        "count": total,
        "page": safe_page,
        "hasMore": has_more,
        "list": items,
    }
