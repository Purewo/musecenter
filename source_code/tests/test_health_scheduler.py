"""No sockets/storage: mocked scheduler plus real cross-process file locks."""
import json
import os
import subprocess
import sys
from unittest.mock import Mock

import pytest
from flask import Flask
from app.services.health_scheduler import (
    exclusive_file, run_guarded, start_health_scheduler, stop_health_scheduler,
)


def test_due_time_release_and_failure(tmp_path):
    path = tmp_path / 'health.lock'
    probe = Mock()
    assert run_guarded(path, 10, probe, lambda: 100)
    assert not run_guarded(path, 10, probe, lambda: 109)
    assert run_guarded(path, 10, probe, lambda: 110)
    assert probe.call_count == 2
    assert json.loads(path.read_bytes()[1:])['owner'] is None
    with pytest.raises(RuntimeError):
        run_guarded(path, 10, Mock(side_effect=RuntimeError('probe')), lambda: 120)
    assert run_guarded(path, 10, probe, lambda: 130)


def test_process_contention_crash_and_recovery(tmp_path):
    path = tmp_path / 'health.lock'
    # Child dies while holding the lock, after persisting its next due time.
    code = '''
import sys, time
from app.services.health_scheduler import run_guarded
def probe():
    print('READY', flush=True)
    time.sleep(30)
run_guarded(sys.argv[1], 10, probe, lambda: 100)
'''
    child = subprocess.Popen([sys.executable, '-c', code, str(path)],
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        # communicate with a timeout would wait for probe completion; use a small
        # reader thread and bounded join to avoid an unbounded readline.
        import threading
        lines = []
        reader = threading.Thread(target=lambda: lines.append(child.stdout.readline()), daemon=True)
        reader.start()
        reader.join(10)
        assert lines == ['READY\n']
        probe = Mock()
        assert not run_guarded(path, 10, probe, lambda: 200)
        probe.assert_not_called()
    finally:
        child.terminate()
        child.communicate(timeout=10)
    # Kernel released the dead owner's lock; persisted interval still applies.
    assert not run_guarded(path, 10, probe, lambda: 105)
    assert run_guarded(path, 10, probe, lambda: 110)


def test_two_processes_share_cooldown(tmp_path):
    path = tmp_path / 'health.lock'
    assert run_guarded(path, 10, lambda: None, lambda: 100)
    code = '''
import sys
from app.services.health_scheduler import run_guarded
print(run_guarded(sys.argv[1], 10, lambda: None, lambda: 105))
'''
    result = subprocess.run([sys.executable, '-c', code, str(path)], capture_output=True,
                            text=True, timeout=10, check=True)
    assert result.stdout.strip() == 'False'


def test_lifecycle_and_disabled_modes(tmp_path, monkeypatch):
    app = Flask(__name__)
    factory = Mock()
    app.config['TESTING'] = True
    assert start_health_scheduler(app, factory) is None
    app.config.update(TESTING=False, HEALTH_MONITOR_ENABLED=False)
    assert start_health_scheduler(app, factory) is None
    app.config.update(HEALTH_MONITOR_ENABLED=True, DEBUG=True)
    monkeypatch.delenv('WERKZEUG_RUN_MAIN', raising=False)
    assert start_health_scheduler(app, factory) is None
    factory.assert_not_called()
    app.config.update(DEBUG=False, HEALTH_MONITOR_LOCK_PATH=str(tmp_path / 'health.lock'))
    scheduler = start_health_scheduler(app, factory)
    assert start_health_scheduler(app, factory) is scheduler
    factory.assert_called_once_with(daemon=True)
    import app.services.health_scheduler as module
    probe = Mock()
    monkeypatch.setattr(module, 'check_all_sources', probe)
    tick = scheduler.add_job.call_args.args[0]
    tick(); tick()
    probe.assert_called_once_with(app)
    stop_health_scheduler(app)
    scheduler.shutdown.assert_called_once_with(wait=True)
    stop_health_scheduler(app)
