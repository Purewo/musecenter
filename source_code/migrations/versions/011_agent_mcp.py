"""Add independent agent credentials, sanitized audits and upload sessions."""
from alembic import op
import sqlalchemy as sa

revision = '011_agent_mcp'
down_revision = '010_search_history'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('agent_tokens',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('user_id', sa.String(64), sa.ForeignKey('user.id'), nullable=False),
        sa.Column('name', sa.String(80), nullable=False),
        sa.Column('digest', sa.String(64), nullable=False, unique=True),
        sa.Column('permissions', sa.JSON, nullable=False),
        sa.Column('scopes', sa.JSON, nullable=False),
        sa.Column('created_at', sa.DateTime, nullable=False),
        sa.Column('expires_at', sa.DateTime, nullable=False),
        sa.Column('revoked_at', sa.DateTime))
    op.create_index('ix_agent_tokens_user_id', 'agent_tokens', ['user_id'])
    op.create_table('agent_audit',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('token_id', sa.String(36), sa.ForeignKey('agent_tokens.id'), nullable=False),
        sa.Column('user_id', sa.String(64), nullable=False),
        sa.Column('operation', sa.String(80), nullable=False),
        sa.Column('outcome', sa.String(32), nullable=False),
        sa.Column('created_at', sa.DateTime, nullable=False))
    op.create_index('ix_agent_audit_token_id', 'agent_audit', ['token_id'])
    op.create_index('ix_agent_audit_user_id', 'agent_audit', ['user_id'])
    op.create_table('agent_upload_sessions',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('token_id', sa.String(36), sa.ForeignKey('agent_tokens.id'), nullable=False),
        sa.Column('user_id', sa.String(64), nullable=False),
        sa.Column('source_id', sa.String(64), nullable=False),
        sa.Column('target_path', sa.String(1024), nullable=False),
        sa.Column('state', sa.String(32), nullable=False),
        sa.Column('version', sa.Integer, nullable=False),
        sa.Column('manifest', sa.JSON, nullable=False),
        sa.Column('created_at', sa.DateTime, nullable=False),
        sa.Column('expires_at', sa.DateTime, nullable=False))
    op.create_index('ix_agent_upload_sessions_token_id', 'agent_upload_sessions', ['token_id'])


def downgrade():
    op.drop_table('agent_upload_sessions')
    op.drop_table('agent_audit')
    op.drop_table('agent_tokens')
