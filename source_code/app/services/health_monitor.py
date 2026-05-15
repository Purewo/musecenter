"""Storage source health monitor — periodic heartbeat check."""

from datetime import datetime, timezone

from app.extensions import db
from app.models.storage import StorageSource
from app.services.storage_engine import StorageEngine


def check_all_sources(app):
    """Probe every storage source and update status/last_check_at/last_error."""
    with app.app_context():
        sources = StorageSource.query.all()
        for source in sources:
            try:
                adapter = StorageEngine.get_adapter(source.type, source.config)
                success, _latency, msg = adapter.connect()
                if success:
                    source.status = 'connected'
                    source.last_error = None
                else:
                    source.status = 'disconnected'
                    source.last_error = msg or 'connection failed'
            except Exception as e:
                source.status = 'disconnected'
                source.last_error = str(e)[:500]
            source.last_check_at = datetime.now(timezone.utc)

        db.session.commit()
