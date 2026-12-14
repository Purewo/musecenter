"""Finite real HTTP: synthetic source -> requests -> Flask -> WsgiToAsgi -> uvicorn/h11.

Only fixed test ports 24681/24682 are used; no preview process or runtime DB.
"""
import io
import logging
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import socket
import threading
import time
import wave
import json
from pathlib import Path

from asgiref.wsgi import WsgiToAsgi
import pytest
import requests
import uvicorn

from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.services import song_share_service as shares
from app.services import song_share_media as media


def test_real_adapter_chain(app, client, db, auth_headers, monkeypatch, tmp_path):
    clock = {'now': 1800000000}
    monkeypatch.setattr(shares, 'now_epoch', lambda: clock['now'])
    raw = io.BytesIO()
    with wave.open(raw, 'wb') as f:
        f.setnchannels(1); f.setsampwidth(1); f.setframerate(8000)
        f.writeframes(b'\x80' * (179 * 8000))
    audio = raw.getvalue()
    (tmp_path / 'synthetic179.wav').write_bytes(audio)
    source = StorageSource(id='http-only-fixture', type='webdav', name='Synthetic', status='connected', config_json='{}')
    song = MediaFile(source_id=source.id, file_path='/fixture.wav', mime_type='audio/wav', file_size=len(audio))
    db.session.add_all([source, song]); db.session.commit()
    created = client.post('/api/shares', headers=auth_headers, json={'songId': str(song.id)}).json['data']
    path = '/api/shares/' + created['shareToken'] + '/stream?songId=' + str(song.id)
    behavior = {'mode': 'normal', 'opened': 0, 'closed': 0}
    evidence = []
    log = io.StringIO()
    handler = logging.StreamHandler(log)
    logger = logging.getLogger('uvicorn.error')
    logger.addHandler(handler)

    class Source(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        def log_message(self, *args): pass
        def do_GET(self):
            mode = behavior['mode']
            header = self.headers.get('Range')
            start, end = 0, len(audio) - 1
            status = 200
            if header and mode != 'ignore':
                start, right = header[6:].split('-')
                start = int(start)
                end = int(right) if right else end
                status = 206
            payload = audio[start:end + 1]
            self.send_response(status)
            self.send_header('Content-Length', str(len(payload) + (1 if mode == 'bad-length' else 0)))
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Connection', 'close')
            if status == 206:
                self.send_header('Content-Range', f'bytes {start}-{end}/{len(audio)}')
            self.end_headers()
            try:
                if mode in {'short', 'timeout'}:
                    self.wfile.write(payload[:65536]); self.wfile.flush()
                    if mode == 'timeout': time.sleep(0.2)
                else:
                    self.wfile.write(payload)
            except (BrokenPipeError, ConnectionResetError): pass
            self.close_connection = True

    native_connect = socket.socket.connect
    native_pair = socket.socketpair
    internal = threading.local()
    def own_socketpair(*args, **kwargs):
        # Windows asyncio builds its own wakeup pair using a temporary loopback
        # listener. Permit only that synchronous socketpair implementation.
        internal.socketpair = True
        try: return native_pair(*args, **kwargs)
        finally: internal.socketpair = False
    def only_fixture(sock, address):
        assert address[0] == '127.0.0.1' and (address[1] in {24681, 24682} or getattr(internal, 'socketpair', False)), 'non-fixture connection forbidden'
        return native_connect(sock, address)
    monkeypatch.setattr(socket, 'socketpair', own_socketpair)
    monkeypatch.setattr(socket.socket, 'connect', only_fixture)
    session = requests.Session(); session.trust_env = False
    source_session = requests.Session(); source_session.trust_env = False

    class Adapter:
        def get_stream_response(self, bound_path, range_header=None):
            assert bound_path == '/fixture.wav'
            response = source_session.get('http://127.0.0.1:24682/audio',
                headers={'Range': range_header} if range_header else {}, stream=True, timeout=(1, 0.05))
            behavior['opened'] += 1
            close = response.close
            def closed():
                behavior['closed'] += 1
                close()
            response.close = closed
            return response
    monkeypatch.setattr(media.StorageEngine, 'get_adapter', lambda *a: Adapter())
    upstream = ThreadingHTTPServer(('127.0.0.1', 24682), Source)
    upstream.daemon_threads = True
    upstream_thread = threading.Thread(target=upstream.serve_forever, daemon=True)
    config = uvicorn.Config(WsgiToAsgi(app), host='127.0.0.1', port=24681, http='h11',
                            lifespan='off', access_log=False, log_config=None, log_level='error')
    server = uvicorn.Server(config)
    worker = threading.Thread(target=server.run, daemon=True)
    upstream_thread.start(); worker.start()
    try:
        for _ in range(100):
            if server.started: break
            time.sleep(0.02)
        assert server.started, 'finite HTTP test listener did not start'
        offset = 44 + 61 * 8000  # logical playback 61s, duration 179s
        rng = f'bytes={offset}-{offset + 131071}'
        # Model the exact former silent-exception branch as a negative control.
        # No length removal/padding: h11 must complain when normal EOF is faked.
        native_stream = media._stream_media
        def former_silent(*args, **kwargs):
            kwargs['strict'] = False
            return native_stream(*args, **kwargs)
        behavior['mode'] = 'short'
        with monkeypatch.context() as control:
            control.setattr(media, '_stream_media', former_silent)
            r = session.get('http://127.0.0.1:24681' + path, headers={'Range':rng}, stream=True, timeout=3)
            assert r.status_code == 206
            with pytest.raises(requests.RequestException):
                _ = r.content
            r.close()
        for _ in range(50):
            if 'Too little data for declared Content-Length' in log.getvalue(): break
            time.sleep(0.01)
        assert 'Too little data for declared Content-Length' in log.getvalue()
        log.seek(0); log.truncate(0)
        for mode, expected in [('normal',206),('short',206),('timeout',206),('ignore',200),('bad-length',502)]:
            behavior['mode'] = mode
            r = session.get('http://127.0.0.1:24681' + path, headers={'Range':rng}, stream=True, timeout=3)
            record = {'mode':mode,'status':r.status_code,'content_length':r.headers.get('Content-Length'),
                      'content_range':r.headers.get('Content-Range'),'logical_progress_seconds':61,'duration_seconds':179}
            assert r.status_code == expected
            assert r.headers.get('Connection') == 'close'
            try:
                if mode in {'short','timeout'}:
                    with pytest.raises(requests.RequestException):
                        b''.join(r.iter_content(8192))
                    record['read_failed'] = True
                else:
                    body = r.content
                    if mode == 'normal': assert body == audio[offset:offset+131072]
                    if mode == 'ignore':
                        assert body == audio and 'Accept-Ranges' not in r.headers
                    if mode == 'bad-length': assert r.json()['code'] == 50200
                    record['received_bytes'] = len(body)
            finally: r.close()
            evidence.append(record)
        # A new Range after the failed attempt resolves the same grant anew.
        behavior['mode'] = 'normal'
        r = session.get('http://127.0.0.1:24681' + path, headers={'Range':rng}, timeout=3)
        assert r.status_code == 206 and r.content == audio[offset:offset+131072]
        evidence.append({'mode':'retry-same-token-range','status':r.status_code,'received_bytes':len(r.content)})
        r.close()
        head = session.head('http://127.0.0.1:24681' + path, timeout=3)
        assert head.status_code == 200 and head.headers['Content-Length'] == str(len(audio)) and head.content == b''
        head.close()
        count = behavior['opened']
        clock['now'] = created['expiresAt']
        expired = session.get('http://127.0.0.1:24681' + path, headers={'Range':rng}, timeout=3)
        assert expired.status_code == 410 and behavior['opened'] == count
        expired.close()
        evidence.append({'mode':'exact-expiry','status':410,'adapter_not_opened':True})
        assert behavior['closed'] >= behavior['opened']
        # Strict iteration prevents a false normal EndOfMessage. Socket reset is
        # expected; an upstream success header never means full transfer success.
        assert 'Media transfer interrupted' in log.getvalue()
        assert 'Too little data for declared Content-Length' not in log.getvalue()
    finally:
        server.should_exit = True
        worker.join(5)
        upstream.shutdown(); upstream.server_close(); upstream_thread.join(2)
        session.close(); source_session.close(); logger.removeHandler(handler)
    assert not worker.is_alive() and not upstream_thread.is_alive()
    report = {'passed':True,'chain':'real loopback HTTP requests -> synthetic HTTP source -> requests.Response -> Flask share stream -> asgiref.WsgiToAsgi -> uvicorn h11 -> requests client',
              'former_silent_branch_control_reproduced_h11_length_error':True,
              'cases':evidence,'strict_stream_error_observed':True,'false_normal_end_of_message':False,
              'upstream_opened':behavior['opened'],'upstream_closed':behavior['closed'],
              'test_servers_stopped':True,'private_storage_accessed':False,'browser_started':False}
    # Explicit assignment evidence output; no token, URL, storage credential or raw stack.
    (Path(__file__).resolve().parents[1] / 'share-failure-http-evidence.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
