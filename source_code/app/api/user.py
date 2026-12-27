
import hashlib
import io
from pathlib import Path
import re
import uuid

from flask import Blueprint, g, request, current_app, send_file
from PIL import Image, ImageOps
from app.utils.auth import current_user_id, require_auth
from app.utils.common import api_response
from app.extensions import db
from app.models.user import User, Favorite, PlayHistory
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.playlist import Playlist

bp = Blueprint('user', __name__, url_prefix='/api/user')

AVATAR_FILENAME_RE = re.compile(r'^[A-Za-z0-9_-]+\.(?:png|jpg|jpeg|webp)$')
MAX_AVATAR_BYTES = 5 * 1024 * 1024
MAX_AVATAR_PIXELS = 25_000_000
NICKNAME_MIN, NICKNAME_MAX = 1, 32


def public_avatar_url(raw_avatar_url):
    """Map local /static/avatars/<name> to /api/user/avatars/<name> so clients behind
    API-only reverse proxies (like Nginx /api/) always load avatars cleanly while DB
    keeps /static/avatars/<name> for song_share_service compatibility."""
    if not isinstance(raw_avatar_url, str):
        return raw_avatar_url
    prefix = '/static/avatars/'
    if raw_avatar_url.startswith(prefix):
        fname = raw_avatar_url[len(prefix):]
        if AVATAR_FILENAME_RE.fullmatch(fname):
            return f'/api/user/avatars/{fname}'
    return raw_avatar_url


def _serialize_profile(user: User) -> dict:
    return {
        "id": user.id,
        "nickname": user.nickname,
        "role": user.role or "user",
        "vipLevel": user.vip_level or 0,
        "avatarUrl": public_avatar_url(user.avatar_url),
        "roles": ["user", "vip"] if (user.vip_level or 0) > 0 else ["user"],
    }


def _detect_image_ext(raw: bytes):
    if raw.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'png'
    if raw.startswith(b'\xff\xd8\xff'):
        return 'jpg'
    if len(raw) >= 12 and raw[:4] == b'RIFF' and raw[8:12] == b'WEBP':
        return 'webp'
    return None


def _normalize_avatar_bytes(raw: bytes):
    """Validate and optionally center-crop/resize avatar image to <= 512px."""
    ext = _detect_image_ext(raw)
    if not ext:
        return None, None
    try:
        with Image.open(io.BytesIO(raw)) as img:
            if img.width * img.height > MAX_AVATAR_PIXELS:
                return None, None
            img = ImageOps.exif_transpose(img)
            w, h = img.size
            side = min(w, h)
            left = (w - side) // 2
            top = (h - side) // 2
            img = img.crop((left, top, left + side, top + side))
            if side > 512:
                img = img.resize((512, 512), Image.Resampling.LANCZOS)
            out = io.BytesIO()
            if img.mode in ('RGBA', 'LA', 'P'):
                img = img.convert('RGBA')
                img.save(out, format='PNG', optimize=True)
                return out.getvalue(), 'png'
            img = img.convert('RGB')
            img.save(out, format='JPEG', quality=88, optimize=True)
            return out.getvalue(), 'jpg'
    except Exception:
        return None, None


@bp.route('/search-history', methods=['GET', 'POST', 'DELETE'])
@require_auth
def search_history():
    from app.models.search_history import SearchHistory

    keyword = None
    if request.method == 'POST':
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or not isinstance(payload.get('keyword'), str):
            return api_response(code=40000, message='keyword must be a string', http_status=400)
        keyword = payload['keyword'].strip()
        if not 1 <= len(keyword) <= 200:
            return api_response(code=40000, message='keyword must contain 1-200 characters', http_status=400)

    try:
        user_id = current_user_id()
        account_query = User.query.filter_by(id=user_id, is_active=True)
        # Serialize writes per account on databases supporting row locks. SQLite
        # serializes writers at the first DELETE, before reading/pruning history.
        account = (account_query.with_for_update() if request.method != 'GET' else account_query).first()
        if account is None:
            return api_response(code=41001, message='Active account required', http_status=401)
        records = SearchHistory.query.filter_by(user_id=user_id)
        if request.method == 'DELETE':
            records.delete(synchronize_session=False)
        elif request.method == 'POST':
            records.filter_by(keyword=keyword).delete(synchronize_session=False)
            db.session.add(SearchHistory(user_id=user_id, keyword=keyword))
            db.session.flush()
            keep = [row.id for row in records.order_by(SearchHistory.id.desc()).limit(20).all()]
            records.filter(SearchHistory.id.notin_(keep)).delete(synchronize_session=False)
        items = [row.keyword for row in records.order_by(SearchHistory.id.desc()).limit(20).all()]
        if request.method != 'GET':
            db.session.commit()
        return api_response(data={'list': items})
    except Exception:
        db.session.rollback()
        current_app.logger.exception('Account search history operation failed')
        return api_response(code=50000, message='Unable to update or load search history', http_status=500)


