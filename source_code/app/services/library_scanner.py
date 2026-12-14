"""Scan execution; no dependency on API modules."""

import time
from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.services.storage_engine import StorageEngine
from app.utils.metadata import parse_audio_metadata, normalize_audio_codec, merge_audio_codec, filename_title_fallback
from app.utils.cache import save_cover_to_cache
from app.services.song_cover_service import remember_embedded


from app.services.library_scan_state import _scan_row, _scan_state_dict, _update_scan_state, _append_scan_error, _bump_scan_counts, _claim_scan

def _normalize_webdav_media_paths(source_id, adapter):
    """Migrate legacy WebDAV media rows to source-qualified paths."""
    if not hasattr(adapter, 'canonical_path'):
        return

    changed = False
    rows = MediaFile.query.filter_by(source_id=source_id).all()
    for media in rows:
        canonical = adapter.canonical_path(media.file_path)
        if canonical == media.file_path:
            continue

        duplicate = MediaFile.query.filter_by(
            source_id=source_id,
            file_path=canonical,
        ).first()
        if duplicate and duplicate.id != media.id:
            db.session.delete(media)
        else:
            media.file_path = canonical
        changed = True

    if changed:
        db.session.commit()


def scan_single_source(app, source_id, source_config, source_type, limit=None, target_path=None):
    """单源扫描逻辑

    limit: 命中数量上限后立即停止
    target_path: 仅扫描该指定文件路径（绝对路径），用于单文件刮削
    """
    try:
        _update_scan_state(
            currentSourceId=source_id,
            phase="connecting",
            phaseDetail=f"正在连接存储源 {source_id[:8]}...",
        )

        adapter = StorageEngine.get_adapter(source_type, source_config)

        if source_type == 'webdav':
            _normalize_webdav_media_paths(source_id, adapter)

        # [v3.5.9] Use Context Manager for persistent connections (SFTP/FTP optimization)
        success, latency, msg = adapter.connect()
        if not success:
            _append_scan_error(f"Source {source_id} unavailable: {msg}")
            _update_scan_state(phase="error", phaseDetail=f"连接失败: {msg}")
            return

        _update_scan_state(
            phase="listing",
            phaseDetail=f"已连接 ({latency}ms)，正在列出目录 /",
        )

        shared_check = {"at": 0.0, "state": None}

        def _should_stop():
            now_mono = time.monotonic()
            if shared_check["state"] is None or now_mono - shared_check["at"] >= 0.5:
                shared_check["state"] = _scan_state_dict()
                shared_check["at"] = now_mono
            state = shared_check["state"]
            return bool(
                state.get("stopRequested")
                or not state.get("isScanning")
                or (limit is not None and state.get("processedCount", 0) >= limit)
            )

        def traverse(path):
            if _should_stop():
                return

            _update_scan_state(
                phase="listing",
                phaseDetail=f"PROPFIND {path}",
            )

            try:
                files = adapter.list_files(path)
            except Exception as e:
                # [Fix] Catch and log errors, but don't crash thread
                err_msg = str(e)
                print(f"[Scan Error] Failed to list {path}: {err_msg}")
                # If root fails, it's a critical source error
                if path == '/' or path == adapter.root_path:
                    _append_scan_error(f"Root scan failed: {err_msg}")
                return

            if not files: return

            _bump_scan_counts(discovered=len(files))

            for f in files:
                if _should_stop():
                    return
                rel_path = f['path']

                if f['type'] == 'directory':
                    # [Fix] Prevent deep recursion on system folders.
                    # Since rel_path might be a URI (sftp://...), we check the folder name directly.
                    if f['name'] in ['proc', 'sys', 'dev', 'run', 'tmp', 'boot', 'etc', 'var']:
                        continue
                    traverse(rel_path)
                elif f['name'].lower().endswith(('.flac', '.mp3', '.m4a', '.wav')):
                    process_audio_file(adapter, f, source_id, source_type)

        def process_audio_file(adapter, file_info, src_id, s_type):
            full_path = file_info['path']
            _update_scan_state(
                phase="processing",
                phaseDetail=f"读取元数据 (header 2MB)",
                currentFile=file_info['name'],
            )

            with app.app_context():
                # [CRITICAL P0 FIX] Data Pollution Prevention
                # Must filter by source_id AND file_path to support multi-source same-path scenarios
                existing = db.session.query(MediaFile).filter_by(
                    source_id=src_id,
                    file_path=full_path
                ).first()

                if existing:
                    # Update existing record
                    if (existing.file_size == file_info['size']
                            and normalize_audio_codec(existing.codec)):
                        # Keep the fast path only when format data is present.
                        db.session.commit()
                        _bump_scan_counts(processed=1, phase_detail="已跳过 (size 未变)")
                        return

                # ... Proceed with metadata parsing ...

                # [Optimization] Reduce read size for SFTP (10MB -> 2MB is enough for ID3v2/FLAC)
                header_bytes = adapter.read_bytes(full_path, start=0, length=2 * 1024 * 1024)

                if header_bytes:
                    _update_scan_state(phaseDetail="解析元数据中")
                    meta = parse_audio_metadata(header_bytes, file_info['name'])

                    # [Smart Scan] Local Deep Scan Fallback
                    if s_type == 'local':
                        is_poor_metadata = (meta.get('title') == filename_title_fallback(file_info['name']))
                        if is_poor_metadata:
                            _update_scan_state(phaseDetail="本地源元数据不全，全文件重读")
                            full_bytes = adapter.read_bytes(full_path, start=0, length=None)
                            if full_bytes and len(full_bytes) > len(header_bytes):
                                meta = parse_audio_metadata(full_bytes, file_info['name'])

                    if existing and existing.file_size == file_info['size']:
                        # Historical format repair must not overwrite manually
                        # edited metadata or artwork on an unchanged file.
                        existing.codec = merge_audio_codec(existing.codec, meta.get('codec'))
                        db.session.commit()
                        _bump_scan_counts(processed=1, phase_detail="格式已核对")
                        return

                    if not existing:
                        media = MediaFile(file_path=full_path, source_id=src_id)
                    else:
                        media = existing

                    media.file_name = file_info['name']
                    media.file_size = file_info['size']
                    media.mime_type = file_info.get('mimeType', 'audio/mpeg')
                    media.title = meta.get('title')
                    media.artist = meta.get('artist')
                    media.album = meta.get('album')
                    media.duration = meta.get('duration')
                    media.codec = merge_audio_codec(media.codec, meta.get('codec'))
                    remember_embedded(media, meta.get('coverBase64'))
                    media.cover_id = save_cover_to_cache(meta.get('coverBase64'), source='embedded', entity='songs') if meta.get('coverBase64') else None
                    if media.cover_id:
                        media.cover_source = 'embedded'
                    elif not media.manual_cover_id:
                        media.cover_source = 'none'

                    if not existing:
                        db.session.add(media)

                    try:
                        db.session.commit()
                        _bump_scan_counts(processed=1, phase_detail="已入库")
                    except Exception as e:
                        db.session.rollback()
                        _append_scan_error(f"DB Error {file_info['name']}")
                else:
                    _append_scan_error(f"Read failed {file_info['name']}")
                    _update_scan_state(phaseDetail=f"读取 header 失败: {file_info['name']}")

        # Start traverse with Persistent Session
        with adapter:
            if target_path:
                # 单文件模式：直接构造 file_info 跑 process_audio_file
                file_name = target_path.rstrip('/').split('/')[-1]
                file_info = {
                    'name': file_name,
                    'path': target_path,
                    'type': 'file',
                    'size': 0,  # process_audio_file 会重新读 header；size 字段在 existing 比较时若不一致也会触发重解析
                    'mimeType': 'application/octet-stream'
                }
                process_audio_file(adapter, file_info, source_id, source_type)
            else:
                traverse('/')

    except Exception as e:
        print(f"Error scanning source {source_id}: {e}")
        _append_scan_error(str(e))

