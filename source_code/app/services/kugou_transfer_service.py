"""Async Kugou-to-Cloud transfer pipeline: download -> mutagen tag/cover -> upload -> library ingest."""

from datetime import datetime
import io
import re
import threading

from werkzeug.datastructures import FileStorage

from app.extensions import db
from app.models.kugou_transfer import KugouTransferTask
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.services import kugou_client, kugou_media
from app.services.kugou_access import owner_id, worker_actor
from app.services.audio_tagger import embed_audio_tags
from app.services.library_uploads import WRITABLE_SOURCE_TYPES, _process_one_upload
from app.utils.cache import save_lyrics_file


INVALID_FILENAME_CHARS = re.compile(r'[\\/:*?"<>|\x00-\x1f]+')


def sanitize_filename(artist: str, title: str, ext: str) -> str:
    safe_artist = INVALID_FILENAME_CHARS.sub(" ", (artist or "").strip()).strip()
    safe_title = INVALID_FILENAME_CHARS.sub(" ", (title or "").strip()).strip() or "Untitled"
    base = f"{safe_artist} - {safe_title}" if safe_artist else safe_title
    base = re.sub(r"\s+", " ", base)[:140].strip(" .")
    return f"{base}.{ext.lstrip('.').lower()}"


def default_writable_source() -> StorageSource | None:
    sources = StorageSource.query.filter(StorageSource.type.in_(WRITABLE_SOURCE_TYPES)).all()
    if not sources:
        return None
    connected = [s for s in sources if (s.status or "").lower() == "connected"]
    return connected[0] if connected else sources[0]


def _update_task(task_id: str, **fields):
    task = db.session.get(KugouTransferTask, task_id)
    if not task:
        return
    for k, v in fields.items():
        setattr(task, k, v)
    task.updated_at = datetime.utcnow()
    db.session.commit()


def _run_transfer_worker(app, task_id: str, auto_lyrics: bool = True):
    with app.app_context():
        task = db.session.get(KugouTransferTask, task_id)
        if task:
            with worker_actor(task.actor, admin=True):
                _process_transfer(task, auto_lyrics)


def _process_transfer(task, auto_lyrics):
    task_id = task.id
    source = db.session.get(StorageSource, task.source_id)
    if not source or source.type not in WRITABLE_SOURCE_TYPES:
        _update_task(task_id, status="failed", stage_message="目标存储源不可写", error="invalid writable source")
        return

    try:
        reason = kugou_client.transfer_availability()
        if reason:
            raise PermissionError(reason)
        _update_task(task_id, status="downloading", progress=5, stage_message="正在解析最高可用音质...")
        resolved = kugou_client.resolve_song_url(
            song_hash=task.song_hash,
            album_id=task.album_id,
            album_audio_id=task.album_audio_id,
            preferred_quality=task.requested_quality,
            expected_duration=task.duration,
            for_download=True,
        )
        q_label = resolved["qualityLabel"]
        ext = resolved["ext"]
        filename = sanitize_filename(task.artist, task.title, ext)
        _update_task(
            task_id,
            resolved_quality=resolved["quality"],
            resolved_ext=ext,
            file_size=resolved.get("fileSize") or 0,
            filename=filename,
            progress=10,
            stage_message=f"正在下载 {q_label} ({ext.upper()})...",
        )

        def on_dl_progress(frac: float):
            pct = 10 + int(frac * 50)
            try:
                _update_task(task_id, progress=pct, stage_message=f"正在下载 {q_label} ({int(frac * 100)}%)...")
            except Exception:
                db.session.rollback()

        raw_audio = kugou_client.download_audio_bytes(
            resolved["url"],
            backup_urls=resolved.get("backupUrls"),
            progress_cb=on_dl_progress,
        )

        # Enrich album year/genre/HD cover and embed into file before cloud upload
        _update_task(task_id, status="tagging", progress=64, stage_message="正在写入内嵌标签与高清封面...")
        album_info = kugou_client.get_album_detail(task.album_id)
        year = task.year or (album_info or {}).get("year")
        genre = (album_info or {}).get("genre")
        hd_cover_url = (album_info or {}).get("coverUrl")
        if hd_cover_url and not task.cover_url and kugou_client.is_approved_media_url(hd_cover_url):
            _update_task(task_id, cover_url=hd_cover_url)
        cover_pack = kugou_client.download_image_bytes(hd_cover_url)
        cover_bytes, cover_mime = cover_pack if cover_pack else (None, "image/jpeg")

        tagged_audio = embed_audio_tags(
            raw_audio,
            ext,
            title=task.title,
            artist=task.artist,
            album=task.album or (album_info or {}).get("albumName"),
            year=year,
            genre=genre,
            cover_bytes=cover_bytes,
            cover_mime=cover_mime,
        )

        _update_task(
            task_id,
            status="uploading",
            progress=74,
            file_size=len(tagged_audio),
            year=year,
            stage_message=f"正在上传至 {source.name} ({task.target_path})...",
        )

        reason = kugou_client.transfer_availability()
        if reason:
            raise PermissionError(reason)
        storage_obj = FileStorage(
            stream=io.BytesIO(tagged_audio),
            filename=filename,
            content_type="audio/flac" if ext == "flac" else "audio/mpeg",
        )
        ok_payload, err_payload = _process_one_upload(
            storage_obj,
            source,
            task.target_path,
            task.actor,
        )
        if err_payload or not ok_payload:
            _update_task(task_id, status="failed", progress=74, stage_message="上传失败", error="上传至云盘失败")
            return

        song_id = ok_payload.get("id")
        if song_id is not None:
            media = db.session.get(MediaFile, int(song_id))
            if media:
                # Ensure clean scraped title/artist/album/year even if mutagen couldn't read a container
                if task.title and (not media.title or media.title == filename):
                    media.title = task.title
                if task.artist and (not media.artist or media.artist == "Unknown Artist"):
                    media.artist = task.artist
                if task.album and (not media.album or media.album == "Unknown Album"):
                    media.album = task.album
                if year and not media.year:
                    media.year = year
                if genre and not media.genre:
                    media.genre = genre
                if auto_lyrics and not media.manual_lyrics_id:
                    lrc = kugou_client.fetch_kugou_lyrics(task.song_hash, f"{task.artist} - {task.title}")
                    if lrc:
                        lid = save_lyrics_file(lrc)
                        if lid:
                            media.manual_lyrics_id = lid
                            media.lyrics_source = "manual"
                db.session.commit()

        _update_task(
            task_id,
            status="completed",
            progress=100,
            song_id=int(song_id) if song_id is not None else None,
            stage_message=f"已转存 {q_label} 并入库",
            error=None,
        )
    except Exception as exc:
        db.session.rollback()
        _update_task(
            task_id,
            status="failed",
            stage_message="转存失败",
            error=str(exc) if isinstance(exc, PermissionError) and str(exc) in {
                "OWNER_REQUIRED", "PROVIDER_UNBOUND", "TRANSFER_DISABLED", "TRACK_DOWNLOAD_NOT_AUTHORIZED",
            } else "TRANSFER_FAILED",
        )


