"""Record account-library reads without widening existing grants."""
from alembic import op
import sqlalchemy as sa

revision = '014_agent_library_scope'
down_revision = '013_agent_token_secrets'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('agent_tokens', sa.Column('library_scope_mode', sa.String(24), nullable=True))


def downgrade():
    with op.batch_alter_table('agent_tokens') as batch:
        batch.drop_column('library_scope_mode')
