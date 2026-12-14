"""Storage health monitor tests."""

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
        status='connected',
        config_json='{"url":"http://localhost","username":"u","password":"p"}',
    )
    db.session.add(src)
    db.session.commit()
    return src


def test_health_check_marks_connected(app, storage_source):
    mock_adapter = MagicMock(spec=['connect'])
    mock_adapter.connect.return_value = (True, 50, 'ok')

    with patch('app.services.health_monitor.StorageEngine.get_adapter', return_value=mock_adapter):
        check_all_sources(app)

    refreshed = db.session.get(StorageSource, 'src-health-1')
    assert refreshed.status == 'connected'
    assert refreshed.last_check_at is not None
    assert refreshed.last_error is None


def test_health_check_marks_disconnected(app, storage_source):
    mock_adapter = MagicMock(spec=['connect'])
    mock_adapter.connect.return_value = (False, 0, 'timeout')

    with patch('app.services.health_monitor.StorageEngine.get_adapter', return_value=mock_adapter):
        check_all_sources(app)

    refreshed = db.session.get(StorageSource, 'src-health-1')
    assert refreshed.status == 'disconnected'
    assert refreshed.last_check_at is not None
    assert refreshed.last_error == 'Health check failed: timeout'


def test_health_check_handles_exception(app, storage_source):
    with patch('app.services.health_monitor.StorageEngine.get_adapter', side_effect=RuntimeError('boom')):
        check_all_sources(app)

    refreshed = db.session.get(StorageSource, 'src-health-1')
    assert refreshed.status == 'disconnected'
    assert refreshed.last_error == 'Health check failed: RuntimeError'


def test_manual_offline_source_is_not_reenabled_by_health_success(app, storage_source):
    storage_source.status = 'offline'
    db.session.commit()
    mock_adapter = MagicMock(spec=['connect'])
    mock_adapter.connect.return_value = (True, 1, 'ok')

    with patch('app.services.health_monitor.StorageEngine.get_adapter', return_value=mock_adapter):
        check_all_sources(app)

    refreshed = db.session.get(StorageSource, 'src-health-1')
    assert refreshed.status == 'offline'
    assert refreshed.last_check_at is None
    mock_adapter.connect.assert_not_called()


def test_explicit_config_disable_closes_gate_without_probing(app, storage_source):
    storage_source.config = {'host': 'fixture.example', 'disabled': True}
    db.session.commit()
    mock_adapter = MagicMock(spec=['connect'])

    with patch('app.services.health_monitor.StorageEngine.get_adapter', return_value=mock_adapter):
        check_all_sources(app)

    refreshed = db.session.get(StorageSource, 'src-health-1')
    assert refreshed.status == 'offline'
    assert refreshed.last_error == 'Manually disabled'
    assert refreshed.last_check_at is None
    mock_adapter.connect.assert_not_called()


def test_transient_webdav_failures_are_per_source_and_persisted(app, db):
    first = StorageSource(
        id='src-transient', name='Transient', type='webdav', status='connected',
        config_json='{"host":"one.example"}',
    )
    second = StorageSource(
        id='src-auth-failure', name='Auth failure', type='webdav', status='connected',
        config_json='{"host":"two.example"}',
    )
    disabled = StorageSource(
        id='src-disabled', name='Disabled', type='webdav', status='offline',
        config_json='{"host":"three.example"}',
    )
    db.session.add_all([first, second, disabled])
    db.session.commit()

    def adapter_for(_source_type, config):
        result = MagicMock(spec=['check_health'])
        if config['host'] == 'one.example':
            result.check_health.return_value = (
                False, 1, 'RemoteDisconnected',
                {'attempts': 2, 'retryable': True, 'error_kind': 'RemoteDisconnected'},
            )
        else:
            result.check_health.return_value = (
                False, 1, 'HTTP_401',
                {'attempts': 1, 'retryable': False, 'error_kind': 'HTTP_401'},
            )
        return result

    with patch('app.services.health_monitor.StorageEngine.get_adapter', side_effect=adapter_for):
        check_all_sources(app)

    refreshed_first = db.session.get(StorageSource, first.id)
    refreshed_second = db.session.get(StorageSource, second.id)
    refreshed_disabled = db.session.get(StorageSource, disabled.id)
    assert refreshed_first.status == 'connected'
    assert refreshed_first.last_error == 'health_pending:RemoteDisconnected'
    assert refreshed_second.status == 'disconnected'
    assert refreshed_second.last_error == 'Health check failed: HTTP_401'
    assert refreshed_disabled.status == 'offline'
    assert refreshed_disabled.last_check_at is None


def test_invalid_webdav_response_persists_only_sanitized_error_kind(app, storage_source):
    mock_adapter = MagicMock(spec=['check_health'])
    mock_adapter.check_health.return_value = (
        False, 1, '_InvalidWebDAVResponse',
        {'attempts': 1, 'retryable': False, 'error_kind': '_InvalidWebDAVResponse'},
    )

    with patch('app.services.health_monitor.StorageEngine.get_adapter', return_value=mock_adapter):
        check_all_sources(app)

    refreshed = db.session.get(StorageSource, 'src-health-1')
    assert refreshed.status == 'disconnected'
    assert refreshed.last_error == 'Health check failed: _InvalidWebDAVResponse'
    assert 'SYNTHETIC_SENSITIVE_BODY' not in refreshed.last_error
