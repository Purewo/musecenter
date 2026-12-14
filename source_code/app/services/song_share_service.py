"""Shared authorization boundary for public share info/assets and later media routes."""
from dataclasses import dataclass
import hashlib
import hmac
import ipaddress
import json
from pathlib import Path
import re
import time
from urllib.parse import urlsplit
import uuid

from flask import current_app
from itsdangerous import URLSafeSerializer, BadData

from app.extensions import db
from app.models.media import MediaFile
from app.models.song_share import SongShare
from app.models.storage import StorageSource
from app.models.user import User
from app.utils.cache import get_cover_absolute_path
from app.services.song_cover_service import asset_by_id
from app.models.song_cover import SongCoverAsset

SHARE_TTL_SECONDS = 86400
SHARE_TOKEN_SALT = 'musecenter-song-share-v1'
SUPPORTED_SOURCES = {'local', 'webdav', 'smb', 'ftp', 'sftp'}


class ShareError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


@dataclass(frozen=True)
class ShareGrant:
    share: SongShare
    song: MediaFile
    creator: User
    source: StorageSource


def now_epoch():
    return int(time.time())


def _serializer():
    secret = current_app.config.get('SECRET_KEY')
    if not secret:
        raise RuntimeError('Signing key unavailable')
    return URLSafeSerializer(secret, salt=SHARE_TOKEN_SALT)


def _song_id(value):
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        raise ShareError(400, 40000, '请求无效')
    text = str(value)
    if not text.isascii() or not text.isdigit() or len(text) > 19:
        raise ShareError(400, 40000, '请求无效')
    parsed = int(text)
    if not 1 <= parsed <= 9223372036854775807:
        raise ShareError(400, 40000, '请求无效')
    return parsed


def _available_song(song_id):
    song = db.session.get(MediaFile, song_id)
    if not song or not song.file_path:
        raise ShareError(404, 40401, '歌曲不可用')
    source = db.session.get(StorageSource, song.source_id)
    if not source or source.status != 'connected' or source.type not in SUPPORTED_SOURCES:
        raise ShareError(503, 50300, '歌曲暂不可用')
    return song, source


