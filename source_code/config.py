import os

basedir = os.path.abspath(os.path.dirname(__file__))
isolated = os.environ.get('MUSECENTER_IGNORE_LOCAL_CONFIG') == '1'


class Config:
    SECRET_KEY = (None if isolated else os.environ.get('SECRET_KEY')) or os.urandom(32).hex()
    JSON_AS_ASCII = False

    SQLALCHEMY_DATABASE_URI = (None if isolated else os.environ.get('DATABASE_URL')) or \
                              'sqlite:///' + os.path.join(basedir, 'app.db')
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    MAX_CONTENT_LENGTH = None  # no hard upload limit for admin; frontend handles soft limit
    UPLOAD_SOFT_LIMIT_MB = 300  # frontend shows confirmation when file exceeds this
    # Shared validated JPEG/PNG limits for playlist and song-cover uploads.
    PLAYLIST_COVER_MAX_BYTES = 10 * 1024 * 1024
    PLAYLIST_COVER_MAX_PIXELS = 25_000_000

    RATELIMIT_ENABLED = True
    AUTO_CREATE_SCHEMA = True
    HEALTH_MONITOR_ENABLED = os.environ.get('MUSECENTER_HEALTH_MONITOR', '1') == '1'
    CACHE_DIR = os.environ.get('MUSECENTER_CACHE_DIR') or os.path.join(basedir, 'cache')
    CORS_ORIGINS = [v.strip() for v in os.environ.get('MUSECENTER_CORS_ORIGINS', '').split(',') if v.strip()]
    HEALTH_CHECK_INTERVAL_SECONDS = 300

    WEBDAV_CONFIG = {} if isolated else {
        'baseUrl': os.environ.get('WEBDAV_URL') or 'http://your-server/dav/music/',
        'username': os.environ.get('WEBDAV_USER') or 'your-username',
        'password': os.environ.get('WEBDAV_PASSWORD') or 'your-password'
    }

    STORAGE_ENCRYPT_KEY = (None if isolated else os.environ.get('STORAGE_ENCRYPT_KEY')) or ''
    # Empty means external avatar URLs are omitted; no remote avatar requests occur.
    SONG_SHARE_PUBLIC_AVATAR_ORIGINS = [v.strip() for v in os.environ.get('MUSECENTER_PUBLIC_AVATAR_ORIGINS', '').split(',') if v.strip()]

    # Optional provider endpoint and session are set by the server operator.
    KUGOU_API_BASE_URL = '' if isolated else os.environ.get('KUGOU_API_BASE_URL', '')
    KUGOU_OWNER_USER_ID = '' if isolated else os.environ.get('KUGOU_OWNER_USER_ID', '')
    KUGOU_SIGNING_SECRET = '' if isolated else os.environ.get('KUGOU_SIGNING_SECRET')
    KUGOU_COOKIES_FILE = '' if isolated else os.environ.get('KUGOU_COOKIES_FILE', '')
    KUGOU_DEFAULT_TARGET_PATH = (None if isolated else os.environ.get('KUGOU_DEFAULT_TARGET_PATH')) or '/'
    KUGOU_ALLOW_TRANSFER = not isolated and os.environ.get('KUGOU_ALLOW_TRANSFER') == '1'
    KUGOU_MEDIA_ORIGINS = [] if isolated else [
        origin.strip() for origin in os.environ.get('KUGOU_MEDIA_ORIGINS', '').split(',')
        if origin.strip()
    ]

    # Load local overrides (config_local.py is gitignored, never commit it)
    try:
        if os.environ.get('MUSECENTER_IGNORE_LOCAL_CONFIG') == '1':
            raise ImportError('Local overrides disabled for isolated startup')
        from config_local import LOCAL_OVERRIDES  # type: ignore
        SECRET_KEY = LOCAL_OVERRIDES.get('SECRET_KEY', SECRET_KEY)
        STORAGE_ENCRYPT_KEY = LOCAL_OVERRIDES.get('STORAGE_ENCRYPT_KEY', STORAGE_ENCRYPT_KEY)
        WEBDAV_CONFIG = LOCAL_OVERRIDES.get('WEBDAV_CONFIG', WEBDAV_CONFIG)
        SQLALCHEMY_DATABASE_URI = LOCAL_OVERRIDES.get('SQLALCHEMY_DATABASE_URI', SQLALCHEMY_DATABASE_URI)
    except ImportError:
        pass
