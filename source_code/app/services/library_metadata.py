"""Shared metadata business; caller owns HTTP, authorization and error rollback."""
from app.extensions import db
from app.models.metadata_audit import MetadataEditAudit
from app.utils.auth import current_user_role
from app.services.song_cover_service import apply_cover, cover_state

EDITABLE_FIELDS = {
    'title': 'title',
    'artist': 'artist',
    'album': 'album',
    'year': 'year',
    'genre': 'genre',
    'trackNumber': 'track_number'
}

BASIC_EDITABLE_FIELDS = {'title', 'artist', 'album', 'genre'}
ADMIN_EDITABLE_FIELDS = {'year', 'trackNumber'}
MAX_TEXT_FIELD_LENGTH = 256
MAX_GENRE_LENGTH = 64


def _get_actor_role():
    role = (current_user_role() or 'user').strip().lower()
    if role in ('admin', 'maintainer'):
        return 'admin'
    return 'user'


def _validate_metadata_patch(patch, role):
    if not isinstance(patch, dict) or not patch:
        raise ValueError('patch object required')

    unknown_fields = [key for key in patch.keys() if key not in EDITABLE_FIELDS]
    if unknown_fields:
        raise ValueError(f'Unsupported metadata fields: {", ".join(unknown_fields)}')

    allowed_fields = set(BASIC_EDITABLE_FIELDS)
    if role == 'admin':
        allowed_fields |= ADMIN_EDITABLE_FIELDS

    forbidden_fields = [key for key in patch.keys() if key not in allowed_fields]
    if forbidden_fields:
        raise PermissionError(f'No permission to edit fields: {", ".join(forbidden_fields)}')


def _normalize_text_field(value, field_name, max_len=MAX_TEXT_FIELD_LENGTH):
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f'{field_name} must be string or null')
    normalized = value.strip()
    if len(normalized) > max_len:
        raise ValueError(f'{field_name} length must be <= {max_len}')
    return normalized or None


def _normalize_year(value):
    if value is None:
        return None
    if isinstance(value, int):
        year_text = str(value)
    elif isinstance(value, str):
        year_text = value.strip()
    else:
        raise ValueError('year must be string, integer, or null')

    if not year_text:
        return None
    if not year_text.isdigit() or len(year_text) != 4:
        raise ValueError('year must be a 4-digit number')
    return year_text


def _normalize_track_number(value):
    if value is None:
        return 0
    try:
        track_number = int(value)
    except Exception:
        raise ValueError('trackNumber must be integer')
    if track_number < 0 or track_number > 999:
        raise ValueError('trackNumber must be between 0 and 999')
    return track_number


def _apply_metadata_patch(media, patch):
    changed = {}
    for req_key, model_field in EDITABLE_FIELDS.items():
        if req_key not in patch:
            continue

        new_val = patch.get(req_key)
        if req_key in ('title', 'artist', 'album'):
            new_val = _normalize_text_field(new_val, req_key)
        elif req_key == 'genre':
            new_val = _normalize_text_field(new_val, req_key, MAX_GENRE_LENGTH)
        elif req_key == 'year':
            new_val = _normalize_year(new_val)
        elif req_key == 'trackNumber':
            new_val = _normalize_track_number(new_val)

        old_val = getattr(media, model_field)
        if old_val != new_val:
            setattr(media, model_field, new_val)
            changed[req_key] = {'from': old_val, 'to': new_val}
    return changed


def _create_metadata_audit(song_id, mode, actor, changes):
    audit = MetadataEditAudit(song_id=song_id, mode=mode, actor=actor)
    audit.changes = changes
    db.session.add(audit)
    return audit


def _effective_cover_source(media):
    return media.effective_cover_source


class MetadataVersionConflict(ValueError):
    """Explicit expectedVersion mismatch, before any edit."""


def editor_data(media):
    return {'song': media.to_dict(), 'cover': cover_state(media)}


def save_editor_changes(media, data, uploads, actor):
    if not isinstance(data, dict) or set(data) - {'mode', 'patch', 'coverAction', 'expectedVersion'}:
        raise ValueError('Invalid editor payload')
    if data.get('mode', 'db_only') != 'db_only':
        raise ValueError('Only db_only mode is available')
    version = data.get('expectedVersion')
    if type(version) is not int or version < 1:
        raise ValueError('expectedVersion must be a positive integer')
    if version != media.cover_version:
        raise MetadataVersionConflict('Song changed; reload before saving')
    patch = data.get('patch', {})
    if not isinstance(patch, dict):
        raise ValueError('patch must be an object')
    if patch:
        _validate_metadata_patch(patch, 'admin')
    action = data.get('coverAction', 'keep')
    if action not in ('keep', 'upload', 'clear', 'restore'):
        raise ValueError('coverAction must be keep, upload, clear or restore')
    files = uploads.getlist('cover')
    if (set(uploads) - {'cover'} or len(files) > 1
            or (action == 'upload' and len(files) != 1)
            or (action != 'upload' and files)):
        raise ValueError('Exactly one cover is required only for upload')
    changes = _apply_metadata_patch(media, patch)
    apply_cover(media, action, files[0] if files else None)
    audit = _create_metadata_audit(media.id, 'db_only', actor, changes) if changes else None
    media.cover_version += 1
    db.session.flush()
    result = editor_data(media)
    result.update(changed=changes, auditId=audit.id if audit else None)
    db.session.commit()
    return result
