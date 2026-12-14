"""SQL grouping/paging and exact artist membership, using existing SQLite grammar."""
from sqlalchemy import func, distinct
from app.extensions import db
from app.models.media import MediaFile
from app.services.artist_names import artist_members


def album_groups():
    return db.session.query(MediaFile.album.label('name'),
        func.min(MediaFile.artist).label('artist'),
        func.count(distinct(MediaFile.title)).label('count')).filter(
        MediaFile.album.isnot(None), func.trim(MediaFile.album) != '',
        func.lower(MediaFile.album) != 'unknown album').group_by(MediaFile.album).having(
        func.count(distinct(MediaFile.title)) >= 1)


def artist_groups():
    members = artist_members()
    return db.session.query(members.c.identity.label('key'),
        func.min(members.c.name).label('name'), func.count().label('count')).group_by(members.c.identity)


def artist_tracks(name):
    members = artist_members()
    return MediaFile.query.filter(MediaFile.id.in_(db.session.query(members.c.song_id).filter(
        members.c.identity == name.strip().casefold())))


def page_groups(query, page, size, artist=False):
    groups = query.subquery()
    total = db.session.query(func.count()).select_from(groups).scalar()
    order = [groups.c.count.desc(), groups.c.key.asc()] if artist else [groups.c.count.desc(), groups.c.name.asc()]
    return total, db.session.query(groups).order_by(*order).offset((page - 1) * size).limit(size).all()
