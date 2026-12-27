"""Metadata scraper service for single songs and directory/source batch runs (db_only + audited)."""

from datetime import datetime
from difflib import SequenceMatcher
import io
import json
import os
import posixpath
import re
import threading
import time

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from werkzeug.datastructures import FileStorage

from app.extensions import db
from app.models.media import MediaFile
from app.models.metadata_audit import MetadataEditAudit
from app.models.scrape_job import ScrapeState
from app.models.storage import StorageSource
from app.services import kugou_client
from app.services.kugou_access import owner_id, worker_actor
from app.services.song_cover_service import image_data, persist_asset, snapshot_existing
from app.utils.cache import save_lyrics_file


PLACEHOLDER_VALUES = {
    "",
    "unknown",
    "unkown",
    "unknown artist",
    "unkown artist",
    "unknown album",
    "unkown album",
    "未知歌手",
    "未知专辑",
    "none",
}

NOISE_SUFFIX_RE = re.compile(
    r"[\(\[【（]\s*(?:flac|hi-?res|sq|hq|320k|128k|lossless|无损|高品质|母带|伴奏|live|现场版?|官方版)\s*[\)\]】）]",
    re.IGNORECASE,
)
TRACK_PREFIX_RE = re.compile(r"^\s*\d{1,3}\s*[-._、\s]+\s*")


def is_missing_text(val: str | None) -> bool:
    if val is None:
        return True
    return val.strip().casefold() in PLACEHOLDER_VALUES


def _clean_text_for_match(val: str | None) -> str:
    s = (val or "").strip()
    s = NOISE_SUFFIX_RE.sub("", s)
    s = re.sub(r"[\s\-_·•()\[\]（）【】《》\"'.,!?！？]+", "", s)
    return s.casefold()


def parse_filename_hint(file_name: str | None) -> tuple[str | None, str | None]:
    stem = os.path.splitext((file_name or "").strip())[0]
    stem = TRACK_PREFIX_RE.sub("", stem)
    stem = NOISE_SUFFIX_RE.sub("", stem).strip()
    if " - " in stem:
        left, right = stem.split(" - ", 1)
        return left.strip() or None, right.strip() or None
    if "-" in stem and stem.count("-") == 1:
        left, right = stem.split("-", 1)
        if len(left.strip()) >= 1 and len(right.strip()) >= 1:
            return left.strip(), right.strip()
    return None, stem or None


def build_search_query(media: MediaFile) -> tuple[str, str, str]:
    """Return (search_query, expected_title, expected_artist) for a MediaFile."""
    fn_artist, fn_title = parse_filename_hint(media.file_name)
    raw_title = media.title if not is_missing_text(media.title) else None
    raw_artist = media.artist if not is_missing_text(media.artist) else None

    # If title looks like an unparsed filename ("Artist - Song.flac"), split it cleanly
    if raw_title and raw_title.lower().endswith((".mp3", ".flac", ".m4a", ".wav", ".ogg")):
        a2, t2 = parse_filename_hint(raw_title)
        raw_title = t2 or raw_title
        raw_artist = raw_artist or a2

    title = (raw_title or fn_title or "").strip()
    artist = (raw_artist or fn_artist or "").strip()
    title = NOISE_SUFFIX_RE.sub("", title).strip()

    if artist and title:
        query = f"{title} {artist}"
    else:
        query = title or artist or os.path.splitext(media.file_name or "")[0]
    return query.strip(), title, artist


