from datetime import datetime
import json

from app.extensions import db


class ScrapeState(db.Model):
    """Shared singleton state for batch metadata scraping across Gunicorn workers."""

    __tablename__ = "scrape_state"

    id = db.Column(db.Integer, primary_key=True)
    is_scraping = db.Column(db.Boolean, nullable=False, default=False)
    mode = db.Column(db.String(24), nullable=False, default="fill_missing")
    source_id = db.Column(db.String(36), nullable=True)
    target_path = db.Column(db.String(1024), nullable=True)
    current_song_id = db.Column(db.Integer, nullable=True)
    current_song_title = db.Column(db.String(256), nullable=False, default="")
    total_count = db.Column(db.Integer, nullable=False, default=0)
    processed_count = db.Column(db.Integer, nullable=False, default=0)
    updated_count = db.Column(db.Integer, nullable=False, default=0)
    skipped_count = db.Column(db.Integer, nullable=False, default=0)
    failed_count = db.Column(db.Integer, nullable=False, default=0)
    stop_requested = db.Column(db.Boolean, nullable=False, default=False)
    errors_json = db.Column(db.Text, nullable=False, default="[]")
    recent_results_json = db.Column(db.Text, nullable=False, default="[]")
    started_at = db.Column(db.DateTime, nullable=True)
    last_updated_at = db.Column(db.DateTime, nullable=True)

    def __init__(self, **kwargs):
        kwargs.setdefault("id", 1)
        kwargs.setdefault("errors_json", "[]")
        kwargs.setdefault("recent_results_json", "[]")
        super().__init__(**kwargs)

    @classmethod
    def default(cls):
        return cls(id=1, last_updated_at=datetime.utcnow())

    def to_dict(self):
        try:
            errors = json.loads(self.errors_json or "[]")
        except Exception:
            errors = []
        try:
            recent = json.loads(self.recent_results_json or "[]")
        except Exception:
            recent = []
        return {
            "isScraping": self.is_scraping,
            "mode": self.mode,
            "sourceId": self.source_id,
            "targetPath": self.target_path,
            "currentSongId": str(self.current_song_id) if self.current_song_id is not None else None,
            "currentSongTitle": self.current_song_title,
            "totalCount": self.total_count,
            "processedCount": self.processed_count,
            "updatedCount": self.updated_count,
            "skippedCount": self.skipped_count,
            "failedCount": self.failed_count,
            "stopRequested": self.stop_requested,
            "errors": errors,
            "recentResults": recent,
            "startedAt": self.started_at.timestamp() if self.started_at else None,
            "lastUpdatedAt": self.last_updated_at.timestamp() if self.last_updated_at else None,
        }
