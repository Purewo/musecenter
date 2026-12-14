"""Durable song artwork and explicit visibility, independent of image caches."""
from alembic import op
import sqlalchemy as sa

revision = '007_song_cover_state'
down_revision = '006_playlist_cover'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('song_cover_asset',
        sa.Column('id', sa.String(64), primary_key=True),
        sa.Column('legacy_id', sa.String(32), nullable=False),
        sa.Column('mime_type', sa.String(32), nullable=False),
        sa.Column('data', sa.LargeBinary, nullable=False),
        sa.Column('created_at', sa.DateTime, nullable=False))
    op.create_index('ix_song_cover_asset_legacy_id', 'song_cover_asset', ['legacy_id'])
    op.add_column('media_file', sa.Column('original_cover_asset_id', sa.String(64), nullable=True))
    op.add_column('media_file', sa.Column('first_upload_cover_asset_id', sa.String(64), nullable=True))
    op.add_column('media_file', sa.Column('first_upload_baseline_unknown', sa.Boolean, nullable=False, server_default=sa.false()))
    op.add_column('media_file', sa.Column('cover_mode', sa.String(16), nullable=False, server_default='legacy'))
    op.add_column('media_file', sa.Column('cover_version', sa.Integer, nullable=False, server_default='1'))
    op.execute("UPDATE media_file SET first_upload_baseline_unknown = 1 WHERE manual_cover_id IS NOT NULL AND manual_cover_id != ''")


def downgrade():
    with op.batch_alter_table('media_file') as batch:
        batch.drop_column('cover_version')
        batch.drop_column('cover_mode')
        batch.drop_column('first_upload_baseline_unknown')
        batch.drop_column('first_upload_cover_asset_id')
        batch.drop_column('original_cover_asset_id')
    op.drop_index('ix_song_cover_asset_legacy_id', table_name='song_cover_asset')
    op.drop_table('song_cover_asset')
