from datetime import datetime
from app.extensions import db


class UploadHistory(db.Model):
    __tablename__ = 'upload_history'

    id = db.Column(db.Integer, primary_key=True)
    kind = db.Column(db.String(16), nullable=False, index=True)  # 'song' | 'lyrics'
    status = db.Column(db.String(16), nullable=False, index=True)  # 'success' | 'failed'
    filename = db.Column(db.String(512), nullable=True)
    file_size = db.Column(db.Integer, nullable=True)
    song_id = db.Column(db.Integer, db.ForeignKey('media_file.id', ondelete='SET NULL'), nullable=True, index=True)
    source_id = db.Column(db.String(64), nullable=True)
    target_path = db.Column(db.String(1024), nullable=True)
    actor = db.Column(db.String(64), nullable=False, default='system')
    error = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, index=True)

    song = db.relationship('MediaFile')

    def to_dict(self):
        return {
            'id': str(self.id),
            'kind': self.kind,
            'status': self.status,
            'filename': self.filename,
            'fileSize': self.file_size,
            'songId': str(self.song_id) if self.song_id else None,
            'sourceId': self.source_id,
            'targetPath': self.target_path,
            'actor': self.actor,
            'error': self.error,
            'createdAt': self.created_at.isoformat() if self.created_at else None,
        }
