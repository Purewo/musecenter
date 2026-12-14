import uuid
from datetime import datetime, timedelta, timezone

import jwt
from flask import current_app

ALGORITHM = 'HS256'
DEFAULT_EXPIRES_HOURS = 168


class TokenError(Exception):
    pass


class TokenExpired(TokenError):
    pass


class TokenInvalid(TokenError):
    pass


def _get_secret() -> str:
    secret = current_app.config.get('JWT_SECRET_KEY') or current_app.config.get('SECRET_KEY')
    if not secret:
        raise RuntimeError('SECRET_KEY/JWT_SECRET_KEY missing in app config')
    return secret


def encode_token(user_id: str, role: str = 'user', expires_hours: int = DEFAULT_EXPIRES_HOURS) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        'sub': user_id,
        'role': role,
        'iat': int(now.timestamp()),
        'exp': int((now + timedelta(hours=expires_hours)).timestamp()),
        'jti': uuid.uuid4().hex,
    }
    return jwt.encode(payload, _get_secret(), algorithm=ALGORITHM)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, _get_secret(), algorithms=[ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise TokenExpired('token expired') from exc
    except jwt.InvalidTokenError as exc:
        raise TokenInvalid(str(exc)) from exc
