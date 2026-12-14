"""Storage source health monitor — periodic heartbeat check."""

from datetime import datetime, timezone
import logging

from app.extensions import db
from app.models.storage import StorageSource
from app.services.storage_engine import StorageEngine

logger = logging.getLogger(__name__)
_PENDING_HEALTH_FAILURE = 'health_pending:'
_MANUALLY_DISABLED_STATUSES = {'offline', 'disabled', 'manually_disabled'}


def _is_manually_disabled(source, config):
    """Honor explicit off states; health polling must never enable them."""
    return (
        source.status in _MANUALLY_DISABLED_STATUSES
        or config.get('enabled') is False
        or config.get('disabled') is True
    )


def check_all_sources(app):
    """Probe every storage source and update status/last_check_at/last_error."""
    with app.app_context():
        sources = StorageSource.query.all()
        for source in sources:
            previous_status = source.status
            config = source.config
            if _is_manually_disabled(source, config):
                if source.status not in _MANUALLY_DISABLED_STATUSES:
                    source.status = 'offline'
                    source.last_error = 'Manually disabled'
                logger.info(
                    'storage_health_check source_id=%s source_type=%s outcome=skipped '
                    'reason=manual_disable status=%s',
                    source.id, source.type, source.status,
                )
                continue

            retryable = False
            error_kind = None
            consecutive_failures = 0
            try:
                adapter = StorageEngine.get_adapter(source.type, config)
                checker = getattr(adapter, 'check_health', None)
                if source.type.lower() == 'webdav' and callable(checker):
                    probe_result = checker()
                    if len(probe_result) == 4:
                        success, _latency, msg, details = probe_result
                    else:
                        success, _latency, msg = probe_result
                        details = {}
                    retryable = bool(details.get('retryable'))
                    error_kind = details.get('error_kind')
                else:
                    success, _latency, msg = adapter.connect()
                    details = {}
                if success:
                    source.status = 'connected'
                    source.last_error = None
                else:
                    error_kind = error_kind or (str(msg).split(':', 1)[0] if msg else 'connection failed')
                    pending = (
                        isinstance(source.last_error, str)
                        and source.last_error.startswith(_PENDING_HEALTH_FAILURE)
                    )
                    if source.type.lower() == 'webdav' and retryable and source.status == 'connected' and not pending:
                        # One failed scheduled probe is shared per source in the
                        # existing DB row; the second consecutive failed cycle
                        # closes the playback gate. This survives worker changes.
                        source.status = 'connected'
                        source.last_error = f'{_PENDING_HEALTH_FAILURE}{error_kind}'[:512]
                        consecutive_failures = 1
                    else:
                        source.status = 'disconnected'
                        source.last_error = f'Health check failed: {error_kind}'[:512]
                        consecutive_failures = 2 if pending else 1
            except Exception as e:
                source.status = 'disconnected'
                error_kind = type(e).__name__
                source.last_error = f'Health check failed: {error_kind}'[:512]
                consecutive_failures = 1
            source.last_check_at = datetime.now(timezone.utc)
            logger.info(
                'storage_health_check source_id=%s source_type=%s outcome=%s '
                'previous_status=%s status=%s consecutive_failures=%d retryable=%s error_kind=%s',
                source.id, source.type,
                'connected' if source.status == 'connected' and source.last_error is None else 'failed',
                previous_status, source.status, consecutive_failures, retryable, error_kind or 'none',
            )

        db.session.commit()
