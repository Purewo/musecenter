from flask import Blueprint, request
from sqlalchemy import func
from app.extensions import db
from app.models.media import MediaFile
from app.services.artist_names import artist_members
from app.services.collection_identity import collection_id, decode_collection_id
from app.services.collection_queries import album_groups, artist_groups, artist_tracks, page_groups
from app.services.collection_covers import collection_cover_id, collection_cover_map
from app.utils.common import api_response

bp = Blueprint('album', __name__, url_prefix='/api/albums')


def paging(default):
    try:
        page = int(request.args.get('page', 1))
        size = int(request.args.get('pageSize', default))
        if page < 1 or size < 1 or size > 200 or page > 2147483647:
            raise ValueError()
        return page, size
    except ValueError:
        return None


def info(kind, name, count, cover, artist):
    return dict(id=name, collectionId=collection_id(kind, name), collectionType=kind,
                title=name, artist=artist, songCount=count,
                coverUrl=f'/api/library/covers/{cover}' if cover else None)


def listing(artist=False):
    params = paging(10 if artist else 20)
    if params is None:
        return api_response(code=40001, message='Invalid pagination', http_status=400)
    page, size = params
    total, rows = page_groups(artist_groups() if artist else album_groups(), page, size, artist)
    if artist:
        members = artist_members()
        candidates = db.session.query(members.c.identity, MediaFile.effective_cover_id).join(
            MediaFile, MediaFile.id == members.c.song_id).filter(members.c.identity.in_([r.key for r in rows]))
    else:
        candidates = db.session.query(MediaFile.album, MediaFile.effective_cover_id).filter(
            MediaFile.album.in_([r.name for r in rows]))
    covers = collection_cover_map(candidates.distinct().all()) if rows else {}
    items = [info('artist' if artist else 'album', r.name, r.count,
                  covers.get(r.key if artist else r.name), f'{r.count} Songs' if artist else r.artist) for r in rows]
    pages = (total + size - 1) // size
    return api_response(data=dict(list=items, pagination=dict(page=page, pageSize=size,
                        total=total, totalPages=pages, hasNextPage=page < pages)))


@bp.route('/', methods=['GET'], strict_slashes=False)
def get_all_albums():
    return listing()


@bp.route('/featured', methods=['GET'], strict_slashes=False)
def get_featured_albums():
    return listing(True)


def details(kind, name):
    query = artist_tracks(name) if kind == 'artist' else MediaFile.query.filter(MediaFile.album == name)
    order = MediaFile.title if kind == 'artist' else MediaFile.track_number
    tracks = query.order_by(order.asc(), MediaFile.id.asc()).all()
    if not tracks:
        return api_response(code=404, message='Collection not found')
    # Artist display spelling follows the same deterministic aggregate as the list.
    if kind == 'artist':
        members = artist_members()
        name = db.session.query(func.min(members.c.name)).filter(members.c.identity == name.strip().casefold()).scalar()
    result = info(kind, name, len(tracks), collection_cover_id(query), tracks[0].artist)
    result['description'] = f'Collection of {len(tracks)} tracks'
    return api_response(data=dict(info=result, tracks=[t.to_dict() for t in tracks]))


@bp.route('/by-id/<string:token>', methods=['GET'], strict_slashes=False)
def get_collection_details(token):
    try:
        kind, name = decode_collection_id(token)
    except ValueError:
        return api_response(code=40001, message='Invalid collectionId', http_status=400)
    return details(kind, name)


@bp.route('/<path:id>', methods=['GET'], strict_slashes=False)
def get_album_details(id):
    artist = artist_tracks(id).first() is not None
    album = MediaFile.query.filter(MediaFile.album == id).first() is not None
    if artist and album:
        return api_response(code=40901, message='Ambiguous collection; use collectionId', http_status=409,
            data=dict(candidates=[dict(collectionType=k, collectionId=collection_id(k, id)) for k in ('artist', 'album')]))
    return details('artist' if artist else 'album', id)
