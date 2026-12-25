"""Metadata scraping endpoints mounted under /api/library."""

from flask import Blueprint, current_app, request

from app.extensions import db
from app.models.media import MediaFile
from app.services import metadata_scraper
from app.utils.auth import current_user_id, require_auth, require_role
from app.utils.common import BizCode, api_error, api_response


bp = Blueprint("scraper", __name__)


@bp.route("/songs/<int:song_id>/scrape", methods=["POST"])
@require_role("admin")
def scrape_song(song_id: int):
    media = db.session.get(MediaFile, song_id)
    if not media:
        return api_error("song not found", code=BizCode.NOT_FOUND, http_status=404)

    body = request.get_json(silent=True) or {}
    mode = (body.get("mode") or "fill_missing").strip()
    dry_run = bool(body.get("dryRun", False))
    candidate = body.get("candidate") if isinstance(body.get("candidate"), dict) else None
    include_cover = bool(body.get("includeCover", True))
    include_lyrics = bool(body.get("includeLyrics", False))
    overwrite_manual_cover = bool(body.get("overwriteManualCover", False))

    try:
        result = metadata_scraper.scrape_single_song(
            media,
            actor=current_user_id() or "admin",
            mode=mode,
            dry_run=dry_run,
            candidate=candidate,
            include_cover=include_cover,
            include_lyrics=include_lyrics,
            overwrite_manual_cover=overwrite_manual_cover,
        )
        return api_response(data=result)
    except Exception as exc:
        db.session.rollback()
        return api_error(f"刮削失败: {exc}", code=50200, http_status=502)


@bp.route("/scrape/directories", methods=["GET"])
@require_role("admin")
def scrape_directories():
    source_id = (request.args.get("sourceId") or "").strip() or None
    rows = metadata_scraper.list_scrape_directories(source_id=source_id)
    return api_response(data={"list": rows})


@bp.route("/scrape/status", methods=["GET"])
@require_auth
def scrape_status():
    return api_response(data=metadata_scraper.get_scrape_state_dict())


@bp.route("/actions/scrape", methods=["POST"])
@require_role("admin")
def start_scrape():
    body = request.get_json(silent=True) or {}
    source_id = (body.get("sourceId") or "").strip() or None
    target_path = (body.get("targetPath") or "").strip() or None
    song_ids = body.get("songIds") if isinstance(body.get("songIds"), list) else None
    mode = (body.get("mode") or "fill_missing").strip()
    include_cover = bool(body.get("includeCover", True))
    include_lyrics = bool(body.get("includeLyrics", False))

    try:
        state = metadata_scraper.start_batch_scrape(
            current_app._get_current_object(),
            actor=current_user_id() or "admin",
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
        return api_error(str(exc), code=BizCode.SERVER_ERROR, http_status=500)
    except ValueError as exc:
        return api_error(str(exc), code=BizCode.PARAM_ERROR, http_status=400)


@bp.route("/actions/scrape/stop", methods=["POST"])
@require_role("admin")
def stop_scrape():
    ok = metadata_scraper.request_stop_scrape()
    if not ok:
        return api_error("当前没有运行中的刮削任务", code=BizCode.PARAM_ERROR, http_status=400)
    return api_response(data=None, message="已请求停止刮削任务")
