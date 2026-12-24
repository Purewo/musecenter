"""Real SDK over loopback; synthetic SQLite and storage fixtures only."""
import os
import runpy
import subprocess
import threading
import sys
from pathlib import Path
import pytest
from werkzeug.serving import make_server

ROOT = Path(__file__).resolve().parents[2]
fixture_module = runpy.run_path(str(ROOT / 'tests/mcp_upload/conftest.py'))


def test_real_streamable_http_sdk(tmp_path, monkeypatch):
    generator = fixture_module['app'].__wrapped__(tmp_path, monkeypatch)
    app = next(generator)
    server = make_server('127.0.0.1', 18761, app, threaded=True)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        from app.utils.jwt import encode_token
        with app.app_context():
            jwt = encode_token('admin', 'admin')
        result = subprocess.run(
            ['node', str(Path(__file__).with_name('sdk.mjs')), os.environ['MCP_SDK_DIR']],
            capture_output=True, text=True, timeout=45,
            env={**os.environ, 'MCP_TEST_JWT': jwt})
        assert result.returncode == 0, result.stdout + result.stderr
        assert 'SDK integration passed' in result.stdout
        files = [tmp_path / 'example-a.mp3', tmp_path / 'example-b.mp3']
        for file in files:
            file.write_bytes(b'ID3\x04\x00\x00\x00\x00\x00\x00example')
        command = [sys.executable, str(ROOT / 'scripts/mcp_upload_example.py'),
                   '--url', 'http://127.0.0.1:18761/mcp', '--source', 'mock',
                   '--target', '/incoming', *map(str, files)]
        env = {**os.environ, 'MC_AGENT_TOKEN': 'mcpa_upload-test-owner'}
        example = subprocess.run(command, env=env, capture_output=True, text=True, timeout=30)
        assert example.returncode == 0, example.stdout + example.stderr
        session_id = example.stdout.splitlines()[0].split(': ', 1)[1]
        replay = subprocess.run(command + ['--session', session_id], env=env,
                                capture_output=True, text=True, timeout=30)
        assert replay.returncode == 0, replay.stdout + replay.stderr
    finally:
        server.shutdown()
        server.server_close()
        thread.join(5)
        generator.close()
