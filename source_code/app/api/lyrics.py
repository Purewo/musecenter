
from flask import Blueprint, request
from app.utils.common import api_response, api_error
from app.utils.cache import read_lyrics_file
from app.extensions import db
from app.models.media import MediaFile
import syncedlyrics
from opencc import OpenCC
import re

bp = Blueprint('lyrics', __name__, url_prefix='/api/lyrics')

cc = OpenCC('t2s')

def clean_lrc(lrc_text):
    if not lrc_text: return ""
    lines = lrc_text.split('\n')
    cleaned_lines = []
    blacklist = ["更多歌词", "搜索公众号", "制作：", "QQ：", "www.", "hifi", "求谱"]
    for line in lines:
        line = line.strip()
        if not line: continue
        if not re.search(r'\[\d{2}:\d{2}', line): continue
        if any(keyword in line for keyword in blacklist): continue
        cleaned_lines.append(line)
    return '\n'.join(cleaned_lines)

def process_lyrics_result(lrc_content):
    if not lrc_content: return None
    simplified_lrc = cc.convert(lrc_content)
    return clean_lrc(simplified_lrc)


@bp.route('/fetch', methods=['GET'])
def fetch_lyrics():
    """ 
    获取同步歌词 (Strict Schema)
    Params: trackId (camelCase)
    """
    # Accept trackId (schema) or track_id (legacy)
    track_id = request.args.get('trackId') or request.args.get('track_id')
    if not track_id:
        return api_error(message="trackId is required.", http_status=400)

    media = db.session.get(MediaFile, track_id)
    if not media:
        return api_error(message="Track not found", http_status=404)

    # Local-first: check for manually uploaded lyrics
    if media.manual_lyrics_id:
        content = read_lyrics_file(media.manual_lyrics_id)
        if content:
            return api_response(data={
                "status": "found",
                "trackId": str(media.id),
                "trackName": media.title,
                "artist": media.artist,
                "lrcContent": content,
                "source": "Manual"
            })

    try:
        search_term_strict = f"{media.title} {media.artist}"
        print(f"[Lyrics] Strict: {search_term_strict}")
        lrc_content = syncedlyrics.search(search_term_strict, providers=["NetEase", "Musixmatch", "LRCLIB"])

        if not lrc_content:
            print(f"[Lyrics] Fallback: {media.title}")
            lrc_content = syncedlyrics.search(media.title, providers=["NetEase", "Musixmatch", "LRCLIB"])

        final_lrc = process_lyrics_result(lrc_content)

        if not final_lrc:
            return api_response(data={
                "status": "not_found", # Strict Enum
                "lrcContent": None,
                "message": "Lyrics not found"
            })

        return api_response(data={
            "status": "found", # Strict Enum
            "trackId": str(track_id),
            "trackName": media.title,
            "artist": media.artist,
            "lrcContent": final_lrc,
            "source": "Aggregated"
        })

    except Exception as e:
        print(f"[Lyrics Error] {e}")
        return api_response(code=50000, message=f"Failed: {str(e)}")


@bp.route('/search', methods=['GET'])
def search_lyrics_manual():
    """
    手动搜索歌词 (Strict Schema)
    Params: trackName, artist
    """
    track_name = request.args.get('trackName') or request.args.get('track_name', '').strip()
    artist = request.args.get('artist', '').strip()

    if not track_name:
        return api_error(message="trackName is required.", http_status=400)

    q = f"{track_name} {artist}" if artist else track_name

    try:
        print(f"[Lyrics] Manual: {q}")
        lrc_content = syncedlyrics.search(q, providers=["NetEase", "Musixmatch", "LRCLIB"])
        final_lrc = process_lyrics_result(lrc_content)

        if not final_lrc:
            return api_response(data={
                "status": "not_found",
                "lrcContent": None
            })

        return api_response(data={
            "status": "found",
            "trackName": track_name,
            "artist": artist,
            "lrcContent": final_lrc,
            "source": "Manual"
        })

    except Exception as e:
        return api_response(code=50000, message=f"Failed: {str(e)}")