def scanner_task(app, target_source_id=None, limit=None, target_path=None):
    """后台扫描线程

    limit: 全局命中上限（跨源累计）
    target_path: 仅扫描指定文件路径（绝对路径，单文件刮削）
    """
    with app.app_context():
        try:
            # _claim_scan initialized the task before launching this worker.
            # A stop can arrive between claim and thread startup; never clear it.
            if _scan_state_dict().get("stopRequested"):
                return
            _update_scan_state(phase="queued", phaseDetail="启动扫描线程")
            sources_to_scan = []

            if target_source_id:
                src = db.session.get(StorageSource, target_source_id)
                if src: sources_to_scan.append(src)
            else:
                sources_to_scan = StorageSource.query.filter_by(status='connected').all()

            if not sources_to_scan:
                _append_scan_error("No valid storage sources found.")
                _update_scan_state(phase="error", phaseDetail="没有可扫描的存储源")

            for source in sources_to_scan:
                state = _scan_state_dict()
                if state.get("stopRequested"):
                    break
                if limit is not None and state.get("processedCount", 0) >= limit:
                    break
                print(f">>> Scanning Source: {source.name} ({source.type})")
                scan_single_source(
                    app, source.id, source.config, source.type,
                    limit=limit, target_path=target_path,
                )

        except Exception as e:
            print(f"Scanner Task Fatal Error: {e}")
            _append_scan_error(str(e))
            _update_scan_state(phase="error", phaseDetail=f"致命错误: {e}")
        finally:
            state = _scan_state_dict()
            stopped = state.get("stopRequested")
            final_phase = "done"
            final_detail = f"完成，共处理 {state['processedCount']} 首"
            if stopped:
                final_phase = "done"
                final_detail = f"已停止，已处理 {state['processedCount']} 首"
            elif state["errors"]:
                # 保留 error 状态如果之前已设置；否则标记为 done with errors
                if state.get("phase") == "error":
                    final_phase = "error"
                    final_detail = state.get("phaseDetail") or "扫描失败"
                else:
                    final_detail = f"完成（{state['processedCount']} 首，{len(state['errors'])} 个错误）"

            _update_scan_state(
                isScanning=False,
                currentFile="",
                currentSourceId=None,
                phase=final_phase,
                phaseDetail=final_detail,
            )
            print(">>> [Library Scanner] Finished.")

