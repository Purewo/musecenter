"""Library playback facade. Share playback keeps its separate signed grant path."""
from app.services.storage_engine import StorageEngine  # compatibility for adapter callers
from app.services.song_share_media import stream_library_file
from app.services.song_share_service import ShareError
from app.utils.common import api_response


def stream_file(track_id, range_header=None, mode='proxy'):
    """Reuse the guarded stream implementation for all library playback modes."""
    try:
        return stream_library_file(track_id, range_header, mode=mode)
    except ShareError as error:
        return api_response(code=error.code, message=error.message, http_status=error.status)