@bp.route('/play-events', methods=['POST'])
@require_auth
def report_effective_play():
    from app.services.play_count import record_play, EventConflict
    try:
        result = record_play(current_user_id(), request.get_json(silent=True))
        db.session.commit()
        return api_response(data=result)
    except EventConflict as exc:
        db.session.rollback()
        return api_response(code=40901, message=str(exc), http_status=409)
    except ValueError as exc:
        db.session.rollback()
        return api_response(code=40000, message=str(exc), http_status=400)
    except PermissionError:
        db.session.rollback()
        return api_response(code=41001, message='Active account required', http_status=401)
    except LookupError:
        db.session.rollback()
        return api_response(code=40400, message='Song not found', http_status=404)
    except Exception:
        return _collection_error()

@bp.after_request
def _private_user_response(response):
    response.headers['Cache-Control'] = 'no-store'
    response.vary.add('Authorization')
    return response


def _collection_query(model):
    # Missing media rows are not renderable list items and must not inflate total.
    return model.query.join(MediaFile, model.song_id == MediaFile.id).filter(
        model.user_id == current_user_id())


def _collection_error():
    db.session.rollback()
    current_app.logger.exception('Current-user collection query failed')
    return api_response(code=50000, message='Unable to load account collections', http_status=500)


def _paginated_collection(model, time_column):
    try:
        page = int(request.args.get('page', '1'))
        page_size = int(request.args.get('pageSize', '20'))
        if not 1 <= page <= 2147483647 or not 1 <= page_size <= 200:
            raise ValueError()
    except (ValueError, TypeError):
        return api_response(code=40000, message='page must be 1-2147483647; pageSize must be 1-200', http_status=400)
    try:
        query = _collection_query(model).order_by(time_column.desc(), model.id.desc())
        pagination = query.paginate(page=page, per_page=page_size, error_out=False)
        source_map = _get_source_map()
        items = [record.song.to_dict(source_map) for record in pagination.items]
        total_pages = (pagination.total + page_size - 1) // page_size
        return api_response(data={
            'list': items,
            'pagination': {'page': page, 'pageSize': page_size, 'total': pagination.total,
                           'totalPages': total_pages, 'hasNextPage': page < total_pages},
        })
    except Exception:
        return _collection_error()


@bp.route('/collection-summary', methods=['GET'])
@require_auth
def get_collection_summary():
    """Account counts use the same unpaginated predicates as their lists."""
    try:
        return api_response(data={
            'userId': current_user_id(),
            'collections': {
                'favorites': {'status': 'ready', 'count': _collection_query(Favorite).count(),
                              'scope': 'account', 'listEndpoint': '/api/user/favorites', 'reason': None},
                'playlists': {'status': 'ready', 'count': Playlist.query.filter_by(user_id=current_user_id()).count(),
                              'scope': 'account', 'listEndpoint': '/api/playlists/', 'reason': None},
                'history': {'status': 'ready', 'count': _collection_query(PlayHistory).count(),
                            'scope': 'account', 'listEndpoint': '/api/user/history', 'reason': None},
                'downloads': {'status': 'unavailable', 'count': None, 'scope': 'account_device',
                              'listEndpoint': None, 'reason': 'CLIENT_CONFIRMED_SAVE_RECORDS_REQUIRED'},
                'cloud': {'status': 'unavailable', 'count': None, 'scope': 'unattributed_shared_library',
                          'listEndpoint': None, 'reason': 'NO_ACCOUNT_CLOUD_OWNERSHIP'},
            },
        })
    except Exception:
        return _collection_error()


def _get_source_map():
    """Helper to fetch source metadata for icons"""
    all_sources = db.session.query(StorageSource.id, StorageSource.status, StorageSource.type).all()
    return {s.id: {'status': s.status, 'type': s.type} for s in all_sources}

@bp.route('/profile', methods=['GET'])
def get_user_profile():
    if g.user['is_anonymous']:
        user = User(id='default-user', nickname='MusicLover', vip_level=1)
    else:
        user = db.session.get(User, current_user_id())
    return api_response(data=_serialize_profile(user))


