import os

basedir = os.path.abspath(os.path.dirname(__file__))


class Config:
    SECRET_KEY = os.environ.get('SECRET_KEY') or 'change-me-in-production'
    JSON_AS_ASCII = False

    SQLALCHEMY_DATABASE_URI = os.environ.get('DATABASE_URL') or \
                              'sqlite:///' + os.path.join(basedir, 'app.db')
    SQLALCHEMY_TRACK_MODIFICATIONS = False

    MAX_CONTENT_LENGTH = None  # no hard upload limit for admin; frontend handles soft limit
    UPLOAD_SOFT_LIMIT_MB = 300  # frontend shows confirmation when file exceeds this

    RATELIMIT_ENABLED = True
    HEALTH_CHECK_INTERVAL_SECONDS = 300

    WEBDAV_CONFIG = {
        'baseUrl': os.environ.get('WEBDAV_URL') or 'http://your-server/dav/music/',
        'username': os.environ.get('WEBDAV_USER') or 'your-username',
        'password': os.environ.get('WEBDAV_PASSWORD') or 'your-password'
    }

    STORAGE_ENCRYPT_KEY = os.environ.get('STORAGE_ENCRYPT_KEY') or ''

    # Load local overrides (config_local.py is gitignored, never commit it)
    try:
        from config_local import LOCAL_OVERRIDES  # type: ignore
        SECRET_KEY = LOCAL_OVERRIDES.get('SECRET_KEY', SECRET_KEY)
        STORAGE_ENCRYPT_KEY = LOCAL_OVERRIDES.get('STORAGE_ENCRYPT_KEY', STORAGE_ENCRYPT_KEY)
        WEBDAV_CONFIG = LOCAL_OVERRIDES.get('WEBDAV_CONFIG', WEBDAV_CONFIG)
        SQLALCHEMY_DATABASE_URI = LOCAL_OVERRIDES.get('SQLALCHEMY_DATABASE_URI', SQLALCHEMY_DATABASE_URI)
    except ImportError:
        pass
