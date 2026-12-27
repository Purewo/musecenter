from datetime import datetime

import bcrypt
from flask import Blueprint, g, request

from app.extensions import db, limiter
from app.models.user import User
from app.utils.auth import require_auth
from app.utils.common import BizCode, api_response
from app.utils.jwt import encode_token

bp = Blueprint('auth', __name__)

USERNAME_MIN, USERNAME_MAX = 3, 64
PASSWORD_MIN, PASSWORD_MAX = 6, 128
ALLOWED_ROLES = {'user', 'admin'}


def _normalize_username(value):
    if not isinstance(value, str):
        return None
    value = value.strip().lower()
    if not (USERNAME_MIN <= len(value) <= USERNAME_MAX):
        return None
    return value


def _hash_password(plaintext: str) -> str:
    rounds = 4 if _is_testing() else 12
    return bcrypt.hashpw(plaintext.encode('utf-8'), bcrypt.gensalt(rounds=rounds)).decode('utf-8')


def _verify_password(plaintext: str, hashed: str) -> bool:
    if not plaintext or not hashed:
        return False
    try:
        return bcrypt.checkpw(plaintext.encode('utf-8'), hashed.encode('utf-8'))
    except (ValueError, TypeError):
        return False


def _is_testing() -> bool:
    from flask import current_app
    return bool(current_app.config.get('TESTING'))


def _serialize_user(user: User) -> dict:
    from app.api.user import public_avatar_url
    return {
        'id': user.id,
        'username': user.username,
        'nickname': user.nickname,
        'role': user.role or 'user',
        'avatarUrl': public_avatar_url(user.avatar_url),
        'vipLevel': user.vip_level or 0,
    }


@bp.route('/register', methods=['POST'])
@limiter.limit("3/minute")
def register():
    payload = request.get_json(silent=True) or {}
    username = _normalize_username(payload.get('username'))
    password = payload.get('password')
    nickname = (payload.get('nickname') or '').strip() or None

    if not username:
        return api_response(code=BizCode.PARAM_ERROR, message='invalid username', http_status=400)
    if not isinstance(password, str) or not (PASSWORD_MIN <= len(password) <= PASSWORD_MAX):
        return api_response(code=BizCode.PARAM_ERROR, message='invalid password length', http_status=400)

    if User.query.filter_by(username=username).first():
        return api_response(code=BizCode.PARAM_ERROR, message='username already taken', http_status=409)

    user = User(
        id=f'user-{username}',
        username=username,
        nickname=nickname or username,
        password_hash=_hash_password(password),
        role='user',
        created_at=datetime.utcnow(),
        vip_level=0,
    )
    db.session.add(user)
    db.session.commit()

    token = encode_token(user.id, user.role or 'user')
    return api_response(data={'token': token, 'user': _serialize_user(user)}, message='registered')


@bp.route('/login', methods=['POST'])
@limiter.limit("5/minute")
def login():
    payload = request.get_json(silent=True) or {}
    username = _normalize_username(payload.get('username'))
    password = payload.get('password')

    if not username or not isinstance(password, str) or not password:
        return api_response(code=BizCode.PARAM_ERROR, message='username and password required', http_status=400)

    user = User.query.filter(User.username == username, User.username.isnot(None)).first()
    if not user or not user.is_active or not _verify_password(password, user.password_hash or ''):
        return api_response(code=BizCode.AUTH_FAILED, message='invalid credentials', http_status=401)

    token = encode_token(user.id, user.role or 'user')
    return api_response(data={'token': token, 'user': _serialize_user(user)}, message='login ok')


@bp.route('/logout', methods=['POST'])
def logout():
    # Stateless JWT: client drops the token. Endpoint exists for symmetry.
    return api_response(data=None, message='logout ok')


@bp.route('/me', methods=['GET'])
@require_auth
def me():
    user = db.session.get(User, g.user['id'])
    if not user:
        return api_response(code=BizCode.NOT_FOUND, message='user not found', http_status=404)
    return api_response(data={'user': _serialize_user(user)})


@bp.route('/change-password', methods=['POST'])
@require_auth
def change_password():
    payload = request.get_json(silent=True) or {}
    old_password = payload.get('oldPassword')
    new_password = payload.get('newPassword')

    if not isinstance(old_password, str) or not old_password:
        return api_response(code=BizCode.PARAM_ERROR, message='oldPassword required', http_status=400)
    if not isinstance(new_password, str) or not (PASSWORD_MIN <= len(new_password) <= PASSWORD_MAX):
        return api_response(code=BizCode.PARAM_ERROR, message='invalid new password length', http_status=400)

    user = db.session.get(User, g.user['id'])
    if not user or not _verify_password(old_password, user.password_hash or ''):
        return api_response(code=BizCode.AUTH_FAILED, message='old password incorrect', http_status=401)

    user.password_hash = _hash_password(new_password)
    db.session.commit()
    return api_response(data=None, message='password changed')
