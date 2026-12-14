"""Add existing scanner and upload-history models omitted from migrations."""
from alembic import op
import sqlalchemy as sa

revision = '005_scan_upload_state'
down_revision = '004_lyrics_fields'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'scan_state',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('is_scanning', sa.Boolean, nullable=False),
        sa.Column('phase', sa.String(32), nullable=False),
        sa.Column('phase_detail', sa.String(512), nullable=False),
        sa.Column('current_source_id', sa.String(36)),
        sa.Column('current_file', sa.String(512), nullable=False),
        sa.Column('processed_count', sa.Integer, nullable=False),
        sa.Column('discovered_count', sa.Integer, nullable=False),
        sa.Column('errors_json', sa.Text, nullable=False),
        sa.Column('scan_limit', sa.Integer),
        sa.Column('target_path', sa.String(1024)),
        sa.Column('stop_requested', sa.Boolean, nullable=False),
        sa.Column('started_at', sa.DateTime),
        sa.Column('last_updated_at', sa.DateTime),
    )
    op.create_table(
        'upload_history',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('kind', sa.String(16), nullable=False),
        sa.Column('status', sa.String(16), nullable=False),
        sa.Column('filename', sa.String(512)),
        sa.Column('file_size', sa.Integer),
        sa.Column('song_id', sa.Integer, sa.ForeignKey('media_file.id', ondelete='SET NULL')),
        sa.Column('source_id', sa.String(64)),
        sa.Column('target_path', sa.String(1024)),
        sa.Column('actor', sa.String(64), nullable=False),
        sa.Column('error', sa.Text),
        sa.Column('created_at', sa.DateTime),
    )
    for column in ('kind', 'status', 'song_id', 'created_at'):
        op.create_index('ix_upload_history_' + column, 'upload_history', [column])


def downgrade():
    op.drop_table('upload_history')
    op.drop_table('scan_state')
