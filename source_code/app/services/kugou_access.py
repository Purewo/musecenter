"""Authorization for the server-configured private KuGou account."""

from contextlib import contextmanager
from contextvars import ContextVar

from flask import current_app, g, has_app_context, has_request_context, request

from app.extensions import db
from app.models.user import User


_worker_actor = ContextVar("kugou_worker_actor", default=None)


@contextmanager
def worker_actor(actor_id, *, admin=False):
    """Carry a persisted job's actor, never a request or database session."""
    token = _worker_actor.set((actor_id, admin))
    try:
        yield
    finally:
        _worker_actor.reset(token)


def signing_secret():
    secret = current_app.config.get("KUGOU_SIGNING_SECRET")
    if secret is None:
        secret = current_app.config.get("JWT_SECRET_KEY") or current_app.config.get("SECRET_KEY")
    if isinstance(secret, str):
        secret = secret.encode()
    return secret if isinstance(secret, bytes) and len(secret) >= 32 else None


def owner_id(*, admin=False):
    if not has_app_context():
        return None
    configured = (current_app.config.get("KUGOU_OWNER_USER_ID") or "").strip()
    if not configured:
        return None
    if has_request_context():
        user = getattr(g, "user", None) or {}
        if (request.blueprint == "shares" or user.get("is_anonymous")
                or user.get("id") != configured):
            return None
    else:
        actor = _worker_actor.get()
        if not actor or actor[0] != configured:
            return None
        admin = admin or actor[1]
    account = db.session.get(User, configured, populate_existing=True)
    if account and account.is_active and (not admin or account.role == "admin"):
        return configured
    return None
