"""Finite stdin/stdout WSGI adapter for frontend client contract checks; no listener."""
import contextlib
import json
import os
from pathlib import Path
import secrets
import socket
import sys
import tempfile
from unittest.mock import patch

os.environ["MUSECENTER_IGNORE_LOCAL_CONFIG"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "source_code"))

with tempfile.TemporaryDirectory(prefix="muse-frontend-contract-") as runtime, \
        patch.object(socket.socket, "connect", side_effect=AssertionError("network forbidden")), \
        patch.object(socket.socket, "connect_ex", side_effect=AssertionError("network forbidden")), \
        patch.object(socket, "getaddrinfo", side_effect=AssertionError("DNS forbidden")):
    with contextlib.redirect_stdout(sys.stderr):
        from config import Config
        from app import create_app, initialize_defaults
        from app.extensions import db
        from flask_migrate import upgrade
        from sqlalchemy import text

        class ContractConfig(Config):
            TESTING = True
            AUTO_CREATE_SCHEMA = False
            HEALTH_MONITOR_ENABLED = False
            SQLALCHEMY_DATABASE_URI = "sqlite:///" + (Path(runtime) / "check.db").as_posix()
            CACHE_DIR = str(Path(runtime) / "cache")
            SECRET_KEY = secrets.token_urlsafe(48)
            WEBDAV_CONFIG = {}
            CORS_ORIGINS = ["https://frontend.example.test"]

        app = create_app(ContractConfig)
        with app.app_context():
            upgrade(directory=str(Path(__file__).resolve().parents[2] / "source_code" / "migrations"))
            initialize_defaults()
        assert "config_local" not in sys.modules
        assert "health_scheduler" not in app.extensions
        client = app.test_client()

    for line in sys.stdin:
        request = json.loads(line)
        with contextlib.redirect_stdout(sys.stderr):
            response = client.open(
                request["path"], method=request.get("method", "GET"),
                headers=request.get("headers", {}), data=request.get("body"),
            )
        print(json.dumps({
            "status": response.status_code,
            "body": response.get_data(as_text=True),
            "headers": dict(response.headers),
        }), flush=True)

    with app.app_context():
        for table in ("storage_source", "media_file", "upload_history"):
            assert db.session.execute(text("select count(*) from " + table)).scalar() == 0
        assert db.session.execute(text("select version_num from alembic_version")).scalar() == "005_scan_upload_state"
        db.session.remove()
        db.engine.dispose()
