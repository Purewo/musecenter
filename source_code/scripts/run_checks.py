"""Run one reviewed pytest module in disposable data; never glob or start a browser."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
# Import pytest only after isolating Config. Tests may override this memory DB
# with their own temporary DB. A socket guard catches accidental external IO;
# this is a Python test guard, not Windows OS network isolation.
BOOTSTRAP = """
import os, sys, socket
sys.path.insert(0, os.getcwd())
def forbidden(*a, **k):
    raise AssertionError('Network/DNS forbidden by isolated checks entry')
socket.socket.connect = forbidden
socket.socket.connect_ex = forbidden
socket.getaddrinfo = forbidden
from config import Config
Config.SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
Config.CACHE_DIR = os.environ['MUSECENTER_CACHE_DIR']
Config.WEBDAV_CONFIG = {}
Config.HEALTH_MONITOR_ENABLED = False
import pytest
raise SystemExit(pytest.main(sys.argv[1:]))
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--list', action='store_true')
    mode.add_argument('--validate', action='store_true')
    mode.add_argument('--run', metavar='ID')
    parser.add_argument('--module', help='Filter listing only')
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    manifest = json.loads((ROOT / 'scripts/checks_manifest.json').read_text(encoding='utf-8'))
    ids = set()
    for item in manifest['checks']:
        if item['id'] in ids:
            parser.error('Duplicate manifest id')
        ids.add(item['id'])
        if item.get('path'):
            target = (ROOT / item['path']).resolve()
            if not target.is_relative_to(ROOT) or not target.is_file():
                parser.error('Manifest path absent or outside source_code')
    if args.validate:
        print(json.dumps({'status': 'passed', 'entries': len(ids), 'executed': 0}))
        return 0
    if not args.run:
        manifest['checks'] = [c for c in manifest['checks'] if not args.module or c['module'] == args.module]
        print(json.dumps(manifest, ensure_ascii=False, indent=2))
        return 0
    if args.module:
        parser.error('--module only filters listing; run one explicit id')
    item = next((c for c in manifest['checks'] if c['id'] == args.run), None)
    if not item or not item['runnable']:
        parser.error('Unknown or catalog-only check; inspect --list conditions')
    runtime = Path(tempfile.mkdtemp(prefix='muse-py-check-'))
    env = dict(os.environ, MUSECENTER_IGNORE_LOCAL_CONFIG='1', MUSECENTER_HEALTH_MONITOR='0',
               MUSECENTER_CACHE_DIR=str(runtime / 'cache'), PYTEST_DISABLE_PLUGIN_AUTOLOAD='1',
               TEMP=str(runtime), TMP=str(runtime), TMPDIR=str(runtime), PYTHONIOENCODING='utf-8')
    command = [sys.executable, '-c', BOOTSTRAP, item['path'], '-q',
               '--basetemp', str(runtime / 'pytest'), '-o', f'cache_dir={runtime / "pytest-cache"}',
               f'--junitxml={runtime / "junit.xml"}']
    try:
        child = subprocess.run(command, cwd=ROOT, env=env, capture_output=True, text=True,
                               encoding='utf-8', errors='replace', timeout=120)
        code, out, err = child.returncode, child.stdout, child.stderr
    except subprocess.TimeoutExpired as exc:
        code, out, err = 124, str(exc.stdout or ''), str(exc.stderr or '') + '\n120 second timeout'
    stdout, stderr = runtime / 'stdout.log', runtime / 'stderr.log'
    stdout.write_text(out, encoding='utf-8'); stderr.write_text(err, encoding='utf-8')
    print(out, end=''); print(err, end='', file=sys.stderr)
    report = {'schema_version': '1.0', 'id': item['id'], 'category': item['category'],
              'command': [sys.executable, 'isolated pytest bootstrap', *command[3:]],
              'cwd': str(ROOT), 'exit_code': code, 'result': 'passed' if code == 0 else 'failed',
              'runtime': str(runtime), 'stdout': str(stdout), 'stderr': str(stderr),
              'junit': str(runtime / 'junit.xml'), 'scope': item['conditions'],
              'browser_started_by_runner': False, 'database': 'memory/fixture-owned temporary DB',
              'guard': 'private config disabled; cache/temp redirected; Python socket/DNS guard'}
    target = args.report.resolve() if args.report else runtime / 'result.json'
    target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'result': report['result'], 'report': str(target)}))
    return code


if __name__ == '__main__':
    raise SystemExit(main())
