"""Metadata scraping endpoints mounted under /api/library."""

from flask import Blueprint, current_app, request

from app.extensions import db
from app.models.media import MediaFile
from app.models.scrape_job import ScrapeState
from app.services import kugou_media, metadata_scraper
from app.services.kugou_access import owner_id
from app.utils.auth import require_auth, require_role
from app.utils.common import BizCode, api_error, api_response


bp = Blueprint("scraper", __name__)


@bp.after_request
def _private_response(response):
    response.headers["Cache-Control"] = "no-store"
    response.vary.add("Authorization")
    return response


@bp.route("/songs/<int:song_id>/scrape", methods=["POST"])
@require_role("admin")
def scrape_song(song_id: int):
    actor = owner_id(admin=True)
    if not actor:
        return api_error("酷狗私有源仅向服务端授权账号开放", code=BizCode.NO_PERMISSION, http_status=403)
    media = db.session.get(MediaFile, song_id)
    if not media:
        return api_error("song not found", code=BizCode.NOT_FOUND, http_status=404)

    body = request.get_json(silent=True) or {}
    if not isinstance(body, dict) or body.get("mode", "fill_missing") not in ("fill_missing", "overwrite"):
        return api_error("invalid scrape request or mode", code=BizCode.PARAM_ERROR, http_status=400)
    mode = body.get("mode", "fill_missing")
    dry_run = bool(body.get("dryRun", False))
    candidate = body.get("candidate") if isinstance(body.get("candidate"), dict) else None
    include_cover = bool(body.get("includeCover", True))
    include_lyrics = bool(body.get("includeLyrics", False))
    overwrite_manual_cover = bool(body.get("overwriteManualCover", False))

    try:
        result = metadata_scraper.scrape_single_song(
            media,
            actor=actor,
            mode=mode,
            dry_run=dry_run,
            candidate=candidate,
            include_cover=include_cover,
            include_lyrics=include_lyrics,
            overwrite_manual_cover=overwrite_manual_cover,
        )
        candidates = [*result.get("candidates", []), result.get("matched")]
        unique = {id(item): item for item in candidates if isinstance(item, dict)}
        kugou_media.protect_artwork([result, *unique.values()])
        return api_response(data=result)
    except Exception:
        db.session.rollback()
        return api_error("刮削失败", code=50200, http_status=502)


@bp.route("/scrape/directories", methods=["GET"])
@require_role("admin")
def scrape_directories():
    if not owner_id(admin=True):
        return api_error("酷狗私有源仅向服务端授权账号开放", code=BizCode.NO_PERMISSION, http_status=403)
    source_id = (request.args.get("sourceId") or "").strip() or None
    rows = metadata_scraper.list_scrape_directories(source_id=source_id)
    return api_response(data={"list": rows})


@bp.route("/scrape/status", methods=["GET"])
@require_auth
def scrape_status():
    if owner_id(admin=True):
        state = metadata_scraper.get_scrape_state_dict()
    else:
        state = ScrapeState(is_scraping=False, mode="fill_missing", processed_count=0, updated_count=0, skipped_count=0,
                            failed_count=0, total_count=0, stop_requested=False).to_dict()
    return api_response(data=state)


@bp.route("/actions/scrape", methods=["POST"])
@require_role("admin")
def start_scrape():
    actor = owner_id(admin=True)
    if not actor:
        return api_error("酷狗私有源仅向服务端授权账号开放", code=BizCode.NO_PERMISSION, http_status=403)
    body = request.get_json(silent=True) or {}
    if not isinstance(body, dict) or body.get("mode", "fill_missing") not in ("fill_missing", "overwrite"):
        return api_error("invalid scrape request or mode", code=BizCode.PARAM_ERROR, http_status=400)
    if any(body.get(key) is not None and not isinstance(body[key], str)
           for key in ("sourceId", "targetPath")):
        return api_error("sourceId and targetPath must be strings", code=BizCode.PARAM_ERROR, http_status=400)
    source_id = (body.get("sourceId") or "").strip() or None
    target_path = (body.get("targetPath") or "").strip() or None
    song_ids = body.get("songIds")
    if song_ids is not None and (not isinstance(song_ids, list) or not song_ids):
        return api_error("songIds must be a nonempty array", code=BizCode.PARAM_ERROR, http_status=400)
    if not (source_id or song_ids):
        return api_error("sourceId or songIds is required", code=BizCode.PARAM_ERROR, http_status=400)
    mode = body.get("mode", "fill_missing")
    include_cover = bool(body.get("includeCover", True))
    include_lyrics = bool(body.get("includeLyrics", False))

    try:
        state = metadata_scraper.start_batch_scrape(
            current_app._get_current_object(),
            actor=actor,
            source_id=source_id,
            target_path=target_path,
            song_ids=song_ids,
            mode=mode,
            include_cover=include_cover,
            include_lyrics=include_lyrics,
        )
        return api_response(data=state, message="元数据刮削任务已启动")
    except RuntimeError as exc:
        if str(exc) == "SCRAPE_BUSY":
            return api_error("已有刮削任务正在运行中", code=BizCode.SCAN_BUSY, http_status=409)
        return api_error("刮削启动失败", code=BizCode.SERVER_ERROR, http_status=500)
    except ValueError as exc:
        return api_error(str(exc), code=BizCode.PARAM_ERROR, http_status=400)


@bp.route("/actions/scrape/stop", methods=["POST"])
@require_role("admin")
def stop_scrape():
    if not owner_id(admin=True):
        return api_error("酷狗私有源仅向服务端授权账号开放", code=BizCode.NO_PERMISSION, http_status=403)
    ok = metadata_scraper.request_stop_scrape()
    if not ok:
        return api_error("当前没有运行中的刮削任务", code=BizCode.PARAM_ERROR, http_status=400)
    return api_response(data=None, message="已请求停止刮削任务")
