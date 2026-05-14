
from flask import Blueprint, request, current_app
from sqlalchemy import or_, desc, case, func
from app.utils.common import api_response
from app.extensions import db
from app.models.media import MediaFile
from app.models.playlist import Playlist

bp = Blueprint('search', __name__)

@bp.route('/', methods=['GET'], strict_slashes=False)
def execute_search():
    """
    执行综合搜索 (Schema v3.6.2)
    Updated: Artists/Albums now return coverUrl via aggregation
    """
    keyword = request.args.get('q', '').strip()

    if not keyword:
        return api_response(code=400, message="Keyword 'q' is required")

    search_term = f"%{keyword}%"

    try:
        # -------------------------------------------------------------------------
        # 1. 歌曲搜索
        # -------------------------------------------------------------------------
        match_score = case(
            (MediaFile.title == keyword, 100),
            (MediaFile.title.ilike(search_term), 50),
            (MediaFile.artist.ilike(search_term), 30),
            (MediaFile.album.ilike(search_term), 10),
            else_=0
        ).label('score')

        song_query = MediaFile.query.filter(or_(
            MediaFile.title.ilike(search_term),
            MediaFile.artist.ilike(search_term),
            MediaFile.album.ilike(search_term),
            MediaFile.file_name.ilike(search_term)
        ))

        song_results = song_query.with_entities(MediaFile, match_score) \
            .order_by(match_score.desc(), MediaFile.created_at.desc()) \
            .limit(10) \
            .all()

        songs = [media.to_dict() for media, score in song_results]

        # -------------------------------------------------------------------------
        # 2. 艺术家聚合 (Artists) - [v3.6.2] Add Cover URL
        # -------------------------------------------------------------------------
        # 使用 max(cover_id) 聚合出一张封面
        artist_query = db.session.query(
            MediaFile.artist,
            func.count(MediaFile.id).label('count'),
            func.max(MediaFile.cover_id).label('cover_id')
        ).filter(
            MediaFile.artist.ilike(search_term),
            MediaFile.artist != None,
            MediaFile.artist != "",
            MediaFile.artist != "Unknown Artist"
        ).group_by(MediaFile.artist).limit(3).all()

        artists = []
        for art_name, count, cover_id in artist_query:
            artists.append({
                "id": art_name, 
                "name": art_name,
                "songCount": count,
                "coverUrl": f"/api/library/covers/{cover_id}" if cover_id else None
            })

        # -------------------------------------------------------------------------
        # 3. 专辑聚合 (Albums) - [v3.6.2] Add Cover URL
        # -------------------------------------------------------------------------
        album_query = db.session.query(
            MediaFile.album,
            MediaFile.artist,
            func.count(MediaFile.id).label('count'),
            func.max(MediaFile.cover_id).label('cover_id')
        ).filter(
            MediaFile.album.ilike(search_term),
            MediaFile.album != None,
            MediaFile.album != "",
            MediaFile.album != "Unknown Album"
        ).group_by(MediaFile.album).limit(3).all()

        albums = []
        for alb_name, art_name, count, cover_id in album_query:
            albums.append({
                "id": alb_name,
                "name": alb_name,
                "artist": art_name,
                "songCount": count,
                "coverUrl": f"/api/library/covers/{cover_id}" if cover_id else None
            })

        # -------------------------------------------------------------------------
        # 4. 歌单搜索 (Playlists)
        # -------------------------------------------------------------------------
        playlist_results = Playlist.query.filter(
            Playlist.name.ilike(search_term)
        ).limit(3).all()

        playlists = []
        for pl in playlist_results:
            playlists.append({
                "id": pl.id,
                "name": pl.name,
                "trackCount": len(pl.tracks),
                "coverUrl": pl.cover_url
            })

        return api_response(data={
            "songs": songs,
            "artists": artists,
            "albums": albums,
            "playlists": playlists
        })

    except Exception as e:
        print(f"[Search Error] q={keyword}: {str(e)}")
        return api_response(code=50000, message=f"Search failed: {str(e)}")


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
    """获取搜索建议"""
    q = request.args.get('q', '').strip()
    if not q:
        return api_response(data={"keywords": []})

    search_term = f"{q}%"

    titles = MediaFile.query.with_entities(MediaFile.title) \
        .filter(MediaFile.title.ilike(search_term)) \
        .limit(5).all()

    artists = MediaFile.query.with_entities(MediaFile.artist) \
        .filter(MediaFile.artist.ilike(search_term)) \
        .distinct().limit(3).all()

    keywords = [t[0] for t in titles if t[0]] + [a[0] for a in artists if a[0]]

    return api_response(data={
        "keywords": list(set(keywords))
    })
