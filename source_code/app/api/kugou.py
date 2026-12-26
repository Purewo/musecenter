"""Kugou online search, audition preview, and download-to-cloud transfer blueprint (/api/kugou)."""

from flask import Blueprint, current_app, request

from app.extensions import db
from app.models.kugou_transfer import KugouTransferTask
from app.models.storage import StorageSource
from app.services import kugou_client, kugou_transfer_service
from app.services.library_uploads import WRITABLE_SOURCE_TYPES
from app.utils.auth import current_user_id, require_auth, require_role
from app.utils.common import BizCode, api_error, api_response


bp = Blueprint("kugou", __name__)


@bp.route("/status", methods=["GET"])
def kugou_status():
    status = kugou_client.check_status()
    writable = [
        {"id": s.id, "name": s.name, "type": s.type, "status": s.status}
        for s in StorageSource.query.filter(StorageSource.type.in_(WRITABLE_SOURCE_TYPES)).all()
    ]
    status["writableSources"] = writable
    status["defaultTargetPath"] = current_app.config.get("KUGOU_DEFAULT_TARGET_PATH", "/")
    return api_response(data=status)


@bp.route("/search", methods=["GET"])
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
        return api_response(data=data)
    except Exception as exc:
        return api_error(f"酷狗搜索失败: {exc}", code=50200, http_status=502)


@bp.route("/preview", methods=["GET"])
def kugou_preview():
    song_hash = (request.args.get("hash") or "").strip()
    if not song_hash:
        return api_error("hash is required", code=BizCode.PARAM_ERROR, http_status=400)
    album_id = (request.args.get("albumId") or "").strip() or None
    album_audio_id = (request.args.get("albumAudioId") or "").strip() or None
    quality = (request.args.get("quality") or "viper_clear").strip()
    expected_duration = int(request.args.get("duration") or 0)
    try:
        resolved = kugou_client.resolve_song_url(
            song_hash=song_hash,
            album_id=album_id,
            album_audio_id=album_audio_id,
            preferred_quality=quality,
            expected_duration=expected_duration,
        )
        return api_response(data=resolved)
    except Exception as exc:
        return api_error(f"无法获取直链: {exc}", code=50200, http_status=502)


@bp.route("/accompany", methods=["GET"])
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
        return api_response(data=resolved)
    except Exception as exc:
        return api_error(f"伴奏解析失败: {exc}", code=50200, http_status=502)


@bp.route("/comments", methods=["GET"])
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
        return api_response(data=result)
    except Exception as exc:
        return api_error(f"评论加载失败: {exc}", code=50200, http_status=502)


@bp.route("/comments/replies", methods=["GET"])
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
        return api_response(data=result)
    except Exception as exc:
        return api_error(f"回复加载失败: {exc}", code=50200, http_status=502)


@bp.route("/transfer", methods=["POST"])
@require_role("admin")
def kugou_transfer():
    body = request.get_json(silent=True) or {}
    items = body.get("items") if isinstance(body.get("items"), list) else [body]
    if not items:
        return api_error("song item is required", code=BizCode.PARAM_ERROR, http_status=400)

    default_source_id = body.get("sourceId")
    default_target_path = body.get("targetPath") or current_app.config.get("KUGOU_DEFAULT_TARGET_PATH", "/")
    default_quality = body.get("quality")
    auto_lyrics = bool(body.get("autoLyrics", True))
    actor = current_user_id() or "admin"
    app = current_app._get_current_object()

    created = []
    errors = []
    for item in items:
        if not isinstance(item, dict) or not (item.get("hash") or "").strip():
            errors.append({"error": "missing song hash"})
            continue
        try:
            task = kugou_transfer_service.enqueue_transfer(
                app,
                song_hash=item["hash"],
                title=item.get("title") or "",
                artist=item.get("artist") or "",
                album=item.get("album") or "",
                album_id=item.get("albumId"),
                album_audio_id=item.get("albumAudioId"),
                year=item.get("year"),
                duration=int(item.get("duration") or 0),
                cover_url=item.get("coverUrl") or item.get("coverUrlHd"),
                quality=item.get("quality") or default_quality,
                source_id=item.get("sourceId") or default_source_id,
                target_path=item.get("targetPath") or default_target_path,
                actor=actor,
                auto_lyrics=auto_lyrics,
            )
            created.append(task.to_dict())
        except Exception as exc:
            errors.append({"title": item.get("title"), "error": str(exc)})

    if not created:
        msg = errors[0]["error"] if errors else "创建转存任务失败"
        return api_error(msg, code=BizCode.PARAM_ERROR, http_status=400)

    if len(items) == 1 and not isinstance(body.get("items"), list):
        return api_response(data=created[0], message="已加入云盘转存队列")
    return api_response(data={"tasks": created, "errors": errors}, message=f"已加入 {len(created)} 首转存任务")


@bp.route("/transfers", methods=["GET"])
@require_auth
def list_kugou_transfers():
    limit = max(1, min(100, int(request.args.get("limit", 30))))
    rows = KugouTransferTask.query.order_by(KugouTransferTask.created_at.desc()).limit(limit).all()
    return api_response(data={"list": [r.to_dict() for r in rows]})


@bp.route("/transfers/<string:task_id>", methods=["DELETE"])
@require_role("admin")
def delete_kugou_transfer(task_id: str):
    row = db.session.get(KugouTransferTask, task_id)
    if not row:
        return api_error("transfer task not found", code=BizCode.NOT_FOUND, http_status=404)
    db.session.delete(row)
    db.session.commit()
    return api_response(data={"id": task_id}, message="已删除转存记录")
