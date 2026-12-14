"""Deterministic collection artwork from existing effective song covers only."""

from app.models.media import MediaFile
from app.services.song_cover_service import cover_available


def collection_cover_id(query):
    """Choose the greatest available effective ID within the caller's query.

    Preserve the query's membership/visibility filters. Effective IDs retain
    manual/original precedence and exclude explicitly cleared songs. Only the
    existing asset DB and local cover cache are consulted; never scan storage.
    Ordering distinct IDs avoids dependence on track order or insertion order.
    """
    candidates = query.order_by(None).with_entities(
        MediaFile.effective_cover_id.label('collection_cover_id')
    ).filter(MediaFile.effective_cover_id.isnot(None)).distinct().order_by(
        MediaFile.effective_cover_id.desc()
    )
    for (cover_id,) in candidates:
        if cover_available(cover_id):
            return cover_id
    return None


def collection_cover_map(rows):
    """Batch asset availability once per page, retaining legacy local-cache support."""
    from sqlalchemy import or_
    from app.models.song_cover import SongCoverAsset
    from app.utils.cache import get_cover_absolute_path
    keys = {cover for _, cover in rows if cover}
    available = set()
    # Bound SQLite parameter count even for a very large page's cover candidates.
    ordered = sorted(keys)
    for offset in range(0, len(ordered), 400):
        chunk = ordered[offset:offset + 400]
        for asset_id, legacy_id in SongCoverAsset.query.with_entities(
                SongCoverAsset.id, SongCoverAsset.legacy_id).filter(or_(
                SongCoverAsset.id.in_(chunk), SongCoverAsset.legacy_id.in_(chunk))):
            available.update((asset_id, legacy_id))
    available.update(key for key in keys - available if get_cover_absolute_path(key))
    result = {}
    for group, cover in rows:
        if cover and cover in available and cover > result.get(group, ''):
            result[group] = cover
    return result
