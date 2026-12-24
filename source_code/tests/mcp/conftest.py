"""Standalone module fixtures: use --confcutdir=tests/mcp, never live config."""
import os
import sys
from pathlib import Path
os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import pytest
from app import create_app
from app.extensions import db
from app.models.user import User
from app.models.storage import StorageSource
from app.models.media import MediaFile
from app.utils.jwt import encode_token
from config import Config


@pytest.fixture
def app(tmp_path):
    key_file = tmp_path / 'synthetic-token.key'
    key_file.write_bytes(os.urandom(32))
    class TestConfig(Config):
        MCP_TOKEN_KEY_FILE = str(key_file)
        TESTING = True
        SECRET_KEY = JWT_SECRET_KEY = 'isolated-mcp-test-only'
        SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
        HEALTH_MONITOR_ENABLED = False
        AUTO_CREATE_SCHEMA = False
        RATELIMIT_ENABLED = False
        WEBDAV_CONFIG = {}
        CACHE_DIR = str(tmp_path / 'cache')
    application = create_app(TestConfig)
    with application.app_context():
        db.create_all()
        db.session.add_all([User(id='admin', role='admin', is_active=True),
                            User(id='other', role='user', is_active=True),
                            StorageSource(id='mock', name='mock', type='local', config_json='{}'),
                            StorageSource(id='hidden', name='hidden', type='local', config_json='{}'),
                            MediaFile(id=1, source_id='mock', file_path='/music/a.mp3', file_name='a.mp3', title='Alpha'),
                            MediaFile(id=2, source_id='mock', file_path='/musical/b.flac', file_name='b.flac', title='Beta'),
                            MediaFile(id=3, source_id='hidden', file_path='/music/c.mp3', file_name='c.mp3', title='Gamma')])
        db.session.commit()
        yield application
        db.session.remove()
        db.drop_all()


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def owner(app):
    return {'Authorization': 'Bearer ' + encode_token('admin', 'admin')}


@pytest.fixture
def other(app):
    return {'Authorization': 'Bearer ' + encode_token('other', 'admin')}
