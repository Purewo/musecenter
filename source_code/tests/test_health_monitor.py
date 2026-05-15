"""Storage health monitor tests."""

from datetime import datetime, timezone
from unittest.mock import patch, MagicMock

import pytest

from app.extensions import db
from app.models.storage import StorageSource
from app.services.health_monitor import check_all_sources


@pytest.fixture
def storage_source(db):
    src = StorageSource(
        id='src-health-1',
        name='Test WebDAV',
        type='webdav',
        status='offline',
        config_json='{"url":"http://localhost","username":"u","password":"p"}',
    )
    db.session.add(src)
    db.session.commit()
    return src


def test_health_check_marks_connected(app, storage_source):
    mock_adapter = MagicMock()
    mock_adapter.connect.return_value = (True, 50, 'ok')

    with patch('app.services.health_monitor.StorageEngine.get_adapter', return_value=mock_adapter):
        check_all_sources(app)

    refreshed = db.session.get(StorageSource, 'src-health-1')
    assert refreshed.status == 'connected'
    assert refreshed.last_check_at is not None
    assert refreshed.last_error is None


def test_health_check_marks_disconnected(app, storage_source):
    mock_adapter = MagicMock()
    mock_adapter.connect.return_value = (False, 0, 'timeout')

    with patch('app.services.health_monitor.StorageEngine.get_adapter', return_value=mock_adapter):
        check_all_sources(app)

    refreshed = db.session.get(StorageSource, 'src-health-1')
    assert refreshed.status == 'disconnected'
    assert refreshed.last_check_at is not None
    assert refreshed.last_error == 'timeout'


def test_health_check_handles_exception(app, storage_source):
    with patch('app.services.health_monitor.StorageEngine.get_adapter', side_effect=RuntimeError('boom')):
        check_all_sources(app)

    refreshed = db.session.get(StorageSource, 'src-health-1')
    assert refreshed.status == 'disconnected'
    assert 'boom' in refreshed.last_error
