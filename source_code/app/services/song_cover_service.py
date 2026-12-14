"""Song artwork persistence. No storage adapter, source-file read or audio write.

All writes participate in the caller's SQL transaction. Reads do not establish a
restore baseline. A legacy manual image is never guessed to be the first upload.
"""
import base64
import hashlib
import io
import os
import re

from werkzeug.datastructures import FileStorage
from werkzeug.exceptions import RequestEntityTooLarge

from app.extensions import db
from app.models.song_cover import SongCoverAsset
from app.utils.cache import get_cover_absolute_path
from app.utils.playlist_cover import validate_cover_upload


def asset_by_id(cover_id):
    if not cover_id or not re.fullmatch(r'[0-9a-f]{32}|[0-9a-f]{64}', cover_id):
        return None
    with db.session.no_autoflush:
        pending = next((a for a in db.session.new if isinstance(a, SongCoverAsset)
                        and cover_id in (a.id, a.legacy_id)), None)
        if pending:
            return pending
        if len(cover_id) == 64:
            return db.session.get(SongCoverAsset, cover_id)
        return SongCoverAsset.query.filter_by(legacy_id=cover_id).first()


def image_data(upload):
    validated = validate_cover_upload(upload)
    return validated.read(), validated.mimetype


def persist_asset(raw, mime):
    key = hashlib.sha256(raw).hexdigest()
    with db.session.no_autoflush:
        asset = db.session.get(SongCoverAsset, key)
        asset = asset or next((a for a in db.session.new
                               if isinstance(a, SongCoverAsset) and a.id == key), None)
        if asset is None:
            asset = SongCoverAsset(id=key, legacy_id=hashlib.md5(raw).hexdigest(),
                                   mime_type=mime, data=raw)
            db.session.add(asset)
    return asset


def _cached_image(cover_id):
    asset = asset_by_id(cover_id)
    if asset:
        return asset.data, asset.mime_type
    path = get_cover_absolute_path(cover_id) if cover_id else None
    if not path:
        return None
    try:
        with open(path, 'rb') as handle:
            return image_data(FileStorage(handle, filename=os.path.basename(path)))
    except (OSError, ValueError, RequestEntityTooLarge):
        return None


def _legacy_original(media):
    if not media.cover_id:
        return None
    path = get_cover_absolute_path(media.cover_id)
    # Cache location proves embedded provenance even under a manual override.
    embedded_path = path and '/embedded/songs/' in path.replace('\\', '/')
    if media.cover_source == 'embedded' or embedded_path:
        return _cached_image(media.cover_id)
    return None


def snapshot_existing(media):
    """Promote available historical bytes in the successful-save transaction."""
    if not media.original_cover_asset_id:
        original = _legacy_original(media)
        if original:
            media.original_cover_asset_id = persist_asset(*original).id
    if media.manual_cover_id:
        if media.cover_mode in (None, 'legacy') and not media.first_upload_cover_asset_id:
            media.first_upload_baseline_unknown = True
        current = _cached_image(media.manual_cover_id)
        if current:
            persist_asset(*current)


def remember_embedded(media, data_url):
    """Capture already-extracted bytes once; never start a scan, read or commit."""
    if media.original_cover_asset_id:
        return
    snapshot_existing(media)
    if media.original_cover_asset_id or not data_url or ',' not in data_url:
        return
    try:
        header, encoded = data_url.split(',', 1)
        from flask import current_app
        limit = current_app.config['PLAYLIST_COVER_MAX_BYTES']
        if len(encoded) > ((limit + 2) // 3) * 4:
            return
        raw = base64.b64decode(encoded, validate=True)
        mime = header[5:].split(';', 1)[0]
        image = image_data(FileStorage(io.BytesIO(raw), filename='embedded.png', content_type=mime))
    except (ValueError, RequestEntityTooLarge):
        return
    media.original_cover_asset_id = persist_asset(*image).id


def restore_target(media):
    if media.original_cover_asset_id and asset_by_id(media.original_cover_asset_id):
        return media.original_cover_asset_id, 'embedded'
    if not media.original_cover_asset_id and _legacy_original(media):
        return media.cover_id, 'embedded'
    if media.first_upload_cover_asset_id and asset_by_id(media.first_upload_cover_asset_id):
        return media.first_upload_cover_asset_id, 'first_upload'
    return None, None


def cover_state(media):
    target, source = restore_target(media)
    cover_id = media.effective_cover_id
    return {
        'url': f'/api/library/covers/{cover_id}' if cover_id else None,
        'source': media.effective_cover_source,
        'state': media.cover_mode,
        'version': media.cover_version,
        'canRestore': target is not None,
        'restoreSource': source,
        'restoreUrl': f'/api/library/covers/{target}' if target else None,
    }


def apply_cover(media, action, upload=None):
    """Caller must rollback on every exception, then commit text+image together."""
    image = image_data(upload) if action == 'upload' else None
    snapshot_existing(media)
    if action == 'upload':
        asset = persist_asset(*image)
        if not media.first_upload_cover_asset_id and not media.first_upload_baseline_unknown:
            media.first_upload_cover_asset_id = asset.id
        media.manual_cover_id = asset.id
        media.cover_mode = 'manual'
        media.cover_source = 'manual'
    elif action == 'clear':
        media.manual_cover_id = None
        media.cover_mode = 'cleared'
        media.cover_source = 'none'
    elif action == 'restore':
        target, source = restore_target(media)
        if not target:
            raise ValueError('No available restore cover')
        media.manual_cover_id = target
        media.cover_mode = 'original' if source == 'embedded' else 'first_upload'
        media.cover_source = 'embedded' if source == 'embedded' else 'manual'
    elif action != 'keep':
        raise ValueError('coverAction must be keep, upload, clear or restore')


def cover_available(cover_id):
    return bool(asset_by_id(cover_id) or (cover_id and get_cover_absolute_path(cover_id)))
