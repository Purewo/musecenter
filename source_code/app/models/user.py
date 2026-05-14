
from datetime import datetime
from app.extensions import db

class User(db.Model):
    """用户表"""
    __tablename__ = 'user'
    id = db.Column(db.String(64), primary_key=True)
    nickname = db.Column(db.String(64))
    avatar_url = db.Column(db.String(256))
    vip_level = db.Column(db.Integer, default=0)

    # [Safe Reference] 使用字符串 'Playlist' 避免导入模块，防止循环依赖
    playlists = db.relationship('Playlist', back_populates='creator', lazy='dynamic')


class Favorite(db.Model):
    """收藏表 (关联 MediaFile)"""
    __tablename__ = 'favorite'
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.String(64), db.ForeignKey('user.id'), nullable=False, index=True)
    song_id = db.Column(db.Integer, db.ForeignKey('media_file.id'), nullable=False, index=True)
    added_at = db.Column(db.DateTime, default=datetime.utcnow)

    # [Safe Reference] 使用字符串 'MediaFile'
    song = db.relationship('MediaFile')


class PlayHistory(db.Model):
    """播放历史表 (关联 MediaFile)"""
    __tablename__ = 'play_history'
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.String(64), db.ForeignKey('user.id'), nullable=False, index=True)
    song_id = db.Column(db.Integer, db.ForeignKey('media_file.id'), nullable=False, index=True)
    played_at = db.Column(db.DateTime, default=datetime.utcnow)
    duration_played = db.Column(db.Integer, default=0)

    # [Safe Reference] 使用字符串 'MediaFile'
    song = db.relationship('MediaFile')
