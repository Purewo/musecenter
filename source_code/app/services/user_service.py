
from datetime import datetime
from app.extensions import db
from app.models.user import Favorite, PlayHistory
from app.models.media import MediaFile

# 在旧后端中，这个限制是300。我们在此保留该设置。
HISTORY_LIMIT = 300

def add_play_history(user_id: str, track_id: int, duration: int = 0, commit: bool = True):
    """
    记录用户播放历史。
    如果记录已存在，则更新播放时间；如果不存在，则创建新记录。
    同时，会检查并维持播放历史的总数不超过 HISTORY_LIMIT。

    Args:
        user_id (str): 执行操作的用户ID。
        track_id (int): 播放的 MediaFile ID。
        duration (int): 本次播放的持续时间。

    Returns:
        PlayHistory: 已创建或更新的播放历史对象。
    """
    # 验证歌曲是否存在
    if not db.session.get(MediaFile, track_id):
        # 在service层，我们可以选择抛出异常或返回None让API层处理
        raise ValueError(f"Track with id {track_id} not found.")

    history = PlayHistory.query.filter_by(user_id=user_id, song_id=track_id).first()

    if history:
        # 如果存在，更新播放时间和时长
        history.played_at = datetime.utcnow()
        history.duration_played = duration
    else:
        # 如果不存在，创建新记录
        history = PlayHistory(
            user_id=user_id,
            song_id=track_id,
            duration_played=duration,
            played_at=datetime.utcnow()
        )
        db.session.add(history)

        # 检查是否超出历史记录限制
        count = PlayHistory.query.filter_by(user_id=user_id).count()
        if count > HISTORY_LIMIT:
            # 查询最旧的一条记录并删除
            oldest = PlayHistory.query.filter_by(user_id=user_id).order_by(PlayHistory.played_at.asc()).first()
            if oldest:
                db.session.delete(oldest)

    if commit:
        db.session.commit()
    else:
        db.session.flush()
    return history

def toggle_favorite(user_id: str, track_id: int):
    """
    切换歌曲的收藏状态。
    如果歌曲已被收藏，则取消收藏；如果未被收藏，则添加收藏。

    Args:
        user_id (str): 执行操作的用户ID。
        track_id (int): 操作的 MediaFile ID。

    Returns:
        dict: 包含当前收藏状态和更新时间。
    """
    # 验证歌曲是否存在
    media = db.session.get(MediaFile, track_id)
    if not media:
        raise ValueError(f"Track with id {track_id} not found.")

    fav = Favorite.query.filter_by(user_id=user_id, song_id=track_id).first()
    is_favorite_now = False

    if fav:
        # 如果已收藏，则删除
        db.session.delete(fav)
        is_favorite_now = False
    else:
        # 如果未收藏，则添加
        new_fav = Favorite(user_id=user_id, song_id=track_id)
        db.session.add(new_fav)
        is_favorite_now = True

    db.session.commit()
    
    return {
        "isFavorite": is_favorite_now,
        "updatedAt": datetime.utcnow()
    }
