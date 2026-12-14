"""Account-owned recent searches; IDs provide deterministic recency ordering."""
from app.extensions import db


class SearchHistory(db.Model):
    __tablename__ = 'search_history'
    __table_args__ = (
        db.UniqueConstraint('user_id', 'keyword', name='uq_search_history_user_keyword'),
        db.Index('ix_search_history_user_id_id', 'user_id', 'id'),
        {'sqlite_autoincrement': True},
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.String(64), db.ForeignKey('user.id'), nullable=False)
    keyword = db.Column(db.String(200), nullable=False)
