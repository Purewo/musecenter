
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
        mode (optional): 'proxy' (default) | 'redirect' (safe direct preferred)
    """
    track_id = request.args.get('id')
    mode = request.args.get('mode', 'proxy')
    if (mode not in {'proxy', 'redirect'} or any(len(request.args.getlist(k)) != 1 for k in request.args)
            or set(request.args) - {'id', 'mode', 'request', 'complete'}
            or request.args.get('complete', '1') != '1'):
        return api_response(code=40000, message='请求无效', http_status=400)

    if not track_id:
        return "ID required", 400

    if mode in {'proxy', 'redirect'}:
        from app.services.song_share_media import stream_library_file
        from app.services.song_share_service import ShareError
        try:
            return stream_library_file(track_id, request.headers.get('Range'),
                                       head=request.method == 'HEAD', complete=request.args.get('complete') == '1', mode=mode)
        except ShareError as error:
            return api_response(code=error.code, message=error.message, http_status=error.status)


@bp.after_request
def transport_no_store(response):
    if request.path.endswith(('/stream', '/transport')):
        response.headers['Cache-Control'] = 'no-store'
        response.headers['Referrer-Policy'] = 'no-referrer'
        response.headers['X-Content-Type-Options'] = 'nosniff'
    return response


@bp.route('/transport', methods=['GET'])
def playback_transport():
    """Fresh request identity; actual media resolution occurs on each stream GET."""
    from uuid import uuid4
    from app.services.song_share_media import library_grant
    from app.services.song_share_service import ShareError
    if ('id' not in request.args or set(request.args) - {'id', 'mode'}
            or any(len(request.args.getlist(k)) != 1 for k in request.args)
            or request.args.get('mode', 'proxy') not in {'proxy', 'redirect'}):
        return api_response(code=40000, message='请求无效', http_status=400)
    try:
        grant = library_grant(request.args['id'])
        mode = request.args.get('mode', 'proxy')
        nonce = uuid4().hex
        url = f'/api/player/stream?id={grant.song.id}&mode={mode}&request={nonce}'
        complete_url = f'/api/player/stream?id={grant.song.id}&mode=proxy&request={nonce}&complete=1'
        return api_response(data={'songId': str(grant.song.id), 'playbackUrl': url,
                                  'completeUrl': complete_url, 'maxCacheBytes': 268435456,
                                  'requestedMode': mode, 'actualMode': None, 'fallbackMode': 'proxy',
                                  'expiresAt': None, 'resolution': 'per-request'})
    except ShareError as error:
        return api_response(code=error.code, message=error.message, http_status=error.status)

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
