
import uuid
from flask import Blueprint, request
from app.utils.auth import current_user_id, require_auth
from app.utils.common import api_response
from app.extensions import db
from app.models.playlist import Playlist, PlaylistTrack
from app.models.media import MediaFile

bp = Blueprint('playlist', __name__, url_prefix='/api/playlists')

def _update_playlist_cover(playlist):
    """
    [Smart Cover Update]
    当歌单内容发生变化时，重新计算封面。
    策略：取歌单中第一首（按排序）具有封面的歌曲作为歌单封面。
    如果歌单为空或所有歌都没封面，置空。
    """
    # 查询该歌单中第一首有封面的歌
    # 注意：需要 join MediaFile 以判断 cover_id 是否存在
    stmt = db.session.query(PlaylistTrack).join(MediaFile)\
        .filter(PlaylistTrack.playlist_id == playlist.id)\
        .filter(MediaFile.cover_id != None)\
        .filter(MediaFile.cover_id != "")\
        .order_by(PlaylistTrack.sort_order.asc())
    
    first_track_with_cover = stmt.first()

    if first_track_with_cover and first_track_with_cover.song:
        playlist.cover_url = f"/api/library/covers/{first_track_with_cover.song.cover_id}"
    else:
        # 设为空字符串，前端显示默认占位图
        playlist.cover_url = ""

@bp.route('/', methods=['POST'])
@require_auth
def create_playlist():
    """创建歌单 - 默认排序追加至末尾"""
    data = request.get_json() or {}
    name = data.get('name')
    description = data.get('description', '')

    if not name:
        return api_response(code=40000, message="Playlist name is required", http_status=400)

    user_id = current_user_id()
    # [Logic] 计算当前最大 order，新歌单 = max + 1
    current_max = db.session.query(db.func.max(Playlist.sort_order)).filter_by(user_id=user_id).scalar() or 0
    new_order = current_max + 1

    new_playlist = Playlist(
        id=uuid.uuid4().hex,
        user_id=user_id,
        name=name,
        description=description,
        cover_url='',
        sort_order=new_order
    )

    db.session.add(new_playlist)
    db.session.commit()

    return api_response(data={
        "id": new_playlist.id,
        "name": new_playlist.name
    })

@bp.route('/', methods=['GET'])
def get_user_playlists():
    """获取我的歌单 - 按 sort_order 升序"""
    # [Logic] Use sort_order asc
    playlists = Playlist.query.filter_by(user_id=current_user_id()).order_by(Playlist.sort_order.asc()).all()
    result = []
    for pl in playlists:
        result.append(pl.to_dict())
    return api_response(data=result)

@bp.route('/actions/reorder', methods=['POST'])
@require_auth
def reorder_playlists():
    """
    [Atomic Batch Reorder] 批量重排歌单
    Body: { "ids": ["id1", "id2", "id3"] }
    Logic: Transactional update of sort_order based on array index.
    """
    data = request.get_json() or {}
    ids = data.get('ids', [])

    if not ids or not isinstance(ids, list):
        return api_response(code=40000, message="ids array required", http_status=400)

    user_id = current_user_id()
    # 1. 查找所有涉及的歌单 (确保属于当前用户)
    playlists = Playlist.query.filter(Playlist.id.in_(ids), Playlist.user_id == user_id).all()

    # 建立映射以优化查找
    pl_map = {pl.id: pl for pl in playlists}

    try:
        for idx, pid in enumerate(ids):
            if pid in pl_map:
                pl_map[pid].sort_order = idx + 1

        db.session.commit()
        return api_response(message="Reorder successful", data=None)

    except Exception as e:
        db.session.rollback()
        return api_response(code=50000, message=f"Reorder failed: {str(e)}", http_status=500)

