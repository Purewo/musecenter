"""Durable, content-addressed song artwork. Never part of cache eviction."""
from datetime import datetime

from app.extensions import db


class SongCoverAsset(db.Model):
    __tablename__ = 'song_cover_asset'

    id = db.Column(db.String(64), primary_key=True)  # SHA-256 of decoded file bytes
    legacy_id = db.Column(db.String(32), nullable=False, index=True)  # existing MD5 URLs
    mime_type = db.Column(db.String(32), nullable=False)
    data = db.Column(db.LargeBinary, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)