def _binding(song, source, creator):
    # Hash only inside the server. Repointing a song/source invalidates old grants.
    identity = [song.id, song.source_id, song.file_path, song.file_size,
                song.created_at.isoformat() if song.created_at else None,
                source.type, source.config_json, creator.id,
                creator.created_at.isoformat() if creator.created_at else None]
    return hashlib.sha256(json.dumps(identity, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()


def create_song_share(creator_id, song_id):
    creator = db.session.get(User, creator_id)
    if not creator or not creator.is_active:
        raise ShareError(401, 41001, 'authentication required')
    # Current library read policy is shared/public; no per-song owner/ACL exists.
    # Any future ownership policy must be added here AND in resolve_song_share.
    song, source = _available_song(_song_id(song_id))
    issued = now_epoch()
    share = SongShare(id=uuid.uuid4().hex, song_id=song.id, creator_id=creator.id,
                      binding_hash=_binding(song, source, creator), created_at=issued,
                      expires_at=issued + SHARE_TTL_SECONDS)
    token = _serializer().dumps({'v': 1, 'shareId': share.id, 'songId': str(song.id)})
    db.session.add(share)
    db.session.commit()
    return token, ShareGrant(share, song, creator, source)


def resolve_song_share(token, expected_song_id=None):
    """Call before every info/asset/media/HEAD/Range request; never commits or renews."""
    invalid = ShareError(403, 41003, '分享无效')
    if not isinstance(token, str) or not 1 <= len(token) <= 1024:
        raise invalid
    try:
        payload = _serializer().loads(token)
    except BadData:
        raise invalid
    if (not isinstance(payload, dict) or set(payload) != {'v', 'shareId', 'songId'}
            or type(payload['v']) is not int or payload['v'] != 1
            or not isinstance(payload['shareId'], str)
            or re.fullmatch(r'[0-9a-f]{32}', payload['shareId']) is None):
        raise invalid
    try:
        bound_song_id = _song_id(payload['songId'])
    except ShareError:
        raise invalid
    share = db.session.get(SongShare, payload['shareId'])
    if not share:
        raise ShareError(404, 40400, '分享不存在')
    if share.song_id != bound_song_id or share.expires_at != share.created_at + SHARE_TTL_SECONDS:
        raise invalid
    current = now_epoch()
    if current >= share.expires_at:
        raise ShareError(410, 41000, '分享已失效')
    if current < share.created_at:
        raise invalid
    if expected_song_id is not None and _song_id(expected_song_id) != share.song_id:
        raise invalid
    creator = db.session.get(User, share.creator_id)
    if not creator or not creator.is_active:
        raise ShareError(410, 41000, '分享已失效')
    song, source = _available_song(share.song_id)
    if not hmac.compare_digest(share.binding_hash, _binding(song, source, creator)):
        raise invalid
    return ShareGrant(share, song, creator, source)


def share_cover_path(grant):
    cover_id = grant.song.effective_cover_id
    if not cover_id or re.fullmatch(r'(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{64})', cover_id) is None:
        return None
    return get_cover_absolute_path(cover_id)


def share_cover_asset(grant):
    return asset_by_id(grant.song.effective_cover_id)


def share_has_cover(grant):
    cover_id = grant.song.effective_cover_id
    if not cover_id or re.fullmatch(r'[0-9a-fA-F]{32}|[0-9a-fA-F]{64}', cover_id) is None:
        return False
    # Existence projection must not load a potentially multi-megabyte BLOB.
    found = db.session.query(SongCoverAsset.id).filter(
        (SongCoverAsset.id == cover_id) | (SongCoverAsset.legacy_id == cover_id)).first()
    return bool(found) or bool(share_cover_path(grant))


def share_local_avatar_path(grant):
    value = grant.creator.avatar_url
    # Existing app-local static avatars only; never follow a caller path/URL.
    if not isinstance(value, str) or not value.startswith('/static/avatars/') or not current_app.static_folder:
        return None
    parsed = urlsplit(value)
    if parsed.query or parsed.fragment or '%' in parsed.path or '\\' in parsed.path:
        return None
    root = (Path(current_app.static_folder) / 'avatars').resolve()
    path = (root / parsed.path[len('/static/avatars/'):]).resolve()
    if root not in path.parents or path.suffix.lower() not in {'.png', '.jpg', '.jpeg', '.webp'} or not path.is_file():
        return None
    return str(path)


def _public_external_avatar(value):
    # Configured origins must be vetted public image hosts. No fetch/DNS/SSRF here.
    if not isinstance(value, str) or len(value) > 2048 or '\\' in value or any(ord(c) < 32 for c in value):
        return None
    try:
        parsed = urlsplit(value)
        if (parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password
                or parsed.query or parsed.fragment or not parsed.path or parsed.hostname.endswith('.')):
            return None
        host = parsed.hostname.lower()
        _ = parsed.port  # Reject malformed ports rather than returning an unusable URL.
        if host == 'localhost' or host.endswith(('.localhost', '.local', '.internal')):
            return None
        try:
            if not ipaddress.ip_address(host).is_global:
                return None
        except ValueError:
            if '.' not in host or re.fullmatch(r'[a-z][a-z0-9-]{1,62}', host.rsplit('.', 1)[-1]) is None:
                return None
        origin = f'https://{parsed.netloc}'
        if origin not in current_app.config.get('SONG_SHARE_PUBLIC_AVATAR_ORIGINS', []):
            return None
        return value
    except ValueError:
        return None


def public_share_info(grant, token):
    prefix = f'/api/shares/{token}'
    avatar = prefix + '/avatar' if share_local_avatar_path(grant) else _public_external_avatar(grant.creator.avatar_url)
    return {
        'shareId': grant.share.id, 'createdAt': grant.share.created_at, 'expiresAt': grant.share.expires_at,
        'sharer': {'nickname': grant.creator.nickname, 'avatarUrl': avatar},
        'song': {'id': str(grant.song.id), 'title': grant.song.title or '未命名歌曲',
                 'artist': grant.song.artist or '未知歌手', 'duration': grant.song.duration or 0,
                 'coverUrl': prefix + '/cover' if share_has_cover(grant) else None},
    }
