"""Isolated managed-preview WSGI entry point (no private config or storage)."""
import os
import secrets
from pathlib import Path

# Set before importing Config; local overrides must never be imported here.
os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'

from config import Config
from app import create_app
from app.services.database_bootstrap import upgrade_and_seed

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / 'cache' / 'preview'
RUNTIME.mkdir(parents=True, exist_ok=True)


def _preview_secret():
    configured = os.environ.get('MUSECENTER_PREVIEW_SECRET')
    if configured:
        return configured
    key_file = RUNTIME / 'secret.key'
    try:
        with key_file.open('x', encoding='utf-8') as handle:
            handle.write(secrets.token_urlsafe(48))
    except FileExistsError:
        pass
    return key_file.read_text(encoding='utf-8')


class PreviewConfig(Config):
    SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (RUNTIME / 'preview.db').as_posix()
    CACHE_DIR = str(RUNTIME / 'cache')
    WEBDAV_CONFIG = {}
    STORAGE_ENCRYPT_KEY = ''
    HEALTH_MONITOR_ENABLED = False
    AUTO_CREATE_SCHEMA = False
    SECRET_KEY = _preview_secret()


app = create_app(PreviewConfig)
with app.app_context():
    upgrade_and_seed()

# The controlled runner serves ASGI; keep app available for existing WSGI checks.
from app.utils.share_artwork_asgi import ShareArtworkASGI

asgi_app = ShareArtworkASGI(app)
