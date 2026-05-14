
from flask import Blueprint, request
from sqlalchemy import func, distinct, desc
import re
from collections import defaultdict
import math
from app.extensions import db
from app.models.media import MediaFile
from app.utils.common import api_response

bp = Blueprint('album', __name__, url_prefix='/api/albums')

def split_artists(artist_str):
    if not artist_str: return []
    pattern = r'[;,/&、，]|(?:\s+feat\.?\s+)|(?:\s+ft\.?\s+)|(?:\s+with\s+)'
    parts = re.split(pattern, artist_str, flags=re.IGNORECASE)
    results = set()
    for p in parts:
        clean = p.strip()
        if clean and clean.lower() != 'unknown artist':
            results.add(clean)
    return list(results)

@bp.route('/', methods=['GET'], strict_slashes=False)
def get_all_albums():
    """
    获取所有专辑列表 (Schema v3.3.5)
    GroupBy Album Name
    """
    try:
        page = request.args.get('page', 1, type=int)
        page_size = request.args.get('pageSize', 20, type=int)

        query = db.session.query(
            MediaFile.album,
            func.min(MediaFile.artist).label('representative_artist'),
            func.count(distinct(MediaFile.title)).label('song_count'),
            func.max(MediaFile.cover_id).label('cover_id')
        ).filter(
            MediaFile.album != None,
            MediaFile.album != "",
            func.trim(MediaFile.album) != "",
            func.lower(MediaFile.album) != "unknown album"
        ).group_by(
            MediaFile.album
        ).having(
            func.count(distinct(MediaFile.title)) >= 1
        ).order_by(
            func.count(distinct(MediaFile.title)).desc()
        )

        all_results = query.all()
        total = len(all_results)
        
        start = (page - 1) * page_size
        end = start + page_size
        paged_results = all_results[start:end]

        items = []
        for album, artist, count, cover in paged_results:
            items.append({
                "id": album,
                "title": album,
                "artist": artist,
                "songCount": count,
                "coverUrl": f"/api/library/covers/{cover}" if cover else None
            })

        total_pages = int(math.ceil(total / page_size)) if page_size > 0 else 0
        has_next_page = page < total_pages

        return api_response(data={
            "list": items,
            "pagination": {
                "page": page,
                "pageSize": page_size,
                "total": total,
                "totalPages": total_pages,
                "hasNextPage": has_next_page
            }
        })

    except Exception as e:
        print(f"[Album Scan Error] {e}")
        return api_response(code=50000, message="Failed to list albums")


@bp.route('/featured', methods=['GET'], strict_slashes=False)
def get_featured_albums():
    """
    获取“热门歌手” (Schema v3.3.5)
    """
    try:
        # Note: 'featured' endpoint in schema returns "AlbumListResponse" structure
        # We are using it for Artists as per logic, but structure must match.
        page = request.args.get('page', 1, type=int)
        page_size = request.args.get('pageSize', 10, type=int)
        
        query = db.session.query(
            MediaFile.artist,
            MediaFile.cover_id
        ).filter(
            MediaFile.artist != None,
            MediaFile.artist != "",
            func.lower(MediaFile.artist) != "unknown artist"
        ).all()
        
        stats_map = {}
        for row_artist, row_cover in query:
            individual_artists = split_artists(row_artist)
            for art in individual_artists:
                key = art.lower()
                if key not in stats_map:
                    stats_map[key] = {"name": art, "count": 0, "covers": []}
                stats_map[key]["count"] += 1
                if row_cover:
                    stats_map[key]["covers"].append(row_cover)

        valid_artists = []
        for key, data in stats_map.items():
            if data["count"] >= 1: 
                cover = data["covers"][0] if data["covers"] else None
                valid_artists.append({
                    "name": data["name"],
                    "count": data["count"], 
                    "cover": cover
                })
        
        valid_artists.sort(key=lambda x: x["count"], reverse=True)
        
        total_count = len(valid_artists)
        start_idx = (page - 1) * page_size
        end_idx = start_idx + page_size
        paged_items_raw = valid_artists[start_idx:end_idx] if start_idx < total_count else []
        
        items = []
        for item in paged_items_raw:
            artist_name = item["name"]
            # Double check count
            real_count = db.session.query(func.count(MediaFile.id)).filter(
                MediaFile.artist.ilike(f"%{artist_name}%")
            ).scalar()

            if real_count >= 1:
                items.append({
                    "id": artist_name,
                    "title": artist_name,
                    "artist": f"{real_count} Songs",
                    "songCount": real_count,
                    "coverUrl": f"/api/library/covers/{item['cover']}" if item["cover"] else None
                })
        
        total_pages = int(math.ceil(total_count / page_size)) if page_size > 0 else 0
        has_next_page = page < total_pages

        return api_response(data={
            "list": items,
            "pagination": {
                "page": page,
                "pageSize": page_size,
                "total": total_count,
                "totalPages": total_pages,
                "hasNextPage": has_next_page
            }
        })

    except Exception as e:
        print(f"[Album Error] {e}")
        return api_response(code=50000, message="Failed to generate artist collections")

@bp.route('/<string:id>', methods=['GET'], strict_slashes=False)
def get_album_details(id):
    """
    获取专辑/歌手详情
    """
    target_name = id
    
    # 1. Try Artist
    query = MediaFile.query.filter(MediaFile.artist.ilike(f"%{target_name}%"))
    tracks = query.order_by(MediaFile.title.asc()).all()
    
    # 2. Try Album if no artist found
    if not tracks:
        query_album = MediaFile.query.filter(MediaFile.album == target_name)
        tracks = query_album.order_by(MediaFile.track_number.asc()).all()

    if not tracks:
        return api_response(code=404, message="Collection not found")
    
    first_track = tracks[0]
    
    info = {
        "id": id,
        "title": target_name, # Schema expects 'title'
        "artist": first_track.artist if len(tracks) > 0 else "Unknown", 
        "description": f"Collection of {len(tracks)} tracks",
        "songCount": len(tracks),
        "coverUrl": f"/api/library/covers/{first_track.cover_id}" if first_track.cover_id else None
    }
    
    track_list = [t.to_dict() for t in tracks]
        
    return api_response(data={
        "info": info,
        "tracks": track_list
    })
