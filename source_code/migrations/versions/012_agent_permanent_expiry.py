"""Allow explicitly permanent agent tokens without changing existing lifetimes."""
from alembic import op
import sqlalchemy as sa

revision = '012_agent_permanent_expiry'
down_revision = '011_agent_mcp'
branch_labels = None
depends_on = None


def upgrade():
    # Batch mode preserves existing rows/indexes/constraints on SQLite as well
    # as supporting native ALTER on other configured SQL databases.
    with op.batch_alter_table('agent_tokens') as batch:
        batch.alter_column('expires_at', existing_type=sa.DateTime(), nullable=True)


def downgrade():
    # Never invent expiry dates, revoke, or delete a permanent credential as a
    # side effect of rollback. Owner must resolve these records explicitly.
    count = op.get_bind().execute(sa.text(
        'SELECT count(*) FROM agent_tokens WHERE expires_at IS NULL')).scalar()
    if count:
        raise RuntimeError('Cannot downgrade agent expiry while permanent tokens exist; explicitly resolve them first')
    with op.batch_alter_table('agent_tokens') as batch:
        batch.alter_column('expires_at', existing_type=sa.DateTime(), nullable=False)
