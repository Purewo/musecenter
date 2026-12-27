"""Kugou online search, audition preview, and download-to-cloud transfer blueprint (/api/kugou)."""

from functools import wraps

from flask import Blueprint, current_app, request
from werkzeug.exceptions import HTTPException

from app.extensions import db
from app.models.kugou_transfer import KugouTransferTask
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.services import kugou_client, kugou_media as media, kugou_transfer_service
from app.services.kugou_access import owner_id
from app.services.library_uploads import WRITABLE_SOURCE_TYPES
from app.utils.auth import current_user_id, current_user_role, require_auth, require_role
from app.utils.common import BizCode, api_error, api_response


bp = Blueprint("kugou", __name__)


@bp.after_request
def _private_response(response):
    response.headers["Cache-Control"] = "no-store"
    response.vary.add("Authorization")
    return response


def _require_owner(view):
    @wraps(view)
    def guarded(*args, **kwargs):
        if not owner_id():
            return api_error("酷狗私有源仅向服务端授权账号开放", code=BizCode.NO_PERMISSION, http_status=403)
        return view(*args, **kwargs)
    return guarded


@bp.route("/status", methods=["GET"])
@require_auth
def kugou_status():
    status = kugou_client.check_status()
    is_admin = bool(owner_id(admin=True))
    writable = [
        {"id": s.id, "name": s.name, "type": s.type, "status": s.status}
        for s in StorageSource.query.filter(StorageSource.type.in_(WRITABLE_SOURCE_TYPES)).all()
    ] if is_admin else []
    reason = kugou_client.transfer_availability() if is_admin else "ADMIN_REQUIRED"
    if reason is None and not writable:
        reason = "NO_WRITABLE_SOURCE"
    if not is_admin:
        status.update(baseUrl="", hasSessionCookie=False, error=None)
    status["writableSources"] = writable
    status["defaultTargetPath"] = current_app.config.get("KUGOU_DEFAULT_TARGET_PATH", "/") if is_admin else "/"
    status["capabilities"] = {
        "canPreview": status["bound"] and status["online"] and kugou_client.media_configured(),
        "canTransfer": reason is None,
        "transferReason": reason,
    }
    return api_response(data=status)


@bp.route("/search", methods=["GET"])
@require_auth
@_require_owner
def kugou_search():
    q = (request.args.get("q") or request.args.get("keywords") or "").strip()
    if not q:
        return api_error("keyword q is required", code=BizCode.PARAM_ERROR, http_status=400)
    try:
        page = int(request.args.get("page", 1))
        page_size = int(request.args.get("pageSize", 20))
    except ValueError:
        return api_error("invalid pagination parameters", code=BizCode.PARAM_ERROR, http_status=400)
    try:
        data = kugou_client.search_songs(q, page=page, page_size=page_size)
        media.protect_artwork(data["list"])
        return api_response(data=data)
    except Exception:
        return api_error("酷狗搜索失败", code=50200, http_status=502)


@bp.route("/preview", methods=["GET"])
@require_auth
@_require_owner
def kugou_preview():
    song_hash = (request.args.get("hash") or "").strip()
    if not song_hash:
        return api_error("hash is required", code=BizCode.PARAM_ERROR, http_status=400)
    album_id = (request.args.get("albumId") or "").strip() or None
    album_audio_id = (request.args.get("albumAudioId") or "").strip() or None
    quality = (request.args.get("quality") or "viper_clear").strip()
    try:
        expected_duration = int(request.args.get("duration") or 0)
    except ValueError:
        return api_error("invalid duration", code=BizCode.PARAM_ERROR, http_status=400)
    if not kugou_client.media_configured():
        return api_error("无法获取酷狗媒体", code=50200, http_status=502)
    try:
        resolved = kugou_client.resolve_song_url(
            song_hash=song_hash,
            album_id=album_id,
            album_audio_id=album_audio_id,
            preferred_quality=quality,
            expected_duration=expected_duration,
        )
        resolved["downloadAllowed"] = (
            resolved.get("downloadAllowed", False) and current_user_role() == "admin"
            and kugou_client.transfer_availability() is None
        )
        return api_response(data=media.protect_audio(resolved))
    except Exception:
        return api_error("无法获取酷狗媒体", code=50200, http_status=502)


