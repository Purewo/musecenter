"""Create a single-song grant, then expose only its public metadata and cached assets."""
import io
from flask import Blueprint, current_app, request, send_file, make_response
from app.extensions import db
from app.services.song_share_service import (
    ShareError, create_song_share, resolve_song_share, public_share_info,
    share_cover_path, share_cover_asset, share_local_avatar_path,
)
from app.utils.auth import current_user_id, require_auth
from app.utils.common import api_response

bp = Blueprint('shares', __name__)


@bp.after_request
def share_response_headers(response):
    response.headers['Cache-Control'] = 'no-store'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    if request.path.endswith('/stream'):
        # Retire this backend HTTP/1 connection on success and pre-body failure.
        # WsgiToAsgi/h11 must not reuse a media connection after interruption.
        response.headers['Connection'] = 'close'
    return response


def share_error_response(error):
    """Also usable by the next storage/media route without exposing internal exceptions."""
    return api_response(code=error.code, message=error.message, http_status=error.status)


def share_server_error():
    db.session.rollback()
    current_app.logger.exception('Song share operation failed')
    return api_response(code=50000, message='分享暂不可用', http_status=500)


@bp.route('', methods=['POST'])
@require_auth
def create_share():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or set(payload) != {'songId'}:
        return api_response(code=40000, message='请求无效', http_status=400)
    try:
        token, grant = create_song_share(current_user_id(), payload['songId'])
        data = public_share_info(grant, token)
        data.update({'shareToken': token, 'pagePath': f'share/{token}'})
        return api_response(data=data)
    except ShareError as error:
        return share_error_response(error)
    except Exception:
        return share_server_error()


@bp.route('/<token>', methods=['GET'])
def get_share(token):
    if set(request.args) - {'songId'} or len(request.args.getlist('songId')) > 1:
        return api_response(code=40000, message='请求无效', http_status=400)
    try:
        grant = resolve_song_share(token, expected_song_id=request.args.get('songId'))
        return api_response(data=public_share_info(grant, token))
    except ShareError as error:
        return share_error_response(error)
    except Exception:
        return share_server_error()


def _asset(token, path_getter, asset_getter=None, song_assertion=False):
    if (request.args and not song_assertion) or set(request.args) - {'songId'} or len(request.args.getlist('songId')) > 1:
        return api_response(code=40000, message='请求无效', http_status=400)
    try:
        expected_id = request.args.get('songId') if song_assertion else None
        grant = resolve_song_share(token, expected_song_id=expected_id)
        asset = asset_getter(grant) if asset_getter else None
        if asset is not None:
            response = send_file(io.BytesIO(asset.data), mimetype=asset.mime_type, conditional=False, etag=False)
        else:
            path = path_getter(grant)
            if not path:
                return api_response(code=40400, message='图片不可用', http_status=404)
            response = send_file(path, conditional=False, etag=False)
        try:
            db.session.expire_all()
            resolve_song_share(token, expected_song_id=expected_id)
        except Exception:
            response.close()
            raise
        # Never allow a time-based 304 to keep stale bytes after replacement.
        response.headers.pop('Last-Modified', None)
        return response
    except ShareError as error:
        return share_error_response(error)
    except Exception:
        return share_server_error()


@bp.route('/<token>/cover', methods=['GET'])
def get_share_cover(token):
    return _asset(token, share_cover_path, share_cover_asset, song_assertion=True)


@bp.route('/<token>/avatar', methods=['GET'])
def get_share_avatar(token):
    return _asset(token, share_local_avatar_path)


@bp.route('/<token>/lyrics', methods=['GET'])
def get_share_lyrics(token):
    if set(request.args) - {'songId'} or len(request.args.getlist('songId')) > 1:
        return api_response(code=40000, message='请求无效', http_status=400)
    try:
        from app.services.lyrics_service import read_song_lyrics, lyrics_version, LyricsPending, LyricsBusy
        expected_id = request.args.get('songId')
        grant = resolve_song_share(token, expected_song_id=expected_id)
        version = lyrics_version(grant.song)
        try:
            result = read_song_lyrics(grant.song)
        except (LyricsPending, LyricsBusy) as error:
            db.session.expire_all()
            resolve_song_share(token, expected_song_id=expected_id)
            pending = isinstance(error, LyricsPending)
            response = make_response(api_response(code=50401 if pending else 50301,
                                    message='歌词查询中，请稍后重试',
                                    http_status=504 if pending else 503))
            response.headers['Retry-After'] = '1'
            return response
        except Exception:
            # A slow provider must not mask expiry with a lyric error, nor
            # disclose exception text, paths or provider details.
            db.session.expire_all()
            resolve_song_share(token, expected_song_id=expected_id)
            return api_response(code=50201, message='歌词暂不可用', http_status=502)
        # Recheck time AND persisted bindings after potentially slow I/O.
        # Reads never create a share, commit writes, or renew expiry.
        db.session.expire_all()
        refreshed = resolve_song_share(token, expected_song_id=expected_id)
        if lyrics_version(refreshed.song) != version:
            return api_response(code=40901, message='歌曲信息已更新，请重试', http_status=409)
        return api_response(data=result)
    except ShareError as error:
        return share_error_response(error)
    except Exception:
        return share_server_error()


@bp.route('/<token>/stream', methods=['GET', 'HEAD'])
def get_share_stream(token):
    # Only the optional consistency assertion is accepted. There is no source,
    # redirect/proxy mode, filename, URL or arbitrary song selection parameter.
    if set(request.args) - {'songId'} or len(request.args.getlist('songId')) > 1:
        return api_response(code=40000, message='请求无效', http_status=400)
    try:
        from app.services.song_share_media import stream_song_share
        grant = resolve_song_share(token, expected_song_id=request.args.get('songId'))
        # We expose no persistent validators; an If-Range assertion cannot be
        # proven, so use the full representation instead of an unsafe partial.
        range_header = None if request.headers.get('If-Range') else request.headers.get('Range')
        return stream_song_share(grant, token, range_header, head=request.method == 'HEAD')
    except ShareError as error:
        return share_error_response(error)
    except Exception:
        return share_server_error()
