"""One accepted event per account/session ID. Commit count and history together."""
import math
import re
from sqlalchemy.exc import IntegrityError
from app.extensions import db
from app.models.play_count import PlayEvent, SongPlayCount
from app.models.media import MediaFile
from app.models.user import User
from app.services.user_service import add_play_history


class EventConflict(ValueError):
    pass


def record_play(user_id, data):
    if not isinstance(data, dict) or set(data) != {'songId', 'eventId', 'listenedSeconds'}:
        raise ValueError('songId, eventId and listenedSeconds required')
    sid, eid, seconds = data['songId'], data['eventId'], data['listenedSeconds']
    if isinstance(sid, bool) or not isinstance(sid, (str, int)) or not re.fullmatch(r'[1-9][0-9]{0,18}', str(sid)) or int(sid) > 9223372036854775807:
        raise ValueError('Invalid songId')
    if not isinstance(eid, str) or not re.fullmatch(r'[A-Za-z0-9_-]{16,64}', eid):
        raise ValueError('Invalid eventId')
    if type(seconds) not in (int, float) or not math.isfinite(seconds) or not 0 <= seconds <= 86400:
        raise ValueError('Invalid listenedSeconds')
    user = db.session.get(User, user_id)
    if not user or not user.is_active:
        raise PermissionError('Active account required')
    song = db.session.get(MediaFile, int(sid))
    if not song:
        raise LookupError('Song not found')
    previous = db.session.get(PlayEvent, (user_id, eid))
    if previous:
        if previous.song_id != song.id:
            raise EventConflict('eventId belongs to another song')
        return {'counted': False, 'duplicate': True, 'thresholdSeconds':
                min(30, max(1, song.duration * .8)) if song.duration and song.duration > 0 else 30}
    # 30 audible seconds, or >=80% of a known short song (minimum one second).
    threshold = min(30, max(1, song.duration * .8)) if song.duration and song.duration > 0 else 30
    if seconds < threshold:
        return {'counted': False, 'duplicate': False, 'thresholdSeconds': threshold}
    event = PlayEvent(user_id=user_id, event_id=eid, song_id=song.id, listened_seconds=seconds)
    connection = db.session.connection()
    if connection.dialect.name == 'sqlite' and not connection.connection.driver_connection.in_transaction:
        connection.exec_driver_sql('BEGIN')
    try:
        with db.session.begin_nested():
            db.session.add(event)
            db.session.flush()
    except IntegrityError:
        previous = db.session.get(PlayEvent, (user_id, eid))
        if not previous or previous.song_id != song.id:
            raise EventConflict('eventId belongs to another song')
        return {'counted': False, 'duplicate': True, 'thresholdSeconds': threshold}
    query = SongPlayCount.query.filter_by(user_id=user_id, song_id=song.id)
    if not query.update({SongPlayCount.play_count: SongPlayCount.play_count + 1}):
        try:
            with db.session.begin_nested():
                db.session.add(SongPlayCount(user_id=user_id, song_id=song.id, play_count=1))
                db.session.flush()
        except IntegrityError:
            query.update({SongPlayCount.play_count: SongPlayCount.play_count + 1})
    add_play_history(user_id, song.id, int(seconds), commit=False)
    return {'counted': True, 'duplicate': False, 'thresholdSeconds': threshold}
