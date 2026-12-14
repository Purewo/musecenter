from flask import Blueprint, request, current_app, g
from sqlalchemy import func
from app.utils.common import api_response
from app.utils.auth import current_user_id
from app.extensions import db
from app.models.media import MediaFile
from app.models.playlist import Playlist, PlaylistTrack
from app.services.search_ranking import songs, structured_suggest, relevance, counts, artist_results, artist_songs

bp = Blueprint('search', __name__)


@bp.after_request
def private_search(response):
    response.headers['Cache-Control'] = 'private, no-store'
    response.vary.add('Authorization')
    return response


def page_info(query, page, size):
    total = query.order_by(None).count()
    return query.offset((page - 1) * size).limit(size).all(), {
        'page': page, 'pageSize': size, 'total': total,
        'totalPages': (total + size - 1) // size, 'hasNextPage': page * size < total}


def grouped(word, column, album=False):
    frequency = counts()
    rank = relevance([column], word)
    query = db.session.query(column.label('name'), func.count(MediaFile.id).label('song_count'),
            func.max(MediaFile.effective_cover_id).label('cover_id'),
            func.min(MediaFile.artist).label('artist')).outerjoin(
            frequency, frequency.c.song_id == MediaFile.id).filter(rank > 0, column != '',
            column != ('Unknown Album' if album else 'Unknown Artist')).group_by(column)
    return query.order_by(func.max(rank).desc(), func.sum(func.coalesce(frequency.c.play_count, 0)).desc(), column.asc())


@bp.route('/', methods=['GET'], strict_slashes=False)
def execute_search():
    word = request.args.get('q', '').strip()
    if not word:
        return api_response(code=400, message="Keyword 'q' is required")
    try:
        artist = request.args.get('artist', '').strip()
        if len(request.args.getlist('artist')) > 1 or ('artist' in request.args and not artist) or len(artist) > 256:
            raise ValueError()
        page = int(request.args.get('page', '1'))
        size = int(request.args.get('pageSize', '10'))
        if not 1 <= page <= 2147483647 or not 1 <= size <= 100 or len(word) > 256:
            raise ValueError()
    except ValueError:
        return api_response(code=40000, message='Invalid keyword/page/pageSize', http_status=400)
    try:
        song_query = artist_songs(artist) if artist else songs(word)
        rows, song_page = page_info(song_query, page, size)
        result = {'songs': [song.to_dict() for song in rows], 'pagination': {'songs': song_page}}
        category_size = size if 'pageSize' in request.args else 3
        for kind, column in [('artists', MediaFile.artist), ('albums', MediaFile.album)]:
            matches, pagination = page_info(artist_results(word) if kind == 'artists' else grouped(word, column, True), page, category_size)
            result[kind] = [dict(id=row.name, name=row.name, songCount=row.song_count,
                coverUrl='/api/library/covers/' + row.cover_id if row.cover_id else None,
                **({'artist': row.artist} if kind == 'albums' else {})) for row in matches]
            result['pagination'][kind] = pagination
        rank = relevance([Playlist.name], word)
        tracks = db.session.query(PlaylistTrack.playlist_id, func.count().label('count')).group_by(PlaylistTrack.playlist_id).subquery()
        playlists = db.session.query(Playlist, func.coalesce(tracks.c.count, 0)).outerjoin(
            tracks, tracks.c.playlist_id == Playlist.id).filter(rank > 0, Playlist.user_id == current_user_id())
        if getattr(g, 'user', {}).get('is_anonymous', True):
            playlists = playlists.filter(db.false())
        rows, pagination = page_info(playlists.order_by(rank.desc(), Playlist.id.asc()), page, category_size)
        result['playlists'] = [dict(id=pl.id, name=pl.name, trackCount=count, coverUrl=pl.cover_url) for pl, count in rows]
        result['pagination']['playlists'] = pagination
        return api_response(data=result)
    except Exception:
        db.session.rollback()
        current_app.logger.exception('Search failed')
        return api_response(code=50000, message='Search failed', http_status=500)


@bp.route('/hot', methods=['GET'])
def get_hot_search():
    """
    获取热搜榜
    [Strict Enums] trend: up/down/stable, badge: hot/new/null
    """
    hot_items = [
        {"rank": 1, "keyword": "Taylor Swift", "score": "2.1M", "trend": "up", "badge": "hot"},
        {"rank": 2, "keyword": "周杰伦", "score": "1.8M", "trend": "stable", "badge": None},
        {"rank": 3, "keyword": "Adele", "score": "1.1M", "trend": "down", "badge": None},
        {"rank": 4, "keyword": "Lo-Fi", "score": "800k", "trend": "up", "badge": "new"},
    ]
    return api_response(data=hot_items)


@bp.route('/suggest', methods=['GET'])
def get_search_suggestions():
    word = request.args.get('q', '').strip()
    if not word:
        return api_response(data={'keywords': [], 'suggestions': []})
    if len(word) > 256:
        return api_response(code=40000, message='Keyword too long', http_status=400)
    try:
        items = structured_suggest(word)
        return api_response(data={'keywords': list(dict.fromkeys(item['label'] for item in items)), 'suggestions': items})
    except Exception:
        db.session.rollback()
        current_app.logger.exception('Suggestions failed')
        return api_response(code=50000, message='Suggestions failed', http_status=500)
