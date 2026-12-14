"""Focused extracted service tests with isolated DB and adapter doubles."""
from datetime import datetime, timedelta
from unittest.mock import Mock

from app.models.scan_state import ScanState
from app.models.storage import StorageSource
from app.services import library_scan_state as state, library_scanner as scanner


def test_claim_stale_stop_and_counts(db):
    assert state._claim_scan(limit=2, target_path='/x.mp3')
    assert not state._claim_scan()
    state._bump_scan_counts(processed=1, discovered=3)
    state._update_scan_state(stopRequested=True)
    snap = state._scan_state_dict()
    assert (snap['processedCount'], snap['discoveredCount'], snap['stopRequested']) == (1, 3, True)
    row = db.session.get(ScanState, 1)
    row.last_updated_at = datetime.utcnow() - timedelta(minutes=31)
    db.session.commit()
    assert state._claim_scan()
    assert not state._scan_state_dict()['stopRequested']


def test_fatal_worker_final_state(app, db, monkeypatch):
    src = StorageSource(id='scan-fatal', name='Fake', type='local', status='connected', config_json='{}')
    db.session.add(src); db.session.commit()
    assert state._claim_scan()
    monkeypatch.setattr(scanner, 'scan_single_source', Mock(side_effect=RuntimeError('fake fatal')))
    scanner.scanner_task(app)
    snap = state._scan_state_dict()
    assert not snap['isScanning']
    assert snap['phase'] == 'error'
    assert snap['errors'] == ['fake fatal']
    assert snap['currentSourceId'] is None


def test_adapter_failure_recorded(app, db, monkeypatch):
    assert state._claim_scan()
    adapter = Mock()
    adapter.connect.return_value = (False, 0, 'fake offline')
    monkeypatch.setattr(scanner.StorageEngine, 'get_adapter', lambda *a: adapter)
    scanner.scan_single_source(app, 'fake-source', {}, 'local')
    assert 'fake offline' in state._scan_state_dict()['errors'][0]


def test_compatibility_and_observability_import():
    from app.api import library, observability
    assert library._claim_scan is state._claim_scan
    assert library.scanner_task is scanner.scanner_task
    assert observability._scan_state_dict is state._scan_state_dict


def test_independent_process_database_claim(tmp_path):
    import subprocess
    import sys
    import os
    from flask import Flask
    from app.extensions import db
    path = tmp_path / 'claims.sqlite'
    isolated = Flask(__name__)
    isolated.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///' + path.as_posix()
    db.init_app(isolated)
    with isolated.app_context():
        ScanState.__table__.create(db.engine)
        state._scan_row()  # same seeded singleton as application startup
    code = '''
import sys
from flask import Flask
from app.extensions import db
from app.services.library_scan_state import _claim_scan
app = Flask(__name__)
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///' + sys.argv[1]
db.init_app(app)
with app.app_context():
    print(_claim_scan())
'''
    children = [subprocess.Popen([sys.executable, '-c', code, path.as_posix()],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for _ in range(2)]
    try:
        results = []
        for child in children:
            out, err = child.communicate(timeout=15)
            assert child.returncode == 0, err
            results.append(out.strip())
        assert sorted(results) == ['False', 'True']
    finally:
        for child in children:
            if child.poll() is None:
                child.terminate()
                child.communicate(timeout=10)
