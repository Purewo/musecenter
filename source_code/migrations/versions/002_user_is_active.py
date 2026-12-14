"""add user is_active column

Revision ID: 002_user_is_active
Revises: 001_baseline
Create Date: 2026-05-15

"""
from alembic import op
import sqlalchemy as sa

revision = '002_user_is_active'
down_revision = '001_baseline'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('user', sa.Column('is_active', sa.Boolean, nullable=False, server_default='1'))


def downgrade():
    op.drop_column('user', 'is_active')
