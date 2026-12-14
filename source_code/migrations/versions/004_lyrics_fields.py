"""add media lyrics fields

Revision ID: 004_lyrics_fields
Revises: 003_storage_health
Create Date: 2026-05-15

"""
from alembic import op
import sqlalchemy as sa

revision = '004_lyrics_fields'
down_revision = '003_storage_health'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('media_file', sa.Column('manual_lyrics_id', sa.String(64), nullable=True))
    op.add_column('media_file', sa.Column('lyrics_source', sa.String(32), server_default='none'))


def downgrade():
    op.drop_column('media_file', 'lyrics_source')
    op.drop_column('media_file', 'manual_lyrics_id')
