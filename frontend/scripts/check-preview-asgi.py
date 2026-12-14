"""Check the actual isolated ASGI callable without creating an HTTP listener."""
import asyncio
import json
from pathlib import Path
import socket
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "source_code"))


async def check():
    with patch.object(socket.socket, "connect", side_effect=AssertionError("network forbidden")), \
            patch.object(socket.socket, "connect_ex", side_effect=AssertionError("network forbidden")), \
            patch.object(socket, "getaddrinfo", side_effect=AssertionError("DNS forbidden")):
        import asgiref
        import uvicorn
        from preview import app, asgi_app
        from app.extensions import db
        from sqlalchemy import text

        assert not app.testing and not app.config["HEALTH_MONITOR_ENABLED"]
        assert "config_local" not in sys.modules
        assert "health_scheduler" not in app.extensions
        assert app.config["WEBDAV_CONFIG"] == {}
        checks = []
        for path, status in [("/api/health", 200), ("/api/library/songs", 200),
                             ("/api/storage/sources", 200), ("/api/auth/me", 401)]:
            messages = []

            async def receive():
                return {"type": "http.request", "body": b"", "more_body": False}

            async def send(message):
                messages.append(message)

            await asyncio.wait_for(asgi_app({
                "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1",
                "method": "GET", "scheme": "http", "path": path, "raw_path": path.encode(),
                "query_string": b"", "root_path": "", "headers": [(b"host", b"preview.example.test")],
                "server": ("preview.example.test", 80), "client": ("127.0.0.1", 12345),
            }, receive, send), timeout=10)
            start = next(m for m in messages if m["type"] == "http.response.start")
            assert start["status"] == status
            body = json.loads(b"".join(m.get("body", b"") for m in messages if m["type"] == "http.response.body"))
            checks.append({"path": path, "status": status, "code": body["code"]})
        with app.app_context():
            counts = {table: db.session.execute(text("select count(*) from " + table)).scalar()
                      for table in ("storage_source", "media_file", "upload_history")}
            assert set(counts.values()) == {0}
            head = db.session.execute(text("select version_num from alembic_version")).scalar()
            assert head == "005_scan_upload_state"
            db.session.remove()
            db.engine.dispose()
        evidence = {
            "python": sys.version.split()[0], "uvicorn": uvicorn.__version__,
            "asgiref": asgiref.__version__, "callable": "preview:asgi_app",
            "wsgi_callable_retained": "preview:app", "checks": checks,
            "empty_counts": counts, "migration_head": head,
            "private_config_loaded": False, "monitor_started": False,
            "transport": "in_process_asgi_no_listener", "network_attempts": 0,
        }
        target = Path(__file__).resolve().parents[1] / "startup-asgi-evidence.json"
        target.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8", newline="\n")
        print(json.dumps(evidence))


asyncio.run(check())
