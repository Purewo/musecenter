"""Independent agent credentials. Never persist plaintext credentials or arguments."""
from datetime import datetime
import uuid
from app.extensions import db

ACCOUNT_LIBRARY = 'account_library'
UPGRADED_LIBRARY = 'upgraded_library'


def identifier():
    return str(uuid.uuid4())


class AgentToken(db.Model):
    __tablename__ = 'agent_tokens'
    id = db.Column(db.String(36), primary_key=True, default=identifier)
    user_id = db.Column(db.String(64), db.ForeignKey('user.id'), nullable=False, index=True)
    name = db.Column(db.String(80), nullable=False)
    digest = db.Column(db.String(64), nullable=False, unique=True)
    secret_ciphertext = db.Column(db.Text, nullable=True)
    permissions = db.Column(db.JSON, nullable=False)
    scopes = db.Column(db.JSON, nullable=False)
    library_scope_mode = db.Column(db.String(24), nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    # NULL is an explicit permanent grant; existing finite dates are unchanged.
    expires_at = db.Column(db.DateTime, nullable=True)
    revoked_at = db.Column(db.DateTime)

    def is_expired(self, now=None):
        return self.expires_at is not None and self.expires_at <= (now or datetime.utcnow())

    @property
    def scope_mode(self):
        if self.scopes == []:
            if self.library_scope_mode in (ACCOUNT_LIBRARY, UPGRADED_LIBRARY):
                return ACCOUNT_LIBRARY
            if self.library_scope_mode is None:
                return 'legacy_empty'
        return 'restricted'

    def public(self):
        return {k: (getattr(self, k).isoformat() + 'Z' if getattr(self, k) else None)
                for k in ('created_at', 'expires_at', 'revoked_at')} | {
                    'id': self.id, 'name': self.name,
                    'secret_available': self.secret_ciphertext is not None,
                    'permissions': self.permissions, 'scopes': self.scopes,
                    'scope_mode': self.scope_mode}


class AgentAudit(db.Model):
    __tablename__ = 'agent_audit'
    id = db.Column(db.Integer, primary_key=True)
    token_id = db.Column(db.String(36), db.ForeignKey('agent_tokens.id'), nullable=False, index=True)
    user_id = db.Column(db.String(64), nullable=False, index=True)
    operation = db.Column(db.String(80), nullable=False)
    outcome = db.Column(db.String(32), nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)


class AgentUploadSession(db.Model):
    __tablename__ = 'agent_upload_sessions'
    id = db.Column(db.String(36), primary_key=True, default=identifier)
    token_id = db.Column(db.String(36), db.ForeignKey('agent_tokens.id'), nullable=False, index=True)
    user_id = db.Column(db.String(64), nullable=False)
    source_id = db.Column(db.String(64), nullable=False)
    target_path = db.Column(db.String(1024), nullable=False)
    state = db.Column(db.String(32), nullable=False, default='pending')
    version = db.Column(db.Integer, nullable=False, default=1)
    manifest = db.Column(db.JSON, nullable=False, default=dict)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    expires_at = db.Column(db.DateTime, nullable=False)
    __mapper_args__ = {'version_id_col': version}
