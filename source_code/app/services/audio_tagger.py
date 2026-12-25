"""Embed clean metadata tags and cover artwork into downloaded audio bytes via mutagen."""

import os
import tempfile

from mutagen.flac import FLAC, Picture
from mutagen.id3 import ID3, APIC, TALB, TCON, TDRC, TIT2, TPE1, TRCK, ID3NoHeaderError
from mutagen.mp4 import MP4, MP4Cover


def embed_audio_tags(
    file_data: bytes,
    ext: str,
    *,
    title: str | None = None,
    artist: str | None = None,
    album: str | None = None,
    year: str | None = None,
    genre: str | None = None,
    track_number: int | None = None,
    cover_bytes: bytes | None = None,
    cover_mime: str = "image/jpeg",
) -> bytes:
    """Write ID3 / Vorbis / MP4 tags + cover art to audio bytes before cloud upload.

    Returns original bytes safely if tagging fails for any unexpected container quirk.
    """
    ext_clean = (ext or "").lower().lstrip(".")
    if ext_clean not in ("flac", "mp3", "m4a"):
        return file_data

    tmp_path = None
    try:
        fd, tmp_path = tempfile.mkstemp(prefix="muse_tag_", suffix=f".{ext_clean}")
        with os.fdopen(fd, "wb") as handle:
            handle.write(file_data)

        if ext_clean == "flac":
            audio = FLAC(tmp_path)
            if title:
                audio["title"] = [title]
            if artist:
                audio["artist"] = [artist]
            if album:
                audio["album"] = [album]
            if year:
                audio["date"] = [str(year)]
            if genre:
                audio["genre"] = [genre]
            if track_number and track_number > 0:
                audio["tracknumber"] = [str(track_number)]
            if cover_bytes:
                pic = Picture()
                pic.type = 3  # Front cover
                pic.mime = cover_mime or "image/jpeg"
                pic.desc = "Cover"
                pic.data = cover_bytes
                audio.clear_pictures()
                audio.add_picture(pic)
            audio.save()

        elif ext_clean == "mp3":
            try:
                tags = ID3(tmp_path)
            except ID3NoHeaderError:
                tags = ID3()
            if title:
                tags.delall("TIT2")
                tags.add(TIT2(encoding=3, text=[title]))
            if artist:
                tags.delall("TPE1")
                tags.add(TPE1(encoding=3, text=[artist]))
            if album:
                tags.delall("TALB")
                tags.add(TALB(encoding=3, text=[album]))
            if year:
                tags.delall("TDRC")
                tags.add(TDRC(encoding=3, text=[str(year)]))
            if genre:
                tags.delall("TCON")
                tags.add(TCON(encoding=3, text=[genre]))
            if track_number and track_number > 0:
                tags.delall("TRCK")
                tags.add(TRCK(encoding=3, text=[str(track_number)]))
            if cover_bytes:
                tags.delall("APIC")
                tags.add(APIC(encoding=3, mime=cover_mime or "image/jpeg", type=3, desc="Cover", data=cover_bytes))
            tags.save(tmp_path, v2_version=3)

        elif ext_clean == "m4a":
            audio = MP4(tmp_path)
            if title:
                audio["\xa9nam"] = [title]
            if artist:
                audio["\xa9ART"] = [artist]
            if album:
                audio["\xa9alb"] = [album]
            if year:
                audio["\xa9day"] = [str(year)]
            if genre:
                audio["\xa9gen"] = [genre]
            if track_number and track_number > 0:
                audio["trkn"] = [(int(track_number), 0)]
            if cover_bytes:
                fmt = MP4Cover.FORMAT_PNG if "png" in (cover_mime or "").lower() else MP4Cover.FORMAT_JPEG
                audio["covr"] = [MP4Cover(cover_bytes, imageformat=fmt)]
            audio.save()

        with open(tmp_path, "rb") as handle:
            return handle.read()
    except Exception:
        return file_data
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass
