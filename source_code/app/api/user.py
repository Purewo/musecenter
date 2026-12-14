
from flask import Blueprint, request, current_app
from app.utils.auth import current_user_id, require_auth
from app.utils.common import api_response
from app.extensions import db
from app.models.user import User, Favorite, PlayHistory
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.playlist import Playlist

bp = Blueprint('user', __name__, url_prefix='/api/user')


@bp.route('/search-history', methods=['GET', 'POST', 'DELETE'])
@require_auth
def search_history():
    from app.models.search_history import SearchHistory

    keyword = None
    if request.method == 'POST':
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or not isinstance(payload.get('keyword'), str):
            return api_response(code=40000, message='keyword must be a string', http_status=400)
        keyword = payload['keyword'].strip()
        if not 1 <= len(keyword) <= 200:
            return api_response(code=40000, message='keyword must contain 1-200 characters', http_status=400)

    try:
        user_id = current_user_id()
        account_query = User.query.filter_by(id=user_id, is_active=True)
        # Serialize writes per account on databases supporting row locks. SQLite
        # serializes writers at the first DELETE, before reading/pruning history.
        account = (account_query.with_for_update() if request.method != 'GET' else account_query).first()
        if account is None:
            return api_response(code=41001, message='Active account required', http_status=401)
        records = SearchHistory.query.filter_by(user_id=user_id)
        if request.method == 'DELETE':
            records.delete(synchronize_session=False)
        elif request.method == 'POST':
            records.filter_by(keyword=keyword).delete(synchronize_session=False)
            db.session.add(SearchHistory(user_id=user_id, keyword=keyword))
            db.session.flush()
            keep = [row.id for row in records.order_by(SearchHistory.id.desc()).limit(20).all()]
            records.filter(SearchHistory.id.notin_(keep)).delete(synchronize_session=False)
        items = [row.keyword for row in records.order_by(SearchHistory.id.desc()).limit(20).all()]
        if request.method != 'GET':
            db.session.commit()
        return api_response(data={'list': items})
    except Exception:
        db.session.rollback()
        current_app.logger.exception('Account search history operation failed')
        return api_response(code=50000, message='Unable to update or load search history', http_status=500)


@bp.route('/play-events', methods=['POST'])
@require_auth
def report_effective_play():
    from app.services.play_count import record_play, EventConflict
    try:
        result = record_play(current_user_id(), request.get_json(silent=True))
        db.session.commit()
        return api_response(data=result)
    except EventConflict as exc:
        db.session.rollback()
        return api_response(code=40901, message=str(exc), http_status=409)
    except ValueError as exc:
        db.session.rollback()
        return api_response(code=40000, message=str(exc), http_status=400)
    except PermissionError:
        db.session.rollback()
        return api_response(code=41001, message='Active account required', http_status=401)
    except LookupError:
        db.session.rollback()
        return api_response(code=40400, message='Song not found', http_status=404)
    except Exception:
        return _collection_error()

@bp.after_request
def _private_user_response(response):
    response.headers['Cache-Control'] = 'no-store'
    response.vary.add('Authorization')
    return response


def _collection_query(model):
    # Missing media rows are not renderable list items and must not inflate total.
    return model.query.join(MediaFile, model.song_id == MediaFile.id).filter(
        model.user_id == current_user_id())


def _collection_error():
    db.session.rollback()
    current_app.logger.exception('Current-user collection query failed')
    return api_response(code=50000, message='Unable to load account collections', http_status=500)


def _paginated_collection(model, time_column):
    try:
        page = int(request.args.get('page', '1'))
        page_size = int(request.args.get('pageSize', '20'))
        if not 1 <= page <= 2147483647 or not 1 <= page_size <= 200:
            raise ValueError()
    except (ValueError, TypeError):
        return api_response(code=40000, message='page must be 1-2147483647; pageSize must be 1-200', http_status=400)
    try:
        query = _collection_query(model).order_by(time_column.desc(), model.id.desc())
        pagination = query.paginate(page=page, per_page=page_size, error_out=False)
        source_map = _get_source_map()
        items = [record.song.to_dict(source_map) for record in pagination.items]
        total_pages = (pagination.total + page_size - 1) // page_size
        return api_response(data={
            'list': items,
            'pagination': {'page': page, 'pageSize': page_size, 'total': pagination.total,
                           'totalPages': total_pages, 'hasNextPage': page < total_pages},
        })
    except Exception:
        return _collection_error()


@bp.route('/collection-summary', methods=['GET'])
@require_auth
def get_collection_summary():
    """Account counts use the same unpaginated predicates as their lists."""
    try:
        return api_response(data={
            'userId': current_user_id(),
            'collections': {
                'favorites': {'status': 'ready', 'count': _collection_query(Favorite).count(),
                              'scope': 'account', 'listEndpoint': '/api/user/favorites', 'reason': None},
                'playlists': {'status': 'ready', 'count': Playlist.query.filter_by(user_id=current_user_id()).count(),
                              'scope': 'account', 'listEndpoint': '/api/playlists/', 'reason': None},
                'history': {'status': 'ready', 'count': _collection_query(PlayHistory).count(),
                            'scope': 'account', 'listEndpoint': '/api/user/history', 'reason': None},
                'downloads': {'status': 'unavailable', 'count': None, 'scope': 'account_device',
                              'listEndpoint': None, 'reason': 'CLIENT_CONFIRMED_SAVE_RECORDS_REQUIRED'},
                'cloud': {'status': 'unavailable', 'count': None, 'scope': 'unattributed_shared_library',
                          'listEndpoint': None, 'reason': 'NO_ACCOUNT_CLOUD_OWNERSHIP'},
            },
        })
    except Exception:
        return _collection_error()


def _get_source_map():
    """Helper to fetch source metadata for icons"""
    all_sources = db.session.query(StorageSource.id, StorageSource.status, StorageSource.type).all()
    return {s.id: {'status': s.status, 'type': s.type} for s in all_sources}

@bp.route('/profile', methods=['GET'])
def get_user_profile():
    user_id = current_user_id()
    user = User.query.get(user_id)
    if not user:
        user = User(id=user_id, nickname='MusicLover', vip_level=1)
        db.session.add(user)
        db.session.commit()

    return api_response(data={
        "id": user.id,
        "nickname": user.nickname,
        "vipLevel": user.vip_level,
        "avatarUrl": user.avatar_url,
        "roles": ["user", "vip"] if user.vip_level > 0 else ["user"]
    })

@bp.route('/favorites', methods=['GET'])
@require_auth
def get_favorites():
    return _paginated_collection(Favorite, Favorite.added_at)

@bp.route('/history', methods=['GET'])
@require_auth
def get_play_history():
    return _paginated_collection(PlayHistory, PlayHistory.played_at)

@bp.route('/favorites/add', methods=['POST'])
@require_auth
def add_favorite():
    data = request.get_json()
    song_id = data.get('id')

    if not song_id: return api_response(code=40000, message="id required", http_status=400)

    song = db.session.get(MediaFile, song_id)
    if not song: return api_response(code=40400, message="Song not found", http_status=404)

    user_id = current_user_id()
    existing = Favorite.query.filter_by(user_id=user_id, song_id=song_id).first()
    if not existing:
        new_fav = Favorite(user_id=user_id, song_id=song_id)
        db.session.add(new_fav)
        db.session.commit()

    return api_response(data={"isFavorite": True}, message="Added")
