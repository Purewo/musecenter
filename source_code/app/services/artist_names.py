"""Conservative flat-tag artist grammar shared by browsing and SQL search.

Explicit list punctuation and spaced collaboration markers separate artists.
Unspaced slash/ampersand stay intact (AC/DC, Simon&Garfunkel). No whitespace,
hyphen, dot, plus, Chinese conjunction or arbitrary substring splitting.
"""
import json
import re
import sqlite3
from sqlalchemy import event, func, true
from sqlalchemy.engine import Engine
from app.extensions import db
from app.models.media import MediaFile

SEPARATOR = re.compile(r'[;,、，；]|\s+[/&]\s+|\s+(?:feat\.?|ft\.?|with)\s+', re.I)


def split_artists(value):
    result = {}
    for part in SEPARATOR.split(value or ''):
        name = part.strip()
        key = name.casefold()
        if name and key != 'unknown artist':
            result.setdefault(key, name)
    return list(result.values())


@event.listens_for(Engine, 'connect')
def register_artist_tokens(connection, record):
    if isinstance(connection, sqlite3.Connection):
        connection.create_function('muse_artist_key', 1, lambda value: (value or '').casefold(), deterministic=True)
        connection.create_function('muse_artist_tokens', 1,
            lambda value: json.dumps(split_artists(value), ensure_ascii=False), deterministic=True)


def artist_members():
    # SQLite JSON table function expands only server-side. Group by song/name
    # before aggregating frequency so repeated collaboration credits count once.
    tokens = func.json_each(func.muse_artist_tokens(MediaFile.artist)).table_valued('key', 'value')
    return db.session.query(MediaFile.id.label('song_id'),
        func.min(tokens.c.value).label('name'), func.muse_artist_key(tokens.c.value).label('identity')).select_from(
        MediaFile).join(tokens, true()).group_by(MediaFile.id, func.muse_artist_key(tokens.c.value)).subquery()
