from datetime import datetime
import json
from app.extensions import db


class MetadataEditAudit(db.Model):
    __tablename__ = 'metadata_edit_audit'

    id = db.Column(db.Integer, primary_key=True)
    song_id = db.Column(db.Integer, db.ForeignKey('media_file.id'), nullable=False, index=True)
    mode = db.Column(db.String(32), nullable=False, default='db_only')
    actor = db.Column(db.String(64), nullable=False, default='system')
    changes_json = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, index=True)

    song = db.relationship('MediaFile')

    @property
    def changes(self):
        try:
            return json.loads(self.changes_json)
        except Exception:
            return {}

    @changes.setter
    def changes(self, value):
        self.changes_json = json.dumps(value or {}, ensure_ascii=False)

    def to_dict(self):
        return {
            'id': str(self.id),
            'songId': str(self.song_id),
            'mode': self.mode,
            'actor': self.actor,
            'changes': self.changes,
            'createdAt': self.created_at.isoformat() if self.created_at else None,
        }
