from datetime import datetime
import uuid

from app.extensions import db


class KugouTransferTask(db.Model):
    """Persistent Kugou download -> tag -> cloud-upload task shared across Gunicorn workers."""

    __tablename__ = "kugou_transfer_tasks"

    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    status = db.Column(db.String(24), nullable=False, default="queued")
    # queued | downloading | tagging | uploading | completed | failed
    progress = db.Column(db.Integer, nullable=False, default=0)
    stage_message = db.Column(db.String(256), nullable=False, default="等待开始")

    song_hash = db.Column(db.String(64), nullable=False)
    album_id = db.Column(db.String(64), nullable=True)
    album_audio_id = db.Column(db.String(64), nullable=True)
    title = db.Column(db.String(256), nullable=False, default="")
    artist = db.Column(db.String(256), nullable=False, default="")
    album = db.Column(db.String(256), nullable=False, default="")
    year = db.Column(db.String(16), nullable=True)
    duration = db.Column(db.Integer, nullable=False, default=0)
    cover_url = db.Column(db.String(1024), nullable=True)

    requested_quality = db.Column(db.String(32), nullable=False, default="viper_clear")
    resolved_quality = db.Column(db.String(32), nullable=True)
    resolved_ext = db.Column(db.String(16), nullable=True)
    file_size = db.Column(db.BigInteger, nullable=False, default=0)

    source_id = db.Column(db.String(36), nullable=False)
    source_name = db.Column(db.String(128), nullable=False, default="")
    target_path = db.Column(db.String(1024), nullable=False, default="/")
    filename = db.Column(db.String(512), nullable=True)
    song_id = db.Column(db.Integer, nullable=True)

    actor = db.Column(db.String(128), nullable=False, default="system")
    error = db.Column(db.String(512), nullable=True)

    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    def to_dict(self):
        safe_errors = {"OWNER_REQUIRED", "PROVIDER_UNBOUND", "TRANSFER_DISABLED",
                       "TRACK_DOWNLOAD_NOT_AUTHORIZED", "TRANSFER_START_FAILED"}
        error = self.error if self.error in safe_errors else ("TRANSFER_FAILED" if self.error else None)
        return {
            "id": self.id,
            "status": self.status,
            "progress": self.progress,
            "stageMessage": self.stage_message,
            "hash": self.song_hash,
            "albumId": self.album_id,
            "albumAudioId": self.album_audio_id,
            "title": self.title,
            "artist": self.artist,
            "album": self.album,
            "year": self.year,
            "duration": self.duration,
            "coverUrl": None,
            "requestedQuality": self.requested_quality,
            "resolvedQuality": self.resolved_quality,
            "resolvedExt": self.resolved_ext,
            "fileSize": self.file_size,
            "sourceId": self.source_id,
            "sourceName": self.source_name,
            "targetPath": self.target_path,
            "filename": self.filename,
            "songId": str(self.song_id) if self.song_id is not None else None,
            "actor": self.actor,
            "error": error,
            "createdAt": self.created_at.isoformat() if self.created_at else None,
            "updatedAt": self.updated_at.isoformat() if self.updated_at else None,
        }
