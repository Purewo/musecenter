"""Bounded preview WSGI smoke: empty sources only, no listener/network/scheduler."""
import importlib
import json
import socket
import sys
import threading
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main():
    evidence = {
        'checked_at': datetime.now(timezone.utc).isoformat(),
        'command': '<managed-python> scripts/check_storage_startup.py',
        'transport': 'in_process_wsgi_no_listening_socket',
        'python': sys.version.split()[0],
        'checks': [],
    }
    forbidden_calls = []

    def forbidden(*args, **kwargs):
        forbidden_calls.append('forbidden operation attempted')
        raise AssertionError('Storage startup check forbids network, adapters and schedulers')

    with (patch.object(socket.socket, 'connect', forbidden),
          patch.object(socket.socket, 'connect_ex', forbidden),
          patch.object(socket, 'getaddrinfo', forbidden),
          patch('apscheduler.schedulers.background.BackgroundScheduler.start', forbidden),
          patch('app.services.storage_engine.StorageEngine.get_adapter', forbidden)):
        for name in ('app.services.storage_engine', 'app.services.webdav_client',
                     'app.services.player_service', 'app.services.health_monitor',
                     'app.api.storage', 'app.api.library', 'app.api.player', 'app.api.observability'):
            importlib.import_module(name)
        from preview import app
        from app.api import library
        from app.extensions import db
        from app.models.scan_state import ScanState
        from app.services.health_monitor import check_all_sources
        from app.utils.jwt import encode_token
        from sqlalchemy import text

        assert not app.testing and not app.config['HEALTH_MONITOR_ENABLED']
        assert 'health_scheduler' not in app.extensions and 'config_local' not in sys.modules
        assert app.config['WEBDAV_CONFIG'] == {}
        assert app.config['CACHE_DIR'] == str(ROOT / 'cache' / 'preview' / 'cache')
        with app.app_context():
            counts = {name: db.session.execute(text('select count(*) from ' + name)).scalar()
                      for name in ('storage_source', 'media_file', 'upload_history')}
            assert set(counts.values()) == {0}, 'This smoke only runs on an empty dedicated preview DB'
            row = db.session.get(ScanState, 1)
            assert not row.is_scanning, 'An existing active task must not be disturbed'
            saved = {column.name: getattr(row, column.name) for column in ScanState.__table__.columns}
            migration_head = db.session.execute(text('select version_num from alembic_version')).scalar()
            assert migration_head == '005_scan_upload_state'
            admin = {'Authorization': 'Bearer ' + encode_token('storage-smoke-only', 'admin')}
            user = {'Authorization': 'Bearer ' + encode_token('storage-smoke-only', 'user')}
        client = app.test_client()

        def check(method, path, expected=200, **kwargs):
            response = client.open(path, method=method, **kwargs)
            body = response.get_json(silent=True) if response.is_json else response.get_data(as_text=True)
            evidence['checks'].append({'method': method, 'path': path, 'http_status': response.status_code,
                                       'expected_status': expected, 'body': body})
            assert response.status_code == expected, (path, response.status_code)
            return body

        check_all_sources(app)
        check('GET', '/api/health')
        assert check('GET', '/api/storage/sources')['data'] == []
        songs = check('GET', '/api/library/songs')['data']
        assert songs['list'] == [] and songs['pagination']['total'] == 0
        check('GET', '/api/library/status')
        check('GET', '/api/ops/health/summary')
        check('GET', '/api/player/stream', 400)
        for mode in ('redirect', 'proxy'):
            check('GET', '/api/player/stream?id=999999&mode=' + mode, 404, headers={'Range': 'bytes=0-3'})
        check('GET', '/api/library/songs/999999', 404)
        check('POST', '/api/library/actions/scan', 401, json={})
        check('POST', '/api/library/actions/scan', 403, json={}, headers=user)
        check('POST', '/api/library/actions/scan/stop', 401)
        workers = []

        def make_thread(*args, **kwargs):
            worker = threading.Thread(*args, **kwargs)
            workers.append(worker)
            return worker

        try:
            with patch.object(library, 'threading', SimpleNamespace(Thread=make_thread)):
                check('POST', '/api/library/actions/scan', json={}, headers=admin)
                assert len(workers) == 1
                workers[0].join(timeout=5)
                assert not workers[0].is_alive(), 'Empty-source scan must finish within bounded join'
            state = check('GET', '/api/library/status')['data']
            assert not state['isScanning'] and state['phase'] == 'error'
            assert state['processedCount'] == state['discoveredCount'] == 0
            assert state['errors'] == ['No valid storage sources found.']
            assert check('GET', '/api/ops/health/summary')['data']['scan'] == state
            check('POST', '/api/library/actions/scan/stop', 400, headers=admin)
        finally:
            # Preserve the clean preview state; no synthetic account or token is saved.
            if all(not worker.is_alive() for worker in workers):
                with app.app_context():
                    row = db.session.get(ScanState, 1)
                    for name, value in saved.items():
                        setattr(row, name, value)
                    db.session.commit()
        with app.app_context():
            final_counts = {name: db.session.execute(text('select count(*) from ' + name)).scalar()
                            for name in counts}
            assert final_counts == counts
        assert not forbidden_calls
        evidence.update(imports='passed', migration_head=migration_head, empty_counts=final_counts,
                        forbidden_operation_attempts=len(forbidden_calls), monitor_started=False,
                        empty_scan_worker_started=True, empty_scan_worker_alive=False,
                        real_library_scan_triggered=False, preview_scan_state_restored=True,
                        synthetic_auth='JWT in memory only; no account or token persisted', exit_status=0)
    (ROOT / 'storage-startup-evidence.json').write_text(
        json.dumps(evidence, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    print(json.dumps({'exit_status': 0, 'checks': len(evidence['checks']), 'empty_counts': final_counts,
                      'migration_head': migration_head, 'forbidden_operation_attempts': len(forbidden_calls)}))


if __name__ == '__main__':
    main()
