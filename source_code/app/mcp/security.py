"""One authorization boundary for tools and upload adapters."""
import hashlib
import posixpath
from dataclasses import dataclass
from datetime import datetime
from functools import cached_property
from flask import request, g
from sqlalchemy import and_, or_, false, func, select
from app.extensions import db
from app.models.agent import ACCOUNT_LIBRARY, AgentToken
from app.models.user import User
from app.models.storage import StorageSource
from app.models.media import MediaFile
from app.mcp.catalog_paths import catalog_path
from app.utils.jwt import decode_token, TokenError

READ = {'library.read', 'lyrics.read', 'cover.read', 'playlists.read', 'favorites.read'}
WRITE = {'lyrics.fill', 'lyrics.replace', 'cover.fill', 'cover.replace', 'metadata.write', 'music.upload'}
PERSONAL = {'playlists.write', 'favorites.write'}
PERMISSIONS = READ | WRITE | PERSONAL


class AgentError(Exception):
    def __init__(self, code, status=400):
        self.code, self.status = code, status
        super().__init__(code)


def fail(code, status=400):
    raise AgentError(code, status)


def bearer():
    parts = request.headers.get('Authorization', '').split()
    if len(parts) != 2 or parts[0].lower() != 'bearer':
        fail('authentication_required', 401)
    return parts[1]


def account_permissions(user):
    return READ | PERSONAL | (WRITE if user.role == 'admin' else set())


def account():
    try:
        payload = decode_token(bearer())
    except TokenError:
        fail('authentication_required', 401)
    user = db.session.get(User, payload.get('sub'))
    if not user or not user.is_active:
        fail('authentication_required', 401)
    return user


def path(value):
    if not isinstance(value, str) or len(value) > 1024 or any(c in value for c in ('\\', '%', ':', '\x00')):
        fail('invalid_path')
    parts = value.split('/')
    if '..' in parts or '.' in parts or any(ord(c) < 32 for c in value):
        fail('invalid_path')
    return posixpath.normpath('/' + value.lstrip('/'))


def parse_scopes(scopes):
    if not isinstance(scopes, list) or len(scopes) > 50:
        fail('invalid_scopes')
    result = []
    for scope in scopes:
        if not isinstance(scope, dict) or set(scope) != {'source_id', 'path'}:
            fail('invalid_scopes')
        if not isinstance(scope['source_id'], str):
            fail('source_not_found', 404)
        result.append({'source_id': scope['source_id'], 'path': path(scope['path'])})
    return result


def normalize_scopes(scopes):
    scopes = parse_scopes(scopes)
    for scope in scopes:
        if not db.session.get(StorageSource, scope['source_id']):
            fail('source_not_found', 404)
    return scopes


@dataclass
class AgentContext:
    token: AgentToken
    user: User

    @property
    def permissions(self):
        return set(self.token.permissions) & account_permissions(self.user)

    def require(self, permission):
        # Refresh current account and credential, even for an adapter recheck.
        db.session.refresh(self.token)
        db.session.refresh(self.user)
        if (self.token.revoked_at or self.token.is_expired()
                or not self.user.is_active):
            fail('authentication_required', 401)
        if permission not in self.permissions:
            fail('permission_denied', 403)
        g.user = {'id': self.user.id, 'role': self.user.role, 'is_anonymous': False}

    def destination(self, source_id, target):
        target = path(target)
        if not db.session.get(StorageSource, source_id):
            fail('outside_scope', 403)
        if not any(s['source_id'] == source_id and
                   (s['path'] == '/' or target == s['path'] or target.startswith(s['path'] + '/'))
                   for s in self.restricted_scopes()):
            fail('outside_scope', 403)
        return target

    def restricted_scopes(self):
        try:
            scopes = parse_scopes(self.token.scopes)
        except AgentError:
            return []
        return scopes if scopes == self.token.scopes else []

    def query(self, *, write=False):
        # The signed-in library is a shared MediaFile catalog. Personal collections
        # are filtered by account separately in their tool handlers.
        query = MediaFile.query.filter(func.length(self.logical_path) <= 1024)
        if write or self.token.scope_mode != ACCOUNT_LIBRARY:
            return self.restrict_query(query)
        return query

    @cached_property
    def logical_path(self):
        return catalog_path()

    def restrict_query(self, query):
        clauses = []
        for scope in self.restricted_scopes():
            root = scope['path']
            if root == '/':
                condition = True
            else:
                prefix = root + '/'
                condition = or_(self.logical_path == root,
                                func.substr(self.logical_path, 1, len(prefix)) == prefix)
            clauses.append(and_(MediaFile.source_id == scope['source_id'], condition))
        return query.filter(MediaFile.source_id.in_(select(StorageSource.id)),
                            or_(*clauses) if clauses else false())

    def song(self, song_id, *, write=False):
        song_id = str(song_id)
        if not song_id.isascii() or not song_id.isdecimal():
            fail('invalid_song_id')
        song_id = int(song_id)
        if song_id > 2**63 - 1:
            fail('song_not_found', 404)
        song = self.query(write=write).filter(MediaFile.id == song_id).first()
        if not song:
            fail('song_not_found', 404)
        return song


def authenticate():
    raw = bearer()
    if not raw.startswith('mcpa_') or len(raw) > 128:
        fail('authentication_required', 401)
    token = AgentToken.query.filter_by(digest=hashlib.sha256(raw.encode()).hexdigest()).first()
    if not token:
        fail('authentication_required', 401)
    user = db.session.get(User, token.user_id)
    if not user or not user.is_active or token.revoked_at or token.is_expired():
        fail('authentication_required', 401)
    return AgentContext(token, user)
