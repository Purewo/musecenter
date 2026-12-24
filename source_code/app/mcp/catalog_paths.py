"""Logical paths for MCP catalog lookups."""
import json
from urllib.parse import urlsplit

from sqlalchemy import and_, case, func

from app.models.media import MediaFile
from app.models.storage import StorageSource

INVALID_PATH = r'(^|/)\.{1,2}(/|$)|[\\%:\x00-\x1f]'
INVALID_WEBDAV_PATH = INVALID_PATH + r'|[?#]|//'


def webdav_prefix(config_json):
    # Read the scanner's configured authority without loading/decrypting credentials.
    try:
        config = json.loads(config_json)
        host = config.get('host') if isinstance(config, dict) else None
        if not isinstance(host, str) or not host or any(c.isspace() or ord(c) < 32 for c in host):
            return None
        if any(c in host for c in '/\\@%?#'):
            return None
        uri = f'webdav://{host}'
        parsed = urlsplit(uri)
        port = parsed.port
        if parsed.netloc == host and parsed.hostname and (port is None or port > 0):
            return uri
    except (ValueError, TypeError):
        return None
    return None


def catalog_path():
    """Project a safe logical path before scope, grouping, or pagination filters."""
    raw = MediaFile.file_path
    branches = []
    sources = StorageSource.query.with_entities(StorageSource.id, StorageSource.config_json).filter_by(type='webdav')
    for source_id, config_json in sources:
        prefix = webdav_prefix(config_json)
        if prefix is None:
            continue
        # The scanner stores "webdav://{host}/{logical-path}". Keep the delimiter
        # in the comparison so a different authority cannot share this prefix.
        start = prefix + '/'
        logical_path = func.substr(raw, len(prefix) + 1)
        branches.append((and_(MediaFile.source_id == source_id,
                              func.substr(raw, 1, len(start)) == start,
                              func.length(logical_path) > 1,
                              ~logical_path.regexp_match(INVALID_WEBDAV_PATH)), logical_path))

    # Plain paths still work, including legacy catalog rows without a source.
    # Neither a rejected WebDAV URI nor any other URI qualifies as a plain path.
    branches.append((~raw.regexp_match(INVALID_PATH), raw))
    return case(*branches)
