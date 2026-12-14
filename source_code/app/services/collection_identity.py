"""Versioned, URL-safe collection keys; raw legacy names never reserve a prefix."""
import base64
import json


def collection_id(kind, name):
    if kind not in ('artist', 'album') or not isinstance(name, str) or not name:
        raise ValueError('Invalid collection')
    if kind == 'artist':
        name = name.strip().casefold()
    raw = json.dumps([kind, name], ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    return 'v1.' + base64.urlsafe_b64encode(raw).decode('ascii').rstrip('=')


def decode_collection_id(value):
    try:
        if not value.startswith('v1.') or len(value) > 16384:
            raise ValueError()
        raw = value[3:]
        parts = json.loads(base64.b64decode(raw + '=' * (-len(raw) % 4), altchars=b'-_', validate=True))
        if not isinstance(parts, list) or len(parts) != 2:
            raise ValueError()
        kind, name = parts
        if collection_id(kind, name) != value:
            raise ValueError()
        return kind, name
    except (ValueError, TypeError, UnicodeError):
        raise ValueError('Invalid collectionId') from None
