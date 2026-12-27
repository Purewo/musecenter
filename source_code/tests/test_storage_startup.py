"""Empty-source startup/scan checks; no storage credentials or listeners."""
import socket
import threading
from datetime import datetime, timedelta
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from flask_migrate import upgrade

from app import create_app, initialize_defaults
from app.api import library
from app.extensions import db
from app.models.scan_state import ScanState
from app.models.user import User
from app.services.health_monitor import check_all_sources
from app.services.storage_engine import StorageEngine
from app.utils.jwt import encode_token
from config import Config


@pytest.fixture
def empty_storage_app(tmp_path, monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail('empty-source check attempted external storage/network access')

    monkeypatch.setattr(socket.socket, 'connect', forbidden)
    monkeypatch.setattr(socket.socket, 'connect_ex', forbidden)
    monkeypatch.setattr(socket, 'getaddrinfo', forbidden)
    monkeypatch.setattr(StorageEngine, 'get_adapter', forbidden)

    class EmptyConfig(Config):
        TESTING = False  # Exercise the actual monitor-disabled startup branch.
        HEALTH_MONITOR_ENABLED = False
        AUTO_CREATE_SCHEMA = False
        RATELIMIT_ENABLED = False
        SECRET_KEY = 'empty-storage-test-only-key'
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'empty.db').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')
        WEBDAV_CONFIG = {}
        STORAGE_ENCRYPT_KEY = ''

    application = create_app(EmptyConfig)
    with application.app_context():
        upgrade()
        initialize_defaults()
        db.session.add_all([User(id='storage-admin', role='admin'), User(id='storage-check', role='user')])
        db.session.commit()
    yield application
    with application.app_context():
        db.session.remove()
        db.engine.dispose()


def admin_headers(application):
    # A synthetic JWT exists only in this isolated check, never in the preview DB.
    with application.app_context():
        return {'Authorization': 'Bearer ' + encode_token('storage-admin', 'admin')}


def capture_worker(monkeypatch):
    workers = []

    def make_thread(*args, **kwargs):
        worker = threading.Thread(*args, **kwargs)
        workers.append(worker)
        return worker

    monkeypatch.setattr(library, 'threading', SimpleNamespace(Thread=make_thread))
    return workers


def test_empty_scan_thread_finishes_and_reports_error(empty_storage_app, monkeypatch):
    application = empty_storage_app
    workers = capture_worker(monkeypatch)
    client = application.test_client()
    response = client.post('/api/library/actions/scan', json={}, headers=admin_headers(application))
    assert response.status_code == 200 and response.json['code'] == 20000
    assert len(workers) == 1
    workers[0].join(timeout=5)
    assert not workers[0].is_alive()
    state = client.get('/api/library/status').json['data']
    assert state['isScanning'] is False
    assert state['phase'] == 'error'
    assert state['processedCount'] == state['discoveredCount'] == 0
    assert state['errors'] == ['No valid storage sources found.']
    assert client.get('/api/ops/health/summary').json['data']['scan'] == state
    stop = client.post('/api/library/actions/scan/stop', headers=admin_headers(application))
    assert stop.status_code == 400 and stop.json['code'] == 40001


def test_stop_before_worker_starts_is_preserved(empty_storage_app, monkeypatch):
    application = empty_storage_app
    worker = Mock()
    factory = Mock(return_value=worker)
    monkeypatch.setattr(library, 'threading', SimpleNamespace(Thread=factory))
    client = application.test_client()
    headers = admin_headers(application)
    assert client.post('/api/library/actions/scan', json={}, headers=headers).status_code == 200
    assert client.post('/api/library/actions/scan/stop', headers=headers).status_code == 200
    library.scanner_task(**factory.call_args.kwargs['kwargs'])
    state = client.get('/api/library/status').json['data']
    assert not state['isScanning'] and state['stopRequested']
    assert state['phase'] == 'done' and state['errors'] == []


def test_thread_start_failure_releases_claim(empty_storage_app, monkeypatch):
    application = empty_storage_app
    worker = Mock()
    worker.start.side_effect = RuntimeError('synthetic thread start failure')
    monkeypatch.setattr(library, 'threading', SimpleNamespace(Thread=Mock(return_value=worker)))
    response = application.test_client().post(
        '/api/library/actions/scan', json={}, headers=admin_headers(application))
    assert response.status_code == 500 and response.json['code'] == 50000
    with application.app_context():
        state = library._scan_state_dict()
        assert not state['isScanning'] and state['phase'] == 'error'
        assert library._claim_scan()  # A failed launch must not block the next scan for 30 minutes.
        library._update_scan_state(isScanning=False)


def test_fresh_claim_survives_reopen_and_stale_claim_can_restart(empty_storage_app):
    application = empty_storage_app
    with application.app_context():
        assert library._claim_scan()
        initialize_defaults()
        assert library._scan_state_dict()['isScanning']
        db.session.remove()
        db.engine.dispose()
    with application.app_context():
        assert library._scan_state_dict()['isScanning']
        assert not library._claim_scan()
        row = db.session.get(ScanState, 1)
        row.last_updated_at = datetime.utcnow() - timedelta(minutes=31)
        db.session.commit()
        assert library._claim_scan()
    library.scanner_task(application)
    assert not application.test_client().get('/api/library/status').json['data']['isScanning']


@pytest.mark.parametrize('headers,expected,code', [({}, 401, 41001), ('user', 403, 41003)])
def test_scan_requires_admin(empty_storage_app, headers, expected, code):
    application = empty_storage_app
    if headers == 'user':
        with application.app_context():
            headers = {'Authorization': 'Bearer ' + encode_token('storage-check', 'user')}
    client = application.test_client()
    for path in ('/api/library/actions/scan', '/api/library/actions/scan/stop'):
        response = client.post(path, json={}, headers=headers)
        assert response.status_code == expected and response.json['code'] == code
    assert not client.get('/api/library/status').json['data']['isScanning']


def test_empty_startup_and_missing_playback(empty_storage_app):
    application = empty_storage_app
    assert not application.testing
    assert 'health_scheduler' not in application.extensions
    check_all_sources(application)  # A bounded empty health check cannot create an adapter.
    client = application.test_client()
    assert client.get('/api/storage/sources').json['data'] == []
    songs = client.get('/api/library/songs').json['data']
    assert songs['list'] == [] and songs['pagination']['total'] == 0
    assert client.get('/api/health').status_code == 200
    assert client.get('/api/player/stream').status_code == 400
    for mode in ('proxy', 'redirect'):
        response = client.get('/api/player/stream?id=999999&mode=' + mode, headers={'Range': 'bytes=0-3'})
        assert response.status_code == 404
        assert response.json['code'] == 40401 and response.json['data'] is None
    detail = client.get('/api/library/songs/999999')
    assert detail.status_code == 404 and detail.json['code'] == 40002
