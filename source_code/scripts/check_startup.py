"""Bounded in-process WSGI check; never starts a server or scans storage."""
import importlib
import json
import secrets
import socket
import sys
from datetime import datetime, timezone
from importlib.metadata import version
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def main():
    evidence = {
        'checked_at': datetime.now(timezone.utc).isoformat(),
        'command': 'python scripts/check_startup.py',
        'transport': 'in_process_wsgi_no_listening_socket',
        'python': sys.version.split()[0],
        'checks': [],
    }
    # A startup regression must fail rather than contact any configured resource.
    with patch.object(socket.socket, 'connect', side_effect=AssertionError('Network access forbidden in bootstrap check')):
        for name in ('flask', 'flask_sqlalchemy', 'flask_migrate', 'flask_limiter', 'bcrypt', 'jwt',
                     'apscheduler', 'mutagen', 'opencc', 'requests', 'smb', 'paramiko'):
            importlib.import_module(name)
        evidence['imports'] = 'passed'
        evidence['packages'] = {name: version(name) for name in (
            'Flask', 'SQLAlchemy', 'Flask-Migrate', 'bcrypt', 'PyJWT', 'requests', 'pytest',
        )}
        from preview import app
        from app.extensions import db
        from app.models.user import User
        from sqlalchemy import text
        assert not app.testing
        assert 'config_local' not in sys.modules
        assert app.config['WEBDAV_CONFIG'] == {}
        assert not app.config['HEALTH_MONITOR_ENABLED']
        assert 'health_scheduler' not in app.extensions
        assert (ROOT / 'cache' / 'preview').as_posix() in app.config['SQLALCHEMY_DATABASE_URI']
        client = app.test_client()

        def check(method, path, expected=200, **kwargs):
            response = client.open(path, method=method, **kwargs)
            body = response.get_json()
            # Never persist a JWT, password, or personal user data.
            visible = dict(body) if isinstance(body, dict) else body
            if isinstance(visible, dict) and isinstance(visible.get('data'), dict) and 'token' in visible['data']:
                visible['data'] = {'token_returned': bool(visible['data']['token']),
                                   'user_role': visible['data']['user']['role']}
            evidence['checks'].append({'method': method, 'path': path, 'http_status': response.status_code,
                                       'expected_status': expected, 'body': visible})
            assert response.status_code == expected, (path, response.status_code)
            return body

        for path in ('/api/health', '/api/home/stats', '/api/library/songs', '/api/library/status',
                     '/api/storage/sources', '/api/playlists/', '/api/ops/health/summary',
                     '/api/ops/library/summary'):
            check('GET', path)
        spec = check('GET', '/api/openapi/json/latest')
        assert spec['openapi'].startswith('3.')
        # The existing complete OpenAPI spec is large; keep its version in evidence.
        evidence['checks'][-1]['body'] = {'openapi': spec['openapi'], 'version': spec['info']['version']}
        check('GET', '/api/auth/me', expected=401)
        check('GET', '/api/auth/me', expected=401, headers={'Authorization': 'Bearer invalid'})
        check('POST', '/api/auth/login', expected=401, json={'username': 'bootstrap-absent', 'password': 'invalid'})
        username = 'bootstrap-' + secrets.token_hex(5)
        password = secrets.token_urlsafe(18)
        user_id = 'user-' + username
        try:
            registered = check('POST', '/api/auth/register', json={'username': username, 'password': password})
            assert registered['data']['user']['role'] == 'user'
            login = check('POST', '/api/auth/login', json={'username': username, 'password': password})
            headers = {'Authorization': 'Bearer ' + login['data']['token']}
            profile = check('GET', '/api/auth/me', headers=headers)
            assert profile['data']['user']['id'] == user_id
            evidence['checks'][-1]['body']['data']['user'] = {'role': 'user', 'id_matches_registered_user': True}
            check('GET', '/api/user/favorites', headers=headers)
            check('POST', '/api/library/actions/scan', expected=403, headers=headers, json={})
            check('POST', '/api/auth/logout', headers=headers)
        finally:
            with app.app_context():
                user = db.session.get(User, user_id)
                if user:
                    db.session.delete(user)
                    db.session.commit()
        with app.app_context():
            evidence['migration_head'] = db.session.execute(text('select version_num from alembic_version')).scalar()
            evidence['empty_counts'] = {
                name: db.session.execute(text('select count(*) from ' + name)).scalar()
                for name in ('storage_source', 'media_file', 'upload_history')
            }
            assert evidence['migration_head'] == '005_scan_upload_state'
            assert set(evidence['empty_counts'].values()) == {0}
        evidence['network'] = 'socket connect forbidden throughout check; no attempt occurred'
        evidence['monitor_started'] = False
        evidence['scan_triggered'] = False
    evidence['exit_status'] = 0
    output = ROOT / 'startup-evidence.json'
    output.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'exit_status': 0, 'checks': len(evidence['checks']), 'migration_head': evidence['migration_head'],
                      'empty_counts': evidence['empty_counts'], 'evidence': 'startup-evidence.json'}))


if __name__ == '__main__':
    main()
