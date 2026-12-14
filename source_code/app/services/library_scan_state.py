"""Database-backed shared scan state; helpers commit their own changes."""

import threading
import json
from datetime import datetime, timedelta
from sqlalchemy import or_, update
from app.extensions import db
from app.models.scan_state import ScanState


_SCAN_LOCK = threading.Lock()
_STALE_SCAN_AFTER = timedelta(minutes=30)


def _scan_row():
    row = db.session.get(ScanState, 1)
    if row is None:
        row = ScanState.default()
        db.session.add(row)
        db.session.commit()
    return row


def _scan_state_dict(row=None):
    row = row or _scan_row()
    try:
        errors = json.loads(row.errors_json or "[]")
    except (TypeError, ValueError):
        errors = []
    return {
        "isScanning": bool(row.is_scanning),
        "phase": row.phase or "idle",
        "phaseDetail": row.phase_detail or "",
        "currentSourceId": row.current_source_id,
        "currentFile": row.current_file or "",
        "processedCount": row.processed_count or 0,
        "discoveredCount": row.discovered_count or 0,
        "errors": errors,
        "limit": row.scan_limit,
        "targetPath": row.target_path,
        "stopRequested": bool(row.stop_requested),
        "startedAt": row.started_at.timestamp() if row.started_at else None,
        "lastUpdatedAt": row.last_updated_at.timestamp() if row.last_updated_at else None,
    }


def _update_scan_state(**kwargs):
    """Persist only the changed fields so all Gunicorn workers share state."""
    with _SCAN_LOCK:
        row = _scan_row()
        field_map = {
            "isScanning": "is_scanning",
            "phase": "phase",
            "phaseDetail": "phase_detail",
            "currentSourceId": "current_source_id",
            "currentFile": "current_file",
            "processedCount": "processed_count",
            "discoveredCount": "discovered_count",
            "limit": "scan_limit",
            "targetPath": "target_path",
            "stopRequested": "stop_requested",
        }
        for key, value in kwargs.items():
            if key == "errors":
                setattr(row, "errors_json", json.dumps(value, ensure_ascii=False))
            elif key in field_map:
                setattr(row, field_map[key], value)
        row.last_updated_at = datetime.utcnow()
        db.session.commit()


def _append_scan_error(message):
    row = _scan_row()
    try:
        errors = json.loads(row.errors_json or "[]")
    except (TypeError, ValueError):
        errors = []
    errors.append(str(message))
    _update_scan_state(errors=errors)


def _bump_scan_counts(processed=0, discovered=0, phase_detail=None):
    with _SCAN_LOCK:
        row = _scan_row()
        if processed:
            row.processed_count = (row.processed_count or 0) + processed
        if discovered:
            row.discovered_count = (row.discovered_count or 0) + discovered
        if phase_detail is not None:
            row.phase_detail = phase_detail
        row.last_updated_at = datetime.utcnow()
        db.session.commit()


def _claim_scan(limit=None, target_path=None):
    """Atomically claim the singleton scan task across all workers."""
    now = datetime.utcnow()
    stale_before = now - _STALE_SCAN_AFTER
    with _SCAN_LOCK:
        row = _scan_row()
        result = db.session.execute(
            update(ScanState)
            .where(
                ScanState.id == 1,
                or_(
                    ScanState.is_scanning.is_(False),
                    ScanState.last_updated_at.is_(None),
                    ScanState.last_updated_at < stale_before,
                ),
            )
            .values(
                is_scanning=True,
                phase="queued",
                phase_detail="已收到请求，准备启动线程",
                current_source_id=None,
                current_file="",
                processed_count=0,
                discovered_count=0,
                errors_json="[]",
                scan_limit=limit,
                target_path=target_path,
                stop_requested=False,
                started_at=now,
                last_updated_at=now,
            )
        )
        db.session.commit()
        return result.rowcount == 1


