
from flask import Blueprint, request
from app.services import player_service, user_service
from app.utils.auth import current_user_id, require_auth
from app.utils.common import api_response, api_error

bp = Blueprint('player', __name__)

@bp.route('/stream', methods=['GET'])
def stream_audio():
    """
    音频流代理 (Binary, No JSON)
    Params:
        id (required): Song ID
        mode (optional): 'redirect' (default) | 'proxy'
    """
    track_id = request.args.get('id')
    mode = request.args.get('mode', 'redirect')

    if not track_id:
        return "ID required", 400

    return player_service.stream_file(track_id, request.headers.get('Range'), mode=mode)

@bp.route('/interactions/play', methods=['POST'])
@require_auth
def report_play():
    """ 上报播放记录 (VoidResponse) """
    data = request.get_json()
    track_id = data.get('id')
    duration = data.get('durationPlayed', 0)

    if not track_id:
        return api_error(message="id required", code=40000, http_status=400)

    try:
        user_service.add_play_history(current_user_id(), track_id, duration)
        return api_response(data=None, message="Reported")
    except Exception as e:
        return api_error(str(e))

@bp.route('/interactions/favorite', methods=['POST'])
@require_auth
def toggle_favorite_route():
    """ 切换收藏 (ToggleFavoriteResponse) """
    data = request.get_json()
    track_id = data.get('id')
    if not track_id: return api_error("id required")

    try:
        result = user_service.toggle_favorite(current_user_id(), track_id)
        # Result has { isFavorite, updatedAt }
        return api_response(data=result)
    except Exception as e:
        return api_error(str(e))
