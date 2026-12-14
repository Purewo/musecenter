"""All ranking/aggregation is SQL; counts are account-scoped, never history length."""
from flask import g
from sqlalchemy import case, func, or_, literal, union
from app.extensions import db
from app.models.media import MediaFile
from app.models.play_count import SongPlayCount
from app.services.artist_names import artist_members


def patterns(word):
    escaped = word.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    return escaped + '%', '%' + escaped + '%'


def relevance(columns, word):
    prefix, contains = patterns(word)
    return case((or_(*(func.lower(c) == word.lower() for c in columns)), 3),
                (or_(*(c.ilike(prefix, escape='\\') for c in columns)), 2),
                (or_(*(c.ilike(contains, escape='\\') for c in columns)), 1), else_=0)


def counts():
    actor = getattr(g, 'user', {})
    uid = actor.get('id') if not actor.get('is_anonymous', True) else None
    return db.session.query(SongPlayCount.song_id, SongPlayCount.play_count).filter(
        SongPlayCount.user_id == uid).subquery()


def songs(word):
    frequency = counts()
    rank = relevance([MediaFile.title, MediaFile.artist, MediaFile.album, MediaFile.file_name], word)
    plays = func.coalesce(frequency.c.play_count, 0)
    return MediaFile.query.outerjoin(frequency, frequency.c.song_id == MediaFile.id).filter(rank > 0).order_by(
        rank.desc(), plays.desc(), MediaFile.id.asc())


def artist_results(word):
    members = artist_members()
    frequency = counts()
    rank = relevance([members.c.identity], word.casefold())
    return db.session.query(func.min(members.c.name).label('name'),
        func.count().label('song_count'), func.max(MediaFile.effective_cover_id).label('cover_id')).select_from(
        members).join(MediaFile, MediaFile.id == members.c.song_id).outerjoin(
        frequency, frequency.c.song_id == members.c.song_id).filter(rank > 0).group_by(members.c.identity).order_by(
        func.max(rank).desc(), func.sum(func.coalesce(frequency.c.play_count, 0)).desc(), members.c.identity.asc())


def artist_song_ids(name):
    members = artist_members()
    return db.session.query(members.c.song_id).filter(members.c.identity == name.casefold())


def artist_songs(name):
    frequency = counts()
    return MediaFile.query.outerjoin(frequency, frequency.c.song_id == MediaFile.id).filter(
        MediaFile.id.in_(artist_song_ids(name))).order_by(
        func.coalesce(frequency.c.play_count, 0).desc(), MediaFile.id.asc())


def structured_suggest(word, limit=8):
    frequency = counts()
    title = func.coalesce(func.nullif(MediaFile.title, ''), MediaFile.file_name)
    rank = relevance([title], word)
    titles = db.session.query(literal('song').label('kind'), title.label('keyword'), MediaFile.id.label('song_id'), rank.label('rank')).filter(rank > 0)
    members = artist_members()
    artist_rank = relevance([members.c.identity], word.casefold())
    artists = db.session.query(literal('artist').label('kind'), members.c.name.label('keyword'), members.c.song_id, artist_rank.label('rank')).filter(artist_rank > 0)
    raw_candidates = union(titles, artists).subquery()
    candidates = db.session.query(raw_candidates.c.kind, func.min(raw_candidates.c.keyword).label('keyword'),
            func.muse_artist_key(raw_candidates.c.keyword).label('identity'), raw_candidates.c.song_id,
            func.max(raw_candidates.c.rank).label('rank')).group_by(
            raw_candidates.c.kind, func.muse_artist_key(raw_candidates.c.keyword), raw_candidates.c.song_id).subquery()
    query = db.session.query(candidates.c.kind, func.min(candidates.c.keyword).label('keyword'), func.max(candidates.c.rank).label('rank'),
            func.sum(func.coalesce(frequency.c.play_count, 0)).label('plays')).outerjoin(
            frequency, frequency.c.song_id == candidates.c.song_id).filter(
            candidates.c.keyword.isnot(None), candidates.c.keyword != '').group_by(candidates.c.kind, candidates.c.identity)
    rows = query.order_by(func.max(candidates.c.rank).desc(),
            func.sum(func.coalesce(frequency.c.play_count, 0)).desc(), candidates.c.identity.asc(), candidates.c.kind.asc()).limit(limit).all()
    return [dict(type=row.kind, label=row.keyword, key=row.kind + ':' + row.keyword.casefold(),
        target=({'kind': 'artist', 'q': row.keyword, 'artist': row.keyword} if row.kind == 'artist'
                else {'kind': 'search', 'q': row.keyword})) for row in rows]


def suggest(word, limit=8):
    return list(dict.fromkeys(item['label'] for item in structured_suggest(word, limit)))
