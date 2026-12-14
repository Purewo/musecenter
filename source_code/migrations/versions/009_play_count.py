"""Persist only new qualified playback events; never invent old play counts."""
from alembic import op
import sqlalchemy as sa
revision = '009_play_count'
down_revision = '008_merge_share_cover'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('song_play_count', sa.Column('user_id', sa.String(64), primary_key=True),
                    sa.Column('song_id', sa.Integer, primary_key=True), sa.Column('play_count', sa.Integer, nullable=False))
    op.create_table('play_event', sa.Column('user_id', sa.String(64), primary_key=True),
                    sa.Column('event_id', sa.String(64), primary_key=True), sa.Column('song_id', sa.Integer, nullable=False),
                    sa.Column('listened_seconds', sa.Float, nullable=False), sa.Column('created_at', sa.DateTime, nullable=False))


def downgrade():
    op.drop_table('play_event')
    op.drop_table('song_play_count')
