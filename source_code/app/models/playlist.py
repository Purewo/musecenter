
from app.extensions import db
from datetime import datetime

class PlaylistTrack(db.Model):
    """歌单歌曲关联表"""
    __tablename__ = 'playlist_track'
    id = db.Column(db.Integer, primary_key=True)
    playlist_id = db.Column(db.String(50), db.ForeignKey('playlist.id'), nullable=False, index=True)
    song_id = db.Column(db.Integer, db.ForeignKey('media_file.id'), nullable=False, index=True)
    sort_order = db.Column(db.Integer, default=0)
    added_at = db.Column(db.DateTime, default=datetime.utcnow)

    # [Safe Reference] 使用字符串 'MediaFile'
    song = db.relationship('MediaFile')


class Playlist(db.Model):
    """播放列表模型"""
    __tablename__ = 'playlist'

    id = db.Column(db.String(50), primary_key=True, comment='播放列表ID')
    name = db.Column(db.String(100), nullable=False, comment='播放列表名称')
    description = db.Column(db.String(255), comment='描述')
    cover_url = db.Column(db.String(255), comment='封面图片URL')
    cover_source = db.Column(db.String(16), nullable=False, default='auto', server_default='auto')
    # Snapshot of the selected song's effective cover; no cascading dependency.
    cover_song_id = db.Column(db.Integer, nullable=True)
    user_id = db.Column(db.String(50), db.ForeignKey('user.id'), nullable=False, comment='创建者ID')

    # [New Feature] 歌单自定义排序字段
    sort_order = db.Column(db.Integer, default=0, index=True, comment='自定义排序权重')

    created_at = db.Column(db.DateTime, default=datetime.utcnow, comment='创建时间')
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, comment='更新时间')

    # [Safe Reference] 使用字符串 'User' 避免导入模块
    creator = db.relationship('User', back_populates='playlists')
    
    # 关联 PlaylistTrack
    tracks = db.relationship('PlaylistTrack', backref='playlist', cascade='all, delete-orphan')

    @property
    def songs(self):
        """返回此歌单包含的 MediaFile 对象列表"""
        return [track.song for track in self.tracks if track.song]
    
    def to_dict(self):
        return {
            'id': self.id,
            'name': self.name,
            'description': self.description,
            'coverUrl': self.cover_url,
            'coverSource': self.cover_source or 'auto',
            'coverSongId': str(self.cover_song_id) if self.cover_song_id is not None else None,
            'creator': self.creator.nickname if self.creator else None,
            'trackCount': len(self.tracks),
            'order': self.sort_order,  # [New] Return custom order
            'createdAt': self.created_at.strftime('%a, %d %b %Y %H:%M:%S GMT') if self.created_at else None,
            'updatedAt': self.updated_at.strftime('%a, %d %b %Y %H:%M:%S GMT') if self.updated_at else None
        }
