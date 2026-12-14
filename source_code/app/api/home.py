
from flask import Blueprint, request
from sqlalchemy import desc
from app.utils.common import api_response
from app.models.media import MediaFile

bp = Blueprint('home', __name__, url_prefix='/api/home')


@bp.route('/hero', methods=['GET'])
def get_hero_data():
    """ Hero Data (Schema v3.3.5) """
    placeholder_data = {
        "trackId": "placeholder_1", # camelCase
        "artistName": "Project Soul",
        "albumTitle": "Welcome Home",
        "images": {
            "fanartBg": "https://images.unsplash.com/photo-1493225255756-d9584f8606e9?q=80&w=2070&auto=format&fit=crop",
            "coverArt": "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?q=80&w=2070&auto=format&fit=crop"
        }
    }
    return api_response(data=placeholder_data)


@bp.route('/stats', methods=['GET'])
def get_cockpit_stats():
    try:
        song_count = MediaFile.query.count()
    except Exception:
        song_count = 0

    data = {
        "storageHealth": 98,
        "libraryCount": song_count,
        "formats": {
            "flac": int(song_count * 0.4),
            "mp3": int(song_count * 0.6)
        }
    }
    return api_response(data=data)


@bp.route('/new', methods=['GET'])
def get_fresh_arrivals():
    try:
        limit = request.args.get('limit', 12, type=int)
        if limit > 50: limit = 50
        if limit < 1: limit = 12

        recent_songs = MediaFile.query.order_by(desc(MediaFile.created_at)).limit(limit).all()
        items = [media.to_dict() for media in recent_songs]

        return api_response(data={"list": items, "pagination": None})

    except Exception as e:
        return api_response(code=50000, message=str(e))
