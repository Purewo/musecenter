"""add storage source health fields

Revision ID: 003_storage_health
Revises: 002_user_is_active
Create Date: 2026-05-15

"""
from alembic import op
import sqlalchemy as sa

revision = '003_storage_health'
down_revision = '002_user_is_active'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('storage_source', sa.Column('last_check_at', sa.DateTime, nullable=True))
    op.add_column('storage_source', sa.Column('last_error', sa.String(512), nullable=True))


def downgrade():
    op.drop_column('storage_source', 'last_error')
    op.drop_column('storage_source', 'last_check_at')
