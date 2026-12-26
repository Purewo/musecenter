"""Persistent external music provider bindings (e.g. KuGouMusicApi)."""

import json
from datetime import datetime, timezone

from app.extensions import db


class ExternalSourceConfig(db.Model):
    __tablename__ = "external_source_configs"

    provider = db.Column(db.String(40), primary_key=True)
    enabled = db.Column(db.Boolean, nullable=False, default=False)
    base_url = db.Column(db.String(512), nullable=False, default="")
    extra_json = db.Column(db.Text, nullable=False, default="{}")
    updated_at = db.Column(
        db.DateTime,
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    def extra_dict(self) -> dict:
        try:
            parsed = json.loads(self.extra_json or "{}")
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}

    def set_extra(self, data: dict) -> None:
        self.extra_json = json.dumps(data or {}, ensure_ascii=False)
