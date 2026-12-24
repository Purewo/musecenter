"""Search stored catalog rows using the same normalization for query and metadata."""

from __future__ import annotations

import re

from opencc import OpenCC

from app.models.media import MediaFile


_TO_SIMPLIFIED = OpenCC('t2s')
_AUDIO_SUFFIX = re.compile(r'\.(?:mp3|flac|m4a|wav)$', re.IGNORECASE)
_PLACEHOLDER_ARTIST = re.compile(r'^(?:unknown|unkown) artist$', re.IGNORECASE)


def _normalize(text: str) -> str:
    return _TO_SIMPLIFIED.convert(text).casefold()


def _matches(needle: str, title: str | None, artist: str | None, filename: str | None) -> bool:
    filename = filename or ''
    title = title or ''
    if not title.strip():
        stem = _AUDIO_SUFFIX.sub('', filename)
        title = stem if stem.strip() else filename

    artist = artist or ''
    if _PLACEHOLDER_ARTIST.fullmatch(artist.strip()):
        artist = ''

    return any(needle in _normalize(text) for text in (title, artist, filename) if text)


def filter_and_page_library(query, value: str, page: int, page_size: int):
    """Count matches in scope while retaining only the requested page's IDs."""
    needle = _normalize(value)
    offset = (page - 1) * page_size
    stop = offset + page_size
    page_ids = []
    total = 0
    ordered = query.order_by(None).order_by(MediaFile.created_at.desc(), MediaFile.id.desc())
    columns = ordered.with_entities(MediaFile.id, MediaFile.title, MediaFile.artist, MediaFile.file_name)
    # A raw LIKE prefilter can drop mixed-script or Unicode case variants.
    for media_id, title, artist, filename in columns.yield_per(200):
        if not _matches(needle, title, artist, filename):
            continue
        if offset <= total < stop:
            page_ids.append(media_id)
        total += 1

    items = ordered.filter(MediaFile.id.in_(page_ids)).all() if page_ids else []
    return items, total
