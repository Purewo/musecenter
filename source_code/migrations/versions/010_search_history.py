"""Add empty per-account search histories without rewriting existing data."""
from alembic import op
import sqlalchemy as sa

revision = '010_search_history'
down_revision = '009_play_count'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'search_history',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('user_id', sa.String(64), sa.ForeignKey('user.id'), nullable=False),
        sa.Column('keyword', sa.String(200), nullable=False),
        sa.UniqueConstraint('user_id', 'keyword', name='uq_search_history_user_keyword'),
        sqlite_autoincrement=True,
    )
    op.create_index('ix_search_history_user_id_id', 'search_history', ['user_id', 'id'])


def downgrade():
    op.drop_index('ix_search_history_user_id_id', table_name='search_history')
    op.drop_table('search_history')
