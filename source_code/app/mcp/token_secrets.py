"""Authenticated encryption with a separately provisioned, persistent 32-byte key.

Never generate, repair, or replace a deployment key at request/startup time.
"""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
from flask import current_app
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.exceptions import InvalidTag
from app.mcp.security import fail


def cipher():
    location = current_app.config.get('MCP_TOKEN_KEY_FILE') or os.environ.get('MCP_TOKEN_KEY_FILE')
    try:
        if not location or not Path(location).is_absolute():
            raise ValueError()
        with open(location, 'rb') as stream:
            key = stream.read(33)
        if len(key) != 32:
            raise ValueError()
        return AESGCM(key)
    except (OSError, ValueError, TypeError):
        fail('token_key_unavailable', 503)


def context(token):
    return json.dumps(['musecenter-agent-secret-v1', token.user_id, token.id, token.digest],
                      separators=(',', ':')).encode()


def encrypt(token, raw):
    nonce = os.urandom(12)
    encrypted = cipher().encrypt(nonce, raw.encode(), context(token))
    return 'v1:' + base64.b64encode(nonce + encrypted).decode('ascii')


def decrypt(token):
    aes = cipher()
    try:
        if not token.secret_ciphertext.startswith('v1:'):
            raise ValueError()
        blob = base64.b64decode(token.secret_ciphertext[3:], validate=True)
        raw = aes.decrypt(blob[:12], blob[12:], context(token)).decode('utf-8')
        if not hmac.compare_digest(hashlib.sha256(raw.encode()).hexdigest(), token.digest):
            raise ValueError()
        return raw
    except (ValueError, TypeError, UnicodeError, InvalidTag):
        fail('token_secret_unavailable', 503)
