"""Isolated MCP upload fixtures: in-memory SQLite and a synthetic adapter only."""
import hashlib
import os
import sys
from datetime import datetime, timedelta
from pathlib import Path

os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import pytest

from app import create_app
from app.extensions import db
from app.models.agent import AgentToken
from app.models.storage import StorageSource
from app.models.user import User
from app.services import library_uploads
from app.services.storage_engine import StorageEngine
from config import Config


class FakeUploadAdapter:
    def __init__(self):
        self.files = {}
        self.write_count = 0

    def list_files(self, path):
        if path != '/incoming':
            raise FileNotFoundError(path)
        return [
            {'name': key.rsplit('/', 1)[-1], 'path': key, 'type': 'file', 'size': len(data)}
            for key, data in self.files.items() if key.rsplit('/', 1)[0] == path
        ]

    def canonical_path(self, path):
        return path

    def read_bytes(self, path, start=0, length=None):
        data = self.files.get(path)
        if data is None:
            return None
        if length is None:
            return data[start:]
        # WebDAV's byte-range helper treats its end argument as inclusive.
        return data[start:start + length + 1]

    def write_file(self, path, data):
        self.write_count += 1
        if path in self.files:
            return False, 'file already exists'
        self.files[path] = bytes(data)
        return True, 'ok'


@pytest.fixture
def app(tmp_path, monkeypatch):
    key_file = tmp_path / 'synthetic-token.key'
    key_file.write_bytes(os.urandom(32))

    class TestConfig(Config):
        MCP_TOKEN_KEY_FILE = str(key_file)
        TESTING = True
        SECRET_KEY = JWT_SECRET_KEY = 'isolated-mcp-upload-test-only'
        SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
        HEALTH_MONITOR_ENABLED = False
        AUTO_CREATE_SCHEMA = False
        RATELIMIT_ENABLED = False
        WEBDAV_CONFIG = {}
        CACHE_DIR = str(tmp_path / 'cache')

    adapter = FakeUploadAdapter()
    monkeypatch.setattr(StorageEngine, 'get_adapter', staticmethod(lambda *_args: adapter))
    monkeypatch.setattr(library_uploads, 'parse_audio_metadata', lambda *_args: {
        'mimeType': 'audio/mpeg', 'codec': 'mp3',
    })
    monkeypatch.setattr(library_uploads, 'remember_embedded', lambda *_args: None)
    application = create_app(TestConfig)
    application.extensions['mcp_upload_test_adapter'] = adapter
    with application.app_context():
        db.create_all()
        db.session.add_all([
            User(id='admin', role='admin', is_active=True),
            User(id='other', role='admin', is_active=True),
            StorageSource(id='mock', name='synthetic', type='webdav',
                          config_json='{}', status='connected'),
        ])
        db.session.add(AgentToken(
            id='token-owner', user_id='admin', name='upload test',
            digest=hashlib.sha256(b'mcpa_upload-test-owner').hexdigest(),
            permissions=['music.upload'], scopes=[{'source_id': 'mock', 'path': '/incoming'}],
            expires_at=datetime.utcnow() + timedelta(hours=1),
        ))
        db.session.add(AgentToken(
            id='token-other', user_id='other', name='other upload test',
            digest=hashlib.sha256(b'mcpa_upload-test-other').hexdigest(),
            permissions=['music.upload'], scopes=[{'source_id': 'mock', 'path': '/incoming'}],
            expires_at=datetime.utcnow() + timedelta(hours=1),
        ))
        db.session.commit()
        yield application
        db.session.remove()
        db.drop_all()


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def owner_headers():
    return {'Authorization': 'Bearer mcpa_upload-test-owner'}


@pytest.fixture
def other_headers():
    return {'Authorization': 'Bearer mcpa_upload-test-other'}
