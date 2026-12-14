from functools import wraps

from flask import g, request

from app.utils.common import BizCode, api_response
from app.utils.jwt import TokenError, decode_token

ANONYMOUS_USER_ID = 'default-user'
ANONYMOUS_ROLE = 'user'


def _anonymous_user() -> dict:
    return {'id': ANONYMOUS_USER_ID, 'role': ANONYMOUS_ROLE, 'is_anonymous': True}


def load_current_user() -> None:
    """Parse Authorization header and populate flask.g.user.

    Anonymous fallback (no header / malformed) maps to default-user.
    Invalid/expired tokens leave g.user anonymous; require_auth surfaces 41001.
    """
    g.user = _anonymous_user()
    g.auth_error = None

    auth_header = request.headers.get('Authorization', '').strip()
    if not auth_header:
        return

    parts = auth_header.split(None, 1)
    if len(parts) != 2 or parts[0].lower() != 'bearer':
        g.auth_error = 'malformed_header'
        return

    token = parts[1].strip()
    if not token:
        g.auth_error = 'empty_token'
        return

    try:
        payload = decode_token(token)
    except TokenError as exc:
        g.auth_error = str(exc) or 'invalid_token'
        return

    user_id = payload.get('sub')
    role = payload.get('role') or 'user'
    if not user_id:
        g.auth_error = 'missing_sub'
        return

    from app.extensions import db
    from app.models.user import User
    db_user = db.session.get(User, user_id)
    if db_user and not db_user.is_active:
        g.auth_error = 'user_disabled'
        return

    g.user = {'id': user_id, 'role': role, 'is_anonymous': False}


def require_auth(view):
    """Reject anonymous or invalid-token requests with 41001."""
    @wraps(view)
    def wrapper(*args, **kwargs):
        if request.method == 'OPTIONS':
            return view(*args, **kwargs)
        user = getattr(g, 'user', None) or _anonymous_user()
        if user.get('is_anonymous'):
            return api_response(
                code=BizCode.AUTH_EXPIRED,
                message='authentication required',
                http_status=401,
            )
        return view(*args, **kwargs)
    return wrapper


def require_role(*roles):
    """Require g.user.role in allowed set. Returns 41001 if anonymous, 41003 otherwise."""
    allowed = {r.lower() for r in roles}

    def decorator(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            if request.method == 'OPTIONS':
                return view(*args, **kwargs)
            user = getattr(g, 'user', None) or _anonymous_user()
            if user.get('is_anonymous'):
                return api_response(
                    code=BizCode.AUTH_EXPIRED,
                    message='authentication required',
                    http_status=401,
                )
            if (user.get('role') or '').lower() not in allowed:
                return api_response(
                    code=BizCode.NO_PERMISSION,
                    message='insufficient role',
                    http_status=403,
                )
            return view(*args, **kwargs)
        return wrapper

    return decorator


def current_user_id() -> str:
    user = getattr(g, 'user', None) or _anonymous_user()
    return user['id']


def current_user_role() -> str:
    user = getattr(g, 'user', None) or _anonymous_user()
    return user.get('role') or 'user'
