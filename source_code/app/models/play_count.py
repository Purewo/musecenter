"""Verified client playback reports, separate from lossy recent-history rows."""
from datetime import datetime
from app.extensions import db


class SongPlayCount(db.Model):
    __tablename__ = 'song_play_count'
    user_id = db.Column(db.String(64), primary_key=True)
    song_id = db.Column(db.Integer, primary_key=True)
    play_count = db.Column(db.Integer, nullable=False, default=0)


class PlayEvent(db.Model):
    __tablename__ = 'play_event'
    user_id = db.Column(db.String(64), primary_key=True)
    event_id = db.Column(db.String(64), primary_key=True)
    song_id = db.Column(db.Integer, nullable=False)
    listened_seconds = db.Column(db.Float, nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