@bp.route("/accompany", methods=["GET"])
@require_auth
@_require_owner
def kugou_accompany():
    song_hash = (request.args.get("hash") or "").strip() or None
    album_id = (request.args.get("albumId") or "").strip() or None
    album_audio_id = (request.args.get("albumAudioId") or "").strip() or None
    title = (request.args.get("title") or "").strip()
    artist = (request.args.get("artist") or "").strip()
    q = (request.args.get("q") or "").strip()
    try:
        expected_duration = int(request.args.get("duration") or 0)
    except ValueError:
        expected_duration = 0

    if not any([song_hash, title, q]):
        return api_error("hash, title or q is required", code=BizCode.PARAM_ERROR, http_status=400)

    try:
        resolved = kugou_client.resolve_accompaniment(
            song_hash=song_hash,
            album_id=album_id,
            album_audio_id=album_audio_id,
            title=title,
            artist=artist,
            query=q,
            expected_duration=expected_duration,
        )
        return api_response(data=media.protect_audio(resolved))
    except Exception:
        return api_error("伴奏解析失败", code=50200, http_status=502)


@bp.route("/comments", methods=["GET"])
@require_auth
@_require_owner
def kugou_comments():
    song_hash = (request.args.get("hash") or "").strip() or None
    album_audio_id = (request.args.get("albumAudioId") or request.args.get("mixsongid") or "").strip() or None
    title = (request.args.get("title") or "").strip()
    artist = (request.args.get("artist") or "").strip()
    sort = (request.args.get("sort") or "hot").strip().lower()
    try:
        page = int(request.args.get("page", 1))
        page_size = int(request.args.get("pageSize", 20))
    except ValueError:
        return api_error("invalid pagination parameters", code=BizCode.PARAM_ERROR, http_status=400)

    if not any([album_audio_id, song_hash, title]):
        return api_error("albumAudioId, hash or title is required", code=BizCode.PARAM_ERROR, http_status=400)

    try:
        result = kugou_client.fetch_song_comments(
            song_hash=song_hash,
            album_audio_id=album_audio_id,
            title=title,
            artist=artist,
            sort=sort,
            page=page,
            page_size=page_size,
        )
        media.protect_artwork(result["list"])
        return api_response(data=result)
    except Exception:
        return api_error("评论加载失败", code=50200, http_status=502)


@bp.route("/comments/replies", methods=["GET"])
@require_auth
@_require_owner
def kugou_comment_replies():
    special_id = (request.args.get("specialId") or request.args.get("special_id") or "").strip()
    tid = (request.args.get("tid") or request.args.get("commentId") or "").strip()
    mixsongid = (request.args.get("albumAudioId") or request.args.get("mixsongid") or "").strip() or None
    code = (request.args.get("code") or "").strip() or None
    try:
        page = int(request.args.get("page", 1))
        page_size = int(request.args.get("pageSize", 20))
    except ValueError:
        return api_error("invalid pagination parameters", code=BizCode.PARAM_ERROR, http_status=400)

    if not special_id or not tid:
        return api_error("specialId and tid are required", code=BizCode.PARAM_ERROR, http_status=400)

    try:
        result = kugou_client.fetch_comment_replies(
            special_id=special_id,
            tid=tid,
            mixsongid=mixsongid,
            code=code,
            page=page,
            page_size=page_size,
        )
        media.protect_artwork(result["list"])
        return api_response(data=result)
    except Exception:
        return api_error("回复加载失败", code=50200, http_status=502)


def _serialize_transfer_tasks(rows: list[KugouTransferTask]) -> list[dict]:
    """Attach library coverUrl for completed songs or protected KuGou artwork URL for active tasks."""
    song_ids = [r.song_id for r in rows if r.song_id is not None]
    cover_by_song_id = {}
    if song_ids:
        for media_row in MediaFile.query.filter(MediaFile.id.in_(song_ids)).all():
            cid = media_row.effective_cover_id
            if cid:
                cover_by_song_id[media_row.id] = f"/api/library/covers/{cid}"

    serialized = []
    needs_protect = []
    for row in rows:
        item = row.to_dict()
        lib_cover = cover_by_song_id.get(row.song_id) if row.song_id is not None else None
        if lib_cover:
            item["coverUrl"] = lib_cover
        elif row.cover_url:
            item["coverUrl"] = row.cover_url
            needs_protect.append(item)
        serialized.append(item)

    if needs_protect:
        media.protect_artwork(needs_protect)
    return serialized