@bp.route('/profile', methods=['PUT', 'PATCH'])
@require_auth
def update_user_profile():
    payload = request.get_json(silent=True) or {}
    if not isinstance(payload, dict):
        return api_response(code=40000, message='请求格式无效', http_status=400)

    user = db.session.get(User, current_user_id())
    if not user or not user.is_active:
        return api_response(code=41001, message='请先登录', http_status=401)

    if 'nickname' in payload:
        raw_nick = payload.get('nickname')
        if not isinstance(raw_nick, str):
            return api_response(code=40000, message='昵称必须是字符串', http_status=400)
        nickname = re.sub(r'[\r\n\t]+', ' ', raw_nick).strip()
        if not (NICKNAME_MIN <= len(nickname) <= NICKNAME_MAX):
            return api_response(code=40000, message=f'昵称长度需在 {NICKNAME_MIN}–{NICKNAME_MAX} 个字符之间', http_status=400)
        if any(ord(c) < 32 for c in nickname):
            return api_response(code=40000, message='昵称包含不支持的控制字符', http_status=400)
        user.nickname = nickname

    db.session.commit()
    profile = _serialize_profile(user)
    return api_response(data={**profile, 'user': profile}, message='个人资料已更新')


@bp.route('/avatar', methods=['POST'])
@require_auth
def upload_user_avatar():
    user = db.session.get(User, current_user_id())
    if not user or not user.is_active:
        return api_response(code=41001, message='请先登录', http_status=401)

    file_obj = request.files.get('file') or request.files.get('avatar')
    if not file_obj:
        return api_response(code=40000, message='请选择头像图片', http_status=400)

    raw = file_obj.read(MAX_AVATAR_BYTES + 1)
    if not raw:
        return api_response(code=40000, message='头像文件为空', http_status=400)
    if len(raw) > MAX_AVATAR_BYTES:
        return api_response(code=40000, message='头像图片不能超过 5 MB', http_status=400)

    processed, ext = _normalize_avatar_bytes(raw)
    if not processed or not ext:
        return api_response(code=40000, message='仅支持 PNG / JPG / WEBP 图片格式', http_status=400)

    if not current_app.static_folder:
        return api_response(code=50000, message='静态资源目录不可用', http_status=500)

    avatars_dir = (Path(current_app.static_folder) / 'avatars').resolve()
    avatars_dir.mkdir(parents=True, exist_ok=True)

    user_tag = hashlib.sha256(user.id.encode('utf-8')).hexdigest()[:12]
    filename = f'u_{user_tag}_{uuid.uuid4().hex[:10]}.{ext}'
    dest = (avatars_dir / filename).resolve()
    if avatars_dir not in dest.parents:
        return api_response(code=40000, message='非法文件名', http_status=400)

    old_avatar = user.avatar_url
    dest.write_bytes(processed)

    user.avatar_url = f'/static/avatars/{filename}'
    try:
        db.session.commit()
    except Exception:
        db.session.rollback()
        try:
            dest.unlink(missing_ok=True)
        except OSError:
            current_app.logger.warning('Could not remove uncommitted avatar file')
        raise

    # Best-effort cleanup of this user's previous uploaded avatar file
    if isinstance(old_avatar, str) and old_avatar.startswith(f'/static/avatars/u_{user_tag}_'):
        old_name = old_avatar[len('/static/avatars/'):]
        if old_name != filename and AVATAR_FILENAME_RE.fullmatch(old_name):
            old_path = (avatars_dir / old_name).resolve()
            if avatars_dir in old_path.parents and old_path.is_file():
                try:
                    old_path.unlink()
                except OSError:
                    pass

    profile = _serialize_profile(user)
    return api_response(data={**profile, 'user': profile}, message='头像已更新')


@bp.route('/avatars/<filename>', methods=['GET'])
def serve_user_avatar(filename):
    if not AVATAR_FILENAME_RE.fullmatch(filename) or not current_app.static_folder:
        return api_response(code=40400, message='头像不存在', http_status=404)
    avatars_dir = (Path(current_app.static_folder) / 'avatars').resolve()
    path = (avatars_dir / filename).resolve()
    if avatars_dir not in path.parents or not path.is_file():
        return api_response(code=40400, message='头像不存在', http_status=404)
    response = send_file(str(path), max_age=31536000)
    response.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    return response

@bp.route('/favorites', methods=['GET'])
@require_auth
def get_favorites():
    return _paginated_collection(Favorite, Favorite.added_at)

@bp.route('/history', methods=['GET'])
@require_auth
def get_play_history():
    return _paginated_collection(PlayHistory, PlayHistory.played_at)

@bp.route('/favorites/add', methods=['POST'])
@require_auth
def add_favorite():
    data = request.get_json()
    song_id = data.get('id')

    if not song_id: return api_response(code=40000, message="id required", http_status=400)

    song = db.session.get(MediaFile, song_id)
    if not song: return api_response(code=40400, message="Song not found", http_status=404)

    user_id = current_user_id()
    existing = Favorite.query.filter_by(user_id=user_id, song_id=song_id).first()
    if not existing:
        new_fav = Favorite(user_id=user_id, song_id=song_id)
        db.session.add(new_fav)
        db.session.commit()

    return api_response(data={"isFavorite": True}, message="Added")
