"""Persist explicit playlist covers without changing existing automatic covers."""
from alembic import op
import sqlalchemy as sa

revision = '006_playlist_cover'
down_revision = '005_scan_upload_state'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('playlist', sa.Column('cover_source', sa.String(16), nullable=False, server_default='auto'))
    op.add_column('playlist', sa.Column('cover_song_id', sa.Integer, nullable=True))


def downgrade():
    with op.batch_alter_table('playlist') as batch:
        batch.drop_column('cover_song_id')
        batch.drop_column('cover_source')
