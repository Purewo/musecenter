
from flask import Blueprint, request
from app.utils.auth import current_user_id, require_auth
from app.utils.common import api_response
from app.extensions import db
from app.models.user import User, Favorite, PlayHistory
from app.models.media import MediaFile
from app.models.storage import StorageSource
import math

bp = Blueprint('user', __name__, url_prefix='/api/user')

def _get_source_map():
    """Helper to fetch source metadata for icons"""
    all_sources = db.session.query(StorageSource.id, StorageSource.status, StorageSource.type).all()
    return {s.id: {'status': s.status, 'type': s.type} for s in all_sources}

@bp.route('/profile', methods=['GET'])
def get_user_profile():
    user_id = current_user_id()
    user = User.query.get(user_id)
    if not user:
        user = User(id=user_id, nickname='MusicLover', vip_level=1)
        db.session.add(user)
        db.session.commit()

    return api_response(data={
        "id": user.id,
        "nickname": user.nickname,
        "vipLevel": user.vip_level,
        "avatarUrl": user.avatar_url,
        "roles": ["user", "vip"] if user.vip_level > 0 else ["user"]
    })

@bp.route('/favorites', methods=['GET'])
@require_auth
def get_favorites():
    page = request.args.get('page', 1, type=int)
    page_size = request.args.get('pageSize', 20, type=int)

    query = Favorite.query.filter_by(user_id=current_user_id()).order_by(Favorite.added_at.desc())
    pagination = query.paginate(page=page, per_page=page_size, error_out=False)

    source_map = _get_source_map()
    items = []
    for fav in pagination.items:
        if not fav.song: continue
        song_data = fav.song.to_dict(source_map)
        items.append(song_data)

    total_pages = int(math.ceil(pagination.total / page_size)) if page_size > 0 else 0

    return api_response(data={
        "list": items,
        "pagination": {
            "page": page,
            "pageSize": page_size,
            "total": pagination.total,
            "totalPages": total_pages,
            "hasNextPage": page < total_pages
        }
    })

@bp.route('/history', methods=['GET'])
@require_auth
def get_play_history():
    page = request.args.get('page', 1, type=int)
    page_size = request.args.get('pageSize', 20, type=int)

    query = PlayHistory.query.filter_by(user_id=current_user_id()).order_by(PlayHistory.played_at.desc())
    pagination = query.paginate(page=page, per_page=page_size, error_out=False)

    source_map = _get_source_map()
    items = []
    for h in pagination.items:
        if not h.song: continue
        song_data = h.song.to_dict(source_map)
        items.append(song_data)

    total_pages = int(math.ceil(pagination.total / page_size)) if page_size > 0 else 0

    return api_response(data={
        "list": items,
        "pagination": {
            "page": page,
            "pageSize": page_size,
            "total": pagination.total,
            "totalPages": total_pages,
            "hasNextPage": page < total_pages
        }
    })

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
