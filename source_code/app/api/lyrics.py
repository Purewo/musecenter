"""Ordinary lyric endpoints share the same bounded source as song shares."""
from types import SimpleNamespace
from flask import Blueprint, request, make_response
from app.utils.common import api_response, api_error
from app.extensions import db
from app.models.media import MediaFile
# Keep historical normalizer imports available to existing callers.
from app.services.lyrics_service import (
    cc, clean_lrc, process_lyrics_result, read_song_lyrics, lyrics_version, LyricsPending, LyricsBusy,
)

bp = Blueprint('lyrics', __name__, url_prefix='/api/lyrics')


def _read(song):
    try:
        version = lyrics_version(song)
        result = read_song_lyrics(song, private_provider=True)
        if isinstance(song, MediaFile):
            db.session.refresh(song)
            if lyrics_version(song) != version:
                return api_response(code=40901, message='歌曲信息已更新，请重试', http_status=409)
        result.update(trackName=song.title, artist=song.artist)
        return api_response(data=result)
    except (LyricsPending, LyricsBusy) as error:
        response = make_response(api_response(code=50401 if isinstance(error, LyricsPending) else 50301,
                                message='歌词查询中，请稍后重试',
                                http_status=504 if isinstance(error, LyricsPending) else 503))
        response.headers['Retry-After'] = '1'
        return response
    except Exception:
        return api_response(code=50201, message='歌词暂不可用', http_status=502)


@bp.after_request
def no_store(response):
    response.headers['Cache-Control'] = 'no-store'
    response.vary.add('Authorization')
    return response


@bp.route('/fetch', methods=['GET'])
def fetch_lyrics():
    track_id = request.args.get('trackId') or request.args.get('track_id')
    if not track_id:
        return api_error(message='trackId is required.', http_status=400)
    media = db.session.get(MediaFile, track_id)
    if not media:
        return api_error(message='Track not found', http_status=404)
    return _read(media)


@bp.route('/search', methods=['GET'])
def search_lyrics_manual():
    title = (request.args.get('trackName') or request.args.get('track_name', '')).strip()
    artist = request.args.get('artist', '').strip()
    song_hash = (request.args.get('hash') or '').strip()
    try:
        duration = int(request.args.get('duration') or 0)
    except ValueError:
        duration = 0
    if not title and not song_hash:
        return api_error(message='trackName is required.', http_status=400)
    return _read(SimpleNamespace(
        id='manual-search',
        title=title,
        artist=artist,
        duration=duration,
        kugou_hash=song_hash,
        manual_lyrics_id=None,
    ))
