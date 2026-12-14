from datetime import datetime, timezone
from flask import Blueprint
from sqlalchemy import func

from app.utils.common import api_response
from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.services.library_scan_state import _scan_state_dict

bp = Blueprint('observability', __name__)

STARTED_AT = datetime.now(timezone.utc)
REQUEST_COUNTER = {
    'total': 0,
    'errors': 0,
}
ERROR_EVENTS = []
MAX_ERROR_EVENTS = 200


def tick_request(ok=True):
    REQUEST_COUNTER['total'] += 1
    if not ok:
        REQUEST_COUNTER['errors'] += 1


def record_error(path, method, status, message):
    event = {
        'time': datetime.now(timezone.utc).isoformat(),
        'path': path,
        'method': method,
        'status': status,
        'message': str(message)[:300],
    }
    ERROR_EVENTS.append(event)
    if len(ERROR_EVENTS) > MAX_ERROR_EVENTS:
        del ERROR_EVENTS[:-MAX_ERROR_EVENTS]


@bp.route('/health/summary', methods=['GET'])
def health_summary():
    now = datetime.now(timezone.utc)
    uptime = int((now - STARTED_AT).total_seconds())

    source_total = StorageSource.query.count()
    source_connected = StorageSource.query.filter_by(status='connected').count()
    source_offline = source_total - source_connected

    return api_response(data={
        'service': 'music-backend',
        'startedAt': STARTED_AT.isoformat(),
        'uptimeSec': uptime,
        'requestCounter': REQUEST_COUNTER,
        'storage': {
            'total': source_total,
            'connected': source_connected,
            'offlineOrError': source_offline,
        },
        'scan': _scan_state_dict(),
    })


@bp.route('/library/summary', methods=['GET'])
def library_summary():
    total = MediaFile.query.count()

    missing_cover = MediaFile.query.filter(
        (MediaFile.cover_id.is_(None)) | (MediaFile.cover_id == '')
    ).count()
    missing_artist = MediaFile.query.filter(
        (MediaFile.artist.is_(None)) | (MediaFile.artist == '') | (MediaFile.artist == 'Unknown Artist')
    ).count()
    missing_album = MediaFile.query.filter(
        (MediaFile.album.is_(None)) | (MediaFile.album == '') | (MediaFile.album == 'Unknown Album')
    ).count()

    source_dist = db.session.query(MediaFile.source_id, func.count(MediaFile.id)).group_by(MediaFile.source_id).all()

    return api_response(data={
        'totalSongs': total,
        'missingCover': missing_cover,
        'missingArtist': missing_artist,
        'missingAlbum': missing_album,
        'bySource': [{'sourceId': sid, 'count': c} for sid, c in source_dist],
    })


@bp.route('/storage/summary', methods=['GET'])
def storage_summary():
    rows = db.session.query(StorageSource.type, StorageSource.status, func.count(StorageSource.id)).group_by(
        StorageSource.type, StorageSource.status
    ).all()

    result = {}
    for s_type, status, c in rows:
        result.setdefault(s_type, {})[status] = c

    return api_response(data={
        'matrix': result,
        'generatedAt': datetime.now(timezone.utc).isoformat(),
    })


@bp.route('/errors/recent', methods=['GET'])
def errors_recent():
    return api_response(data={
        'count': len(ERROR_EVENTS),
        'items': list(reversed(ERROR_EVENTS[-100:])),
    })