def _sanitize_target_path(target_path: str | None, source: StorageSource) -> str:
    """Ensure upload target_path is a clean source-relative directory (never contains webdav:// or duplicated root)."""
    raw = (target_path or "/").replace("\\", "/").strip()
    if not raw or raw == "/":
        return "/"
    raw = re.sub(r"^/+([a-zA-Z][a-zA-Z0-9+.-]*://)", r"\1", raw)
    m = re.match(r"^(webdav|ftp|sftp)://[^/]+(.*)$", raw, flags=re.IGNORECASE)
    if m:
        raw = m.group(2) or "/"
    else:
        m_smb = re.match(r"^smb://[^/]+/[^/]+(.*)$", raw, flags=re.IGNORECASE)
        if m_smb:
            raw = m_smb.group(1) or "/"
    if not raw.startswith("/"):
        raw = "/" + raw
    raw = re.sub(r"/{2,}", "/", raw)

    cfg = source.config or {}
    root_cfg = (cfg.get("path") or "").replace("\\", "/").strip()
    if root_cfg and root_cfg != "/":
        root_cfg = re.sub(r"^(webdav|ftp|sftp)://[^/]+", "", root_cfg, flags=re.IGNORECASE)
        if not root_cfg.startswith("/"):
            root_cfg = "/" + root_cfg
        root_cfg = root_cfg.rstrip("/")
        if raw == root_cfg:
            raw = "/"
        elif raw.startswith(root_cfg + "/"):
            raw = raw[len(root_cfg):]

    if (len(raw) > 1024 or any(ch in raw for ch in ("%", ":", "?", "#"))
            or any(ord(ch) < 32 for ch in raw)
            or any(part in (".", "..") or part.endswith((" ", ".")) for part in raw.split("/"))):
        raise ValueError("invalid target directory")
    return raw if raw.startswith("/") else "/" + raw


def enqueue_transfer(
    app,
    *,
    song_hash: str,
    title: str,
    artist: str,
    album: str = "",
    album_id: str | None = None,
    album_audio_id: str | None = None,
    year: str | None = None,
    duration: int = 0,
    cover_url: str | None = None,
    quality: str | None = None,
    source_id: str | None = None,
    target_path: str | None = None,
    actor: str = "admin",
    auto_lyrics: bool = True,
) -> KugouTransferTask:
    if owner_id(admin=True) != actor or kugou_client.transfer_availability():
        raise ValueError("酷狗转存不可用")
    source = db.session.get(StorageSource, source_id) if source_id else default_writable_source()
    if not source:
        raise ValueError("未找到可用的可写云盘存储源（local / webdav）")
    if source.type not in WRITABLE_SOURCE_TYPES:
        raise ValueError(f"存储源类型 {source.type} 不支持写入上传")

    clean_path = _sanitize_target_path(target_path, source)

    chain = kugou_client.build_quality_chain(quality)
    approved_cover = kugou_media.extract_approved_image_url(cover_url)
    task = KugouTransferTask(
        song_hash=song_hash.strip(),
        album_id=str(album_id).strip() if album_id else None,
        album_audio_id=str(album_audio_id).strip() if album_audio_id else None,
        title=(title or "").strip() or "未命名歌曲",
        artist=(artist or "").strip() or "未知歌手",
        album=(album or "").strip(),
        year=kugou_client.extract_year(year),
        duration=int(duration or 0),
        cover_url=approved_cover,
        requested_quality=chain[0],
        source_id=source.id,
        source_name=source.name,
        target_path=clean_path,
        actor=actor or "admin",
    )
    db.session.add(task)
    db.session.commit()

    worker = threading.Thread(
        target=_run_transfer_worker,
        args=(app, task.id, auto_lyrics),
        daemon=True,
        name=f"kugou-transfer-{task.id[:8]}",
    )
    try:
        worker.start()
    except RuntimeError:
        _update_task(task.id, status="failed", stage_message="转存失败", error="TRANSFER_START_FAILED")
    return task
