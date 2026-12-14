"""Per-database, host-local health scheduling with crash-released OS locks.

The lock file must never be unlinked while any worker may be running. It is
adjacent to SQLite by default, so all workers for that database share it.
"""
import atexit
import json
import os
from pathlib import Path
import time
import uuid
from contextlib import contextmanager

from app.extensions import db
from app.services.health_monitor import check_all_sources


@contextmanager
def exclusive_file(path):
    # A permanent byte at offset zero is locked; metadata starts at offset one.
    fd = os.open(path, os.O_RDWR | os.O_CREAT, 0o600)
    stream = os.fdopen(fd, 'r+b', buffering=0)
    locked = False
    try:
        if os.name == 'nt':
            import msvcrt
            stream.seek(0)
            try:
                msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                locked = True
            except OSError:
                pass
        else:
            import fcntl
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                locked = True
            except BlockingIOError:
                pass
        yield stream if locked else None
    finally:
        if locked:
            if os.name == 'nt':
                stream.seek(0)
                msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(fd, fcntl.LOCK_UN)
        stream.close()


def run_guarded(path, interval, probe, clock=time.time):
    """Return True only for the worker that probes. Lock spans the whole probe.

    Persist next_due before IO: crash recovery retries at the next interval.
    There is no expiring lease that could allow overlapping slow probes.
    """
    with exclusive_file(path) as stream:
        if stream is None:
            return False
        stream.seek(1)
        try:
            state = json.loads(stream.read() or b'{}')
        except (ValueError, UnicodeError):
            state = {}  # interrupted metadata write; OS lock still excludes peers
        now = clock()
        if float(state.get('next_due', 0)) > now:
            return False
        state = dict(owner=f'{os.getpid()}:{uuid.uuid4().hex}', started_at=now,
                     next_due=now + interval, released_at=None)

        def persist():
            stream.seek(0)
            stream.write(b'\0' + json.dumps(state).encode('utf-8'))
            stream.truncate()
            os.fsync(stream.fileno())

        persist()
        try:
            probe()
        finally:
            state['released_at'] = clock()
            state['owner'] = None
            persist()
        return True


def _lock_path(app):
    configured = app.config.get('HEALTH_MONITOR_LOCK_PATH')
    if configured:
        return Path(configured).resolve()
    with app.app_context():
        url = db.engine.url
        if url.get_backend_name() != 'sqlite' or not url.database or url.database == ':memory:':
            raise RuntimeError('Health monitor requires file SQLite or HEALTH_MONITOR_LOCK_PATH')
        return Path(str(Path(url.database).resolve()) + '.health-monitor.lock')


def start_health_scheduler(app, scheduler_factory=None):
    """Idempotent per app; multiple processes contend at each scheduled tick."""
    if app.config.get('TESTING') or not app.config.get('HEALTH_MONITOR_ENABLED', True):
        return None
    if app.debug and os.environ.get('WERKZEUG_RUN_MAIN') != 'true':
        return None
    if 'health_scheduler' in app.extensions:
        return app.extensions['health_scheduler']
    if scheduler_factory is None:
        from apscheduler.schedulers.background import BackgroundScheduler
        scheduler_factory = BackgroundScheduler
    path = _lock_path(app)
    interval = float(app.config.get('HEALTH_CHECK_INTERVAL_SECONDS', 300))
    if interval <= 0:
        raise ValueError('HEALTH_CHECK_INTERVAL_SECONDS must be positive')
    pid = os.getpid()

    def tick():
        if os.getpid() == pid:  # inherited pre-fork scheduler is not a worker
            run_guarded(path, interval, lambda: check_all_sources(app))

    scheduler = scheduler_factory(daemon=True)
    scheduler.add_job(tick, 'interval', seconds=interval, max_instances=1, coalesce=True)
    scheduler.start()
    app.extensions['health_scheduler'] = scheduler
    atexit.register(stop_health_scheduler, app)
    return scheduler


def stop_health_scheduler(app):
    """Wait for in-flight probe before shutdown; request teardown must not call this."""
    scheduler = app.extensions.pop('health_scheduler', None)
    if scheduler is not None and scheduler.running:
        scheduler.shutdown(wait=True)