@bp.route('/<playlist_id>', methods=['GET'])
def get_playlist_detail(playlist_id):
    pl = Playlist.query.filter_by(id=playlist_id, user_id=current_user_id()).first()
    if not pl:
        return api_response(code=40400, message="Playlist not found", http_status=404)

    tracks_query = db.session.query(PlaylistTrack).filter_by(playlist_id=playlist_id).order_by(PlaylistTrack.sort_order.asc()).all()

    tracks_data = []
    for t in tracks_query:
        if not t.song: continue
        song_data = t.song.to_dict()
        tracks_data.append(song_data)

    info = pl.to_dict()
    # Ensure trackCount matches actual response
    info['trackCount'] = len(tracks_data)

    return api_response(data={
        "info": info,
        "tracks": tracks_data
    })

@bp.route('/<playlist_id>', methods=['PUT'])
@require_auth
def update_playlist_details(playlist_id):
    """
    修改歌单元数据
    [Restriction] 严禁在此修改 'order' / 'sort_order'
    """
    pl = Playlist.query.filter_by(id=playlist_id, user_id=current_user_id()).first()
    if not pl:
        return api_response(code=40400, message="Playlist not found", http_status=404)

    data = request.get_json() or {}

    # Only allow safe fields
    if 'name' in data: pl.name = data['name']
    if 'description' in data: pl.description = data['description']

    db.session.commit()
    return api_response(message="Updated successfully", data=None)

@bp.route('/<playlist_id>', methods=['DELETE'])
@require_auth
def delete_playlist(playlist_id):
    pl = Playlist.query.filter_by(id=playlist_id, user_id=current_user_id()).first()
    if not pl:
        return api_response(code=40400, message="Playlist not found", http_status=404)

    PlaylistTrack.query.filter_by(playlist_id=playlist_id).delete()
    db.session.delete(pl)
    db.session.commit()
    return api_response(message="Playlist deleted", data=None)

@bp.route('/<playlist_id>/tracks/reorder', methods=['PUT'])
@require_auth
def reorder_tracks(playlist_id):
    return api_response(message="Not fully implemented in v3.3.5 demo", code=20000)

@bp.route('/<playlist_id>/tracks', methods=['POST'])
@require_auth
def add_tracks_to_playlist(playlist_id):
    pl = Playlist.query.filter_by(id=playlist_id, user_id=current_user_id()).first()
    if not pl:
        return api_response(code=40400, message="Playlist not found", http_status=404)

    data = request.get_json() or {}
    song_ids = data.get('ids', [])
    if not song_ids:
        return api_response(code=40000, message="No ids provided", http_status=400)

    current_max_sort = db.session.query(db.func.max(PlaylistTrack.sort_order)) \
                           .filter_by(playlist_id=playlist_id).scalar() or 0

    added_count = 0
    for i, song_id in enumerate(song_ids):
        media = db.session.get(MediaFile, song_id)
        if not media: continue
        new_track = PlaylistTrack(playlist_id=pl.id, song_id=song_id, sort_order=current_max_sort + 1 + i)
        db.session.add(new_track)
        added_count += 1

    # [Smart Cover] 添加完成后，刷新 session 并更新封面
    db.session.flush()
    _update_playlist_cover(pl)

    db.session.commit()
    return api_response(data=None, message="Success")

@bp.route('/<playlist_id>/tracks/remove', methods=['POST'])
@require_auth
def remove_tracks(playlist_id):
    pl = Playlist.query.filter_by(id=playlist_id, user_id=current_user_id()).first()
    if not pl:
        return api_response(code=40400, message="Playlist not found", http_status=404)

    data = request.get_json() or {}
    ids = data.get('ids', [])
    if not ids: return api_response(message="Nothing to delete")

    PlaylistTrack.query.filter(
        PlaylistTrack.playlist_id == playlist_id,
        PlaylistTrack.song_id.in_(ids)
    ).delete(synchronize_session=False)

    # [Smart Cover] 删除后，刷新 session 并检查封面是否需要更新
    db.session.flush()
    _update_playlist_cover(pl)

    db.session.commit()
    return api_response(message="Tracks removed", data=None)