@bp.route("/transfer", methods=["POST"])
@require_role("admin")
@_require_owner
def kugou_transfer():
    reason = kugou_client.transfer_availability()
    if reason:
        return api_error(reason, code=BizCode.NO_PERMISSION, http_status=403)
    body = request.get_json(silent=True) or {}
    if not isinstance(body, dict):
        return api_error("a JSON object is required", code=BizCode.PARAM_ERROR, http_status=400)
    items = body.get("items", [body])
    if not isinstance(items, list) or not items:
        return api_error("items must be a nonempty array", code=BizCode.PARAM_ERROR, http_status=400)

    default_source_id = body.get("sourceId")
    default_target_path = body.get("targetPath") or current_app.config.get("KUGOU_DEFAULT_TARGET_PATH", "/")
    default_quality = body.get("quality")
    auto_lyrics = bool(body.get("autoLyrics", True))
    actor = current_user_id()
    app = current_app._get_current_object()

    created = []
    errors = []
    for item in items:
        song_hash = item.get("hash") if isinstance(item, dict) else None
        if not isinstance(song_hash, str) or not song_hash.strip() or len(song_hash) > 64:
            errors.append({"error": "missing song hash"})
            continue
        if any(item.get(key) is not None and not isinstance(item[key], str)
               for key in ("title", "artist", "album", "coverUrl", "coverUrlHd", "year")):
            errors.append({"error": "track metadata must contain strings"})
            continue
        quality = item.get("quality") or default_quality
        source_id = item.get("sourceId") or default_source_id
        target_path = item.get("targetPath") or default_target_path
        if any(value is not None and not isinstance(value, str)
               for value in (quality, source_id, target_path)):
            errors.append({"error": "quality, sourceId and targetPath must be strings"})
            continue
        try:
            task = kugou_transfer_service.enqueue_transfer(
                app,
                song_hash=song_hash,
                title=item.get("title") or "",
                artist=item.get("artist") or "",
                album=item.get("album") or "",
                album_id=item.get("albumId"),
                album_audio_id=item.get("albumAudioId"),
                year=item.get("year"),
                duration=int(item.get("duration") or 0),
                cover_url=item.get("coverUrl") or item.get("coverUrlHd"),
                quality=quality,
                source_id=source_id,
                target_path=target_path,
                actor=actor,
                auto_lyrics=auto_lyrics,
            )
            created.extend(_serialize_transfer_tasks([task]))
        except (ValueError, TypeError) as exc:
            errors.append({"title": item.get("title"), "error": str(exc)})

    if not created:
        msg = errors[0]["error"] if errors else "创建转存任务失败"
        return api_error(msg, code=BizCode.PARAM_ERROR, http_status=400)

    if len(items) == 1 and not isinstance(body.get("items"), list):
        return api_response(data=created[0], message="已加入云盘转存队列")
    return api_response(data={"tasks": created, "errors": errors}, message=f"已加入 {len(created)} 首转存任务")


@bp.route("/transfers", methods=["GET"])
@require_role("admin")
@_require_owner
def list_kugou_transfers():
    try:
        limit = max(1, min(100, int(request.args.get("limit", 30))))
    except ValueError:
        return api_error("limit must be an integer", code=BizCode.PARAM_ERROR, http_status=400)
    rows = (KugouTransferTask.query.filter_by(actor=current_user_id())
            .order_by(KugouTransferTask.created_at.desc()).limit(limit).all())
    return api_response(data={"list": _serialize_transfer_tasks(rows)})


@bp.route("/transfers/<string:task_id>", methods=["DELETE"])
@require_role("admin")
@_require_owner
def delete_kugou_transfer(task_id: str):
    row = KugouTransferTask.query.filter_by(id=task_id, actor=current_user_id()).first()
    if not row:
        return api_error("transfer task not found", code=BizCode.NOT_FOUND, http_status=404)
    if row.status not in {"completed", "failed"}:
        return api_error("transfer is still running", code=40901, http_status=409)
    db.session.delete(row)
    db.session.commit()
    return api_response(data={"id": task_id}, message="已删除转存记录")


@bp.route("/media/<string:token>", methods=["GET"])
@require_auth
@_require_owner
def kugou_media(token):
    if request.args:
        return api_error("无效媒体请求", code=BizCode.PARAM_ERROR, http_status=400)
    if (request.headers.get("X-Muse-Resolve") or "").strip() == "1":
        try:
            direct_url = media.resolve_direct_audio_url(token)
            return api_response(data={"url": direct_url})
        except HTTPException as error:
            return api_error("酷狗媒体不可用", code=50200, http_status=error.code)
    allow_redirect = (request.headers.get("X-Muse-Redirect") or "").strip() == "1"
    try:
        return media.serve(token, request.headers.get("Range"), allow_redirect=allow_redirect)
    except HTTPException as error:
        return api_error("酷狗媒体不可用", code=50200, http_status=error.code)