def _sim(a: str, b: str) -> float:
    na, nb = _clean_text_for_match(a), _clean_text_for_match(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if na in nb or nb in na:
        return 0.86
    return SequenceMatcher(None, na, nb).ratio()


def score_candidate(media: MediaFile, cand: dict, expected_title: str, expected_artist: str) -> float:
    c_title = cand.get("title") or ""
    c_artist = cand.get("artist") or ""

    t_score = _sim(expected_title, c_title)
    a_score = _sim(expected_artist, c_artist) if expected_artist else 0.5
    text_score = t_score * 55.0 + a_score * 25.0

    # Also tolerate swapped "Title - Artist" vs "Artist - Title" filenames
    if expected_artist and expected_title:
        swapped_score = _sim(expected_artist, c_title) * 55.0 + _sim(expected_title, c_artist) * 25.0
        text_score = max(text_score, swapped_score)

    score = text_score

    # Duration match bonus (up to +20 pts)
    m_dur = int(media.duration or 0)
    c_dur = int(cand.get("duration") or 0)
    if m_dur > 0 and c_dur > 0:
        diff = abs(m_dur - c_dur)
        if diff <= 3:
            score += 20.0
        elif diff <= 8:
            score += 14.0
        elif diff <= 15:
            score += 6.0
        elif diff >= 60:
            score -= 12.0
    else:
        score += 8.0

    if cand.get("album"):
        score += 2.0
    if cand.get("coverUrl"):
        score += 2.0
    return round(max(0.0, min(100.0, score)), 1)


def _needs_scraping(media: MediaFile, mode: str, include_cover: bool) -> bool:
    if mode == "overwrite":
        return True
    missing_text = (
        is_missing_text(media.title)
        or is_missing_text(media.artist)
        or is_missing_text(media.album)
        or not media.year
    )
    missing_cover = include_cover and not media.effective_cover_id
    return missing_text or missing_cover


def _compute_patch(media: MediaFile, match: dict, album_info: dict | None, mode: str) -> dict:
    patch = {}
    cand_title = (match.get("title") or "").strip() or None
    cand_artist = (match.get("artist") or "").strip() or None
    cand_album = (match.get("album") or (album_info or {}).get("albumName") or "").strip() or None
    cand_year = match.get("year") or (album_info or {}).get("year")
    cand_genre = (album_info or {}).get("genre")

    overwrite = mode == "overwrite"
    if cand_title and (overwrite or is_missing_text(media.title) or (media.title and media.title == media.file_name)):
        if media.title != cand_title:
            patch["title"] = cand_title
    if cand_artist and (overwrite or is_missing_text(media.artist)):
        if media.artist != cand_artist:
            patch["artist"] = cand_artist
    if cand_album and (overwrite or is_missing_text(media.album)):
        if media.album != cand_album:
            patch["album"] = cand_album
    if cand_year and (overwrite or not media.year):
        if media.year != cand_year:
            patch["year"] = cand_year
    if cand_genre and (overwrite or not media.genre):
        if media.genre != cand_genre:
            patch["genre"] = cand_genre[:64]
    return patch


def scrape_single_song(
    media: MediaFile,
    *,
    actor: str = "admin",
    mode: str = "fill_missing",
    dry_run: bool = False,
    candidate: dict | None = None,
    include_cover: bool = True,
    include_lyrics: bool = False,
    overwrite_manual_cover: bool = False,
    min_score: float = 42.0,
) -> dict:
    """Scrape metadata for one song in db_only mode with audit logging."""
    if owner_id(admin=True) != actor or not kugou_client.is_kugou_enabled():
        raise PermissionError("酷狗外部源不可用")
    mode = "overwrite" if mode == "overwrite" else "fill_missing"
    query, exp_title, exp_artist = build_search_query(media)

    ranked_candidates = []
    chosen = candidate
    if chosen is None:
        search_res = kugou_client.search_songs(query, page=1, page_size=8)
        raw_cands = search_res.get("list") or []
        for item in raw_cands:
            sc = score_candidate(media, item, exp_title, exp_artist)
            ranked_candidates.append({**item, "matchScore": sc})
        ranked_candidates.sort(key=lambda x: x["matchScore"], reverse=True)
        if ranked_candidates and ranked_candidates[0]["matchScore"] >= min_score:
            chosen = ranked_candidates[0]
    else:
        sc = score_candidate(media, chosen, exp_title, exp_artist)
        # A round-tripped UI candidate is metadata, never an upstream fetch target.
        chosen = {key: chosen.get(key) for key in ("hash", "albumId", "title", "artist", "album", "duration", "year", "ext")}
        chosen["matchScore"] = sc
        ranked_candidates = [chosen]

    if not chosen:
        return {
            "status": "not_found",
            "songId": str(media.id),
            "query": query,
            "candidates": ranked_candidates[:5],
            "matched": None,
            "changed": {},
            "coverUpdated": False,
            "lyricsUpdated": False,
            "song": media.to_dict(),
        }

    album_info = kugou_client.get_album_detail(chosen.get("albumId"))
    patch = _compute_patch(media, chosen, album_info, mode)
    hd_cover_url = (album_info or {}).get("coverUrl") or chosen.get("coverUrlHd") or chosen.get("coverUrl")

    can_update_cover = bool(
        include_cover
        and hd_cover_url
        and kugou_client.can_fetch_media(hd_cover_url)
        and (
            not media.effective_cover_id
            or (mode == "overwrite" and (overwrite_manual_cover or not media.manual_cover_id))
        )
    )

    if dry_run:
        return {
            "status": "preview",
            "songId": str(media.id),
            "query": query,
            "candidates": ranked_candidates[:5],
            "matched": chosen,
            "previewPatch": patch,
            "willUpdateCover": can_update_cover,
            "previewCoverUrl": hd_cover_url if can_update_cover else None,
            "song": media.to_dict(),
        }

    changed = {}
    for field, new_val in patch.items():
        old_val = getattr(media, field)
        if old_val != new_val:
            setattr(media, field, new_val)
            changed[field] = {"from": old_val, "to": new_val}

    cover_updated = False
    if can_update_cover:
        img_pack = kugou_client.download_image_bytes(hd_cover_url)
        if img_pack:
            raw_bytes, mime = img_pack
            try:
                validated_raw, validated_mime = image_data(
                    FileStorage(io.BytesIO(raw_bytes), filename="scraped_cover.jpg", content_type=mime)
                )
                snapshot_existing(media)
                asset = persist_asset(validated_raw, validated_mime)
                old_cover = media.effective_cover_id
                media.cover_id = asset.id
                media.cover_source = "remote"
                if media.cover_mode == "cleared":
                    media.cover_mode = None
                if overwrite_manual_cover and media.manual_cover_id:
                    media.manual_cover_id = None
                    media.cover_mode = None
                if old_cover != asset.id:
                    changed["cover"] = {"from": old_cover, "to": asset.id}
                    cover_updated = True
            except Exception:
                pass

    lyrics_updated = False
    if include_lyrics and not media.manual_lyrics_id:
        lrc = kugou_client.fetch_kugou_lyrics(chosen.get("hash") or "", f"{chosen.get('artist', '')} - {chosen.get('title', '')}")
        if lrc:
            lid = save_lyrics_file(lrc)
            if lid:
                media.manual_lyrics_id = lid
                media.lyrics_source = "manual"
                lyrics_updated = True

    audit_id = None
    if changed or cover_updated or lyrics_updated:
        media.cover_version = (media.cover_version or 1) + 1
        if changed:
            audit = MetadataEditAudit(song_id=media.id, mode="scrape_db_only", actor=actor or "admin")
            audit.changes = changed
            db.session.add(audit)
            db.session.flush()
            audit_id = audit.id
        db.session.commit()

    return {
        "status": "updated" if (changed or cover_updated or lyrics_updated) else "skipped",
        "songId": str(media.id),
        "query": query,
        "matched": chosen,
        "changed": changed,
        "coverUpdated": cover_updated,
        "lyricsUpdated": lyrics_updated,
        "auditId": audit_id,
        "song": media.to_dict(),
    }


def _strip_source_prefix(raw_path: str | None, source: StorageSource | None = None) -> str:
    """Convert canonical/URI storage paths (e.g. webdav://host/root/sub/a.flac) to source-relative /sub/a.flac."""
    if not raw_path:
        return "/"
    p = raw_path.replace("\\", "/").strip()
    # Remove accidental leading slash before URI scheme (e.g. /webdav://host/...)
    p = re.sub(r"^/+([a-zA-Z][a-zA-Z0-9+.-]*://)", r"\1", p)
    m = re.match(r"^(webdav|ftp|sftp)://[^/]+(.*)$", p, flags=re.IGNORECASE)
    if m:
        p = m.group(2) or "/"
    else:
        m_smb = re.match(r"^smb://[^/]+/[^/]+(.*)$", p, flags=re.IGNORECASE)
        if m_smb:
            p = m_smb.group(1) or "/"
    if not p.startswith("/"):
        p = "/" + p

    if source is not None:
        cfg = source.config or {}
        candidates = []
        root_cfg = (cfg.get("path") or "").replace("\\", "/").strip()
        if root_cfg and root_cfg != "/":
            root_cfg = re.sub(r"^(webdav|ftp|sftp)://[^/]+", "", root_cfg, flags=re.IGNORECASE)
            root_cfg = re.sub(r"^smb://[^/]+/[^/]+", "", root_cfg, flags=re.IGNORECASE)
            if not root_cfg.startswith("/"):
                root_cfg = "/" + root_cfg
            candidates.append(root_cfg.rstrip("/"))
        for prefix in candidates:
            if not prefix or prefix == "/":
                continue
            if p == prefix:
                p = "/"
                break
            if p.startswith(prefix + "/"):
                p = p[len(prefix):]
                break

    return p if p.startswith("/") else "/" + p


def _normalize_dir_prefix(path: str | None, source: StorageSource | None = None) -> str:
    raw = _strip_source_prefix(path, source=source) if path else "/"
    if not raw or raw == "/":
        return "/"
    return raw.rstrip("/")


def _parent_directory(file_path: str | None, source: StorageSource | None = None) -> str:
    if not file_path:
        return "/"
    norm = _strip_source_prefix(file_path, source=source)
    parent = posixpath.dirname(norm)
    return parent if parent.startswith("/") else "/" + parent


def _matches_directory(file_path: str | None, dir_prefix: str, source: StorageSource | None = None) -> bool:
    if dir_prefix == "/":
        return True
    norm = _strip_source_prefix(file_path, source=source)
    return norm == dir_prefix or norm.startswith(dir_prefix + "/")


def list_scrape_directories(source_id: str | None = None) -> list[dict]:
    """Return distinct library directories (source-relative) with total & missing-metadata counts."""
    source_map = {s.id: s for s in StorageSource.query.all()}
    query = MediaFile.query
    if source_id:
        query = query.filter_by(source_id=source_id)

    buckets: dict[tuple[str, str], dict] = {}
    for media in query.all():
        sid = media.source_id or ""
        src = source_map.get(sid)
        parent = _parent_directory(media.file_path, source=src)
        key = (sid, parent)
        if key not in buckets:
            buckets[key] = {
                "sourceId": sid,
                "sourceName": src.name if src else "未知存储源",
                "path": parent,
                "songCount": 0,
                "missingMetaCount": 0,
            }
        buckets[key]["songCount"] += 1
        if _needs_scraping(media, "fill_missing", include_cover=True):
            buckets[key]["missingMetaCount"] += 1

    rows = list(buckets.values())
    rows.sort(key=lambda r: (r["sourceName"], r["path"]))
    return rows


def get_scrape_state_dict() -> dict:
    row = db.session.get(ScrapeState, 1)
    if row is None:
        return ScrapeState.default().to_dict()
    return row.to_dict()


def request_stop_scrape() -> bool:
    row = db.session.get(ScrapeState, 1)
    if not row or not row.is_scraping:
        return False
    row.stop_requested = True
    row.last_updated_at = datetime.utcnow()
    db.session.commit()
    return True


def _batch_scrape_worker(app, song_ids: list[int], actor: str, mode: str, include_cover: bool, include_lyrics: bool):
    with app.app_context(), worker_actor(actor, admin=True):
        recent = []
        errors = []
        try:
            for sid in song_ids:
                if owner_id(admin=True) != actor or not kugou_client.is_kugou_enabled():
                    break
                state = db.session.get(ScrapeState, 1)
                if state and state.stop_requested:
                    break
                media = db.session.get(MediaFile, sid)
                if not media:
                    continue

                if state:
                    state.current_song_id = media.id
                    state.current_song_title = media.title or media.file_name or str(media.id)
                    state.last_updated_at = datetime.utcnow()
                    db.session.commit()

                if not _needs_scraping(media, mode, include_cover):
                    state = db.session.get(ScrapeState, 1)
                    if state:
                        state.processed_count += 1
                        state.skipped_count += 1
                        state.last_updated_at = datetime.utcnow()
                        db.session.commit()
                    continue

                try:
                    res = scrape_single_song(
                        media,
                        actor=actor,
                        mode=mode,
                        dry_run=False,
                        include_cover=include_cover,
                        include_lyrics=include_lyrics,
                    )
                    st = res["status"]
                    recent.insert(0, {
                        "songId": str(media.id),
                        "title": media.title or media.file_name,
                        "artist": media.artist,
                        "status": st,
                        "changedFields": list((res.get("changed") or {}).keys()),
                        "coverUpdated": bool(res.get("coverUpdated")),
                    })
                    recent = recent[:25]

                    state = db.session.get(ScrapeState, 1)
                    if state:
                        state.processed_count += 1
                        if st == "updated":
                            state.updated_count += 1
                        else:
                            state.skipped_count += 1
                        state.recent_results_json = json.dumps(recent, ensure_ascii=False)
                        state.last_updated_at = datetime.utcnow()
                        db.session.commit()
                except Exception:
                    db.session.rollback()
                    errors.append(f"[{sid}] 刮削失败")
                    errors = errors[-25:]
                    state = db.session.get(ScrapeState, 1)
                    if state:
                        state.processed_count += 1
                        state.failed_count += 1
                        state.errors_json = json.dumps(errors, ensure_ascii=False)
                        state.last_updated_at = datetime.utcnow()
                        db.session.commit()

                # Gentle pacing against upstream KuGou search API
                time.sleep(0.25)
        finally:
            state = db.session.get(ScrapeState, 1)
            if state:
                state.is_scraping = False
                state.stop_requested = False
                state.current_song_id = None
                state.current_song_title = ""
                state.last_updated_at = datetime.utcnow()
                db.session.commit()


def start_batch_scrape(
    app,
    *,
    actor: str = "admin",
    source_id: str | None = None,
    target_path: str | None = None,
    song_ids: list[int] | None = None,
    mode: str = "fill_missing",
    include_cover: bool = True,
    include_lyrics: bool = False,
) -> dict:
    row = db.session.get(ScrapeState, 1)
    if row is not None and row.is_scraping:
        raise RuntimeError("SCRAPE_BUSY")

    mode = "overwrite" if mode == "overwrite" else "fill_missing"
    source_map = {s.id: s for s in StorageSource.query.all()}
    selected_source = source_map.get(source_id) if source_id else None
    dir_prefix = _normalize_dir_prefix(target_path, source=selected_source) if target_path else None

    q = MediaFile.query
    if source_id:
        q = q.filter_by(source_id=source_id)
    if song_ids is not None:
        target_ids = [int(x) for x in song_ids if str(x).isdigit()]
        q = q.filter(MediaFile.id.in_(target_ids))
    media_list = q.order_by(MediaFile.id.asc()).all()
    if dir_prefix and dir_prefix != "/":
        media_list = [
            m for m in media_list
            if _matches_directory(m.file_path, dir_prefix, source=source_map.get(m.source_id))
        ]

    ids_to_process = [m.id for m in media_list]
    if not ids_to_process:
        raise ValueError("指定范围内未找到可刮削的歌曲")

    if row is None:
        try:
            with db.session.begin_nested():
                db.session.add(ScrapeState.default())
        except IntegrityError:
            if db.session.get(ScrapeState, 1) is None:
                raise
    now = datetime.utcnow()
    claim = db.session.execute(
        update(ScrapeState)
        .where(ScrapeState.id == 1, ScrapeState.is_scraping.is_(False))
        .values(
            is_scraping=True, mode=mode, source_id=source_id, target_path=dir_prefix,
            current_song_id=None, current_song_title="", total_count=len(ids_to_process),
            processed_count=0, updated_count=0, skipped_count=0, failed_count=0,
            stop_requested=False, errors_json="[]", recent_results_json="[]",
            started_at=now, last_updated_at=now,
        )
    )
    if claim.rowcount != 1:
        db.session.rollback()
        raise RuntimeError("SCRAPE_BUSY")
    db.session.commit()
    state = get_scrape_state_dict()

    worker = threading.Thread(
        target=_batch_scrape_worker,
        args=(app, ids_to_process, actor, mode, include_cover, include_lyrics),
        daemon=True,
        name="muse-metadata-scraper",
    )
    try:
        worker.start()
    except RuntimeError:
        row = db.session.get(ScrapeState, 1)
        row.is_scraping = False
        row.last_updated_at = datetime.utcnow()
        db.session.commit()
        raise RuntimeError("SCRAPE_START_FAILED") from None
    return state
