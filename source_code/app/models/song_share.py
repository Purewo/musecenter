"""One fixed-lifetime, single-song grant. Never stores access JWTs or storage secrets."""
from app.extensions import db


class SongShare(db.Model):
    __tablename__ = 'song_share'
    __table_args__ = (
        db.CheckConstraint('expires_at = created_at + 86400', name='ck_song_share_fixed_lifetime'),
    )

    id = db.Column(db.String(32), primary_key=True)
    song_id = db.Column(db.Integer, nullable=False, index=True)
    creator_id = db.Column(db.String(64), nullable=False, index=True)
    binding_hash = db.Column(db.String(64), nullable=False)
    created_at = db.Column(db.BigInteger, nullable=False)
    expires_at = db.Column(db.BigInteger, nullable=False, index=True)
