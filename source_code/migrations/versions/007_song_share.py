"""Persist fixed 24-hour single-song shares without changing existing data."""
from alembic import op
import sqlalchemy as sa

revision = '007_song_share'
down_revision = '006_playlist_cover'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'song_share',
        sa.Column('id', sa.String(32), primary_key=True),
        sa.Column('song_id', sa.Integer, nullable=False),
        sa.Column('creator_id', sa.String(64), nullable=False),
        sa.Column('binding_hash', sa.String(64), nullable=False),
        sa.Column('created_at', sa.BigInteger, nullable=False),
        sa.Column('expires_at', sa.BigInteger, nullable=False),
        sa.CheckConstraint('expires_at = created_at + 86400', name='ck_song_share_fixed_lifetime'),
    )
    for column in ('song_id', 'creator_id', 'expires_at'):
        op.create_index('ix_song_share_' + column, 'song_share', [column])


def downgrade():
    op.drop_table('song_share')
