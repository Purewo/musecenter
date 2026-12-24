"""Optional encrypted agent secrets; legacy digests and grants are untouched."""
from alembic import op
import sqlalchemy as sa

revision = '013_agent_token_secrets'
down_revision = '012_agent_permanent_expiry'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('agent_tokens', sa.Column('secret_ciphertext', sa.Text(), nullable=True))


def downgrade():
    # Removing the column destroys recoverability. Require an explicit operator
    # decision (backup and clear ciphertext) rather than silently losing it.
    count = op.get_bind().execute(sa.text(
        'SELECT count(*) FROM agent_tokens WHERE secret_ciphertext IS NOT NULL')).scalar()
    if count:
        raise RuntimeError('Encrypted agent secrets exist; back up and explicitly clear them before downgrade')
    with op.batch_alter_table('agent_tokens') as batch:
        batch.drop_column('secret_ciphertext')
