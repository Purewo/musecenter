"""Lightweight model factories for tests.

These avoid pulling in factory_boy as a dependency. Each helper inserts a row
and commits, returning the ORM instance.
"""

from __future__ import annotations

from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource


def make_storage_source(
    *,
    id: str = 'src-1',
    name: str = 'Test Source',
    type: str = 'webdav',
    status: str = 'connected',
    config: dict | None = None,
) -> StorageSource:
    src = StorageSource(id=id, name=name, type=type, status=status)
    src.config = config or {
        'host': 'example.com',
        'port': 80,
        'secure': False,
        'username': 'u',
        'password': 'p',
        'root': '/',
        'path': '/',
    }
    db.session.add(src)
    db.session.commit()
    return src


def make_media(
    *,
    source_id: str = 'src-1',
    file_path: str = '/music/test-song.mp3',
    file_name: str = 'test-song.mp3',
    title: str = 'Test Song',
    artist: str = 'Test Artist',
    album: str = 'Test Album',
    **extra,
) -> MediaFile:
    media = MediaFile(
        source_id=source_id,
        file_path=file_path,
        file_name=file_name,
        title=title,
        artist=artist,
        album=album,
        **extra,
    )
    db.session.add(media)
    db.session.commit()
    return media
