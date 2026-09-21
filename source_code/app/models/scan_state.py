from datetime import datetime

from app.extensions import db


class ScanState(db.Model):
    """Shared singleton state for the library scanner across Gunicorn workers."""

    __tablename__ = "scan_state"

    id = db.Column(db.Integer, primary_key=True)
    is_scanning = db.Column(db.Boolean, nullable=False, default=False)
    phase = db.Column(db.String(32), nullable=False, default="idle")
    phase_detail = db.Column(db.String(512), nullable=False, default="")
    current_source_id = db.Column(db.String(36), nullable=True)
    current_file = db.Column(db.String(512), nullable=False, default="")
    processed_count = db.Column(db.Integer, nullable=False, default=0)
    discovered_count = db.Column(db.Integer, nullable=False, default=0)
    errors_json = db.Column(db.Text, nullable=False, default="[]")
    scan_limit = db.Column(db.Integer, nullable=True)
    target_path = db.Column(db.String(1024), nullable=True)
    stop_requested = db.Column(db.Boolean, nullable=False, default=False)
    started_at = db.Column(db.DateTime, nullable=True)
    last_updated_at = db.Column(db.DateTime, nullable=True)

    def __init__(self, **kwargs):
        kwargs.setdefault("id", 1)
        kwargs.setdefault("errors_json", "[]")
        super().__init__(**kwargs)

    @classmethod
    def default(cls):
        return cls(id=1, last_updated_at=datetime.utcnow())
