"""Decode playlist image uploads before using the existing cover cache."""
import io
import warnings

from flask import current_app
from PIL import Image, UnidentifiedImageError
from werkzeug.datastructures import FileStorage
from werkzeug.exceptions import RequestEntityTooLarge


def validate_cover_upload(upload):
    if not upload or not upload.filename:
        raise ValueError('cover file required')
    # Keep the existing song-upload JPG/PNG declaration rules.
    if (upload.mimetype not in {'image/jpeg', 'image/png'}
            and not upload.filename.lower().endswith(('.jpg', '.jpeg', '.png'))):
        raise ValueError('cover file must be jpg or png')
    limit = current_app.config['PLAYLIST_COVER_MAX_BYTES']
    raw = upload.read(limit + 1)
    if len(raw) > limit:
        raise RequestEntityTooLarge('cover exceeds playlist image byte limit')
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as image:
                image_format = image.format
                if image_format not in {'JPEG', 'PNG'}:
                    raise ValueError('cover content must be JPEG or PNG')
                if image.width * image.height > current_app.config['PLAYLIST_COVER_MAX_PIXELS']:
                    raise ValueError('cover exceeds playlist image pixel limit')
                image.verify()
            # verify alone does not fully decode JPEG data.
            with Image.open(io.BytesIO(raw)) as image:
                image.load()
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError,
            Image.DecompressionBombWarning) as exc:
        raise ValueError('invalid or damaged cover image') from exc
    ext, mime = ('png', 'image/png') if image_format == 'PNG' else ('jpg', 'image/jpeg')
    # Save with the decoded type, never a forged filename/MIME type.
    return FileStorage(stream=io.BytesIO(raw), filename=f'cover.{ext}', content_type=mime)
