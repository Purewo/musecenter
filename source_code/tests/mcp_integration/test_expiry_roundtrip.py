"""Permanent-expiry cross-module contract on synthetic accounts and storage."""
import os
import subprocess
import threading
from pathlib import Path
from werkzeug.serving import make_server
from test_sdk import fixture_module


def test_ui_client_backend_permanent_roundtrip(tmp_path, monkeypatch):
    generator = fixture_module['app'].__wrapped__(tmp_path, monkeypatch)
    app = next(generator)
    server = make_server('127.0.0.1', 18763, app, threaded=True)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        from app.utils.jwt import encode_token
        with app.app_context():
            jwt = encode_token('admin', 'admin')
        result = subprocess.run(
            ['node', str(Path(__file__).with_name('expiry_roundtrip.mjs')),
             os.environ['MCP_SDK_DIR']],
            capture_output=True, text=True, timeout=45,
            env={**os.environ, 'MCP_TEST_JWT': jwt})
        assert result.returncode == 0, result.stdout + result.stderr
        assert 'Expiry roundtrip passed' in result.stdout
    finally:
        server.shutdown()
        server.server_close()
        thread.join(5)
        generator.close()
