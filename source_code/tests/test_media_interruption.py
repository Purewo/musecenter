"""Synthetic loopback HTTP and ASGI only; never resolves a storage account."""
import asyncio
import logging
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import SimpleNamespace

import pytest
import requests
from asgiref.testing import ApplicationCommunicator
from flask import Response

from app.services import song_share_media as media
from app.services.webdav_client import WebDAVClient
from app.utils.share_artwork_asgi import ShareArtworkASGI, _ArtworkInstance, _ClientDisconnected

BLOCK = bytes(range(256)) * 256
DATA = BLOCK * 8


@pytest.fixture(scope='module')
def upstream():
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args): pass

        def do_GET(self):
            path = self.path.split('?')[0]
            if path == '/redirect':
                self.send_response(302)
                self.send_header('Location', '/normal?signature=fixture-secret')
                self.end_headers()
                return
            start, end = 0, len(DATA)
            if self.headers.get('Range'):
                start, last = self.headers['Range'][6:].split('-')
                start, end = int(start), int(last) + 1
            self.send_response(206 if start else 200)
            self.send_header('Content-Length', str(end - start))
            self.send_header('Accept-Ranges', 'bytes')
            if start:
                self.send_header('Content-Range', f'bytes {start}-{end-1}/{len(DATA)}')
            self.end_headers()
            try:
                for offset in range(start, end, len(BLOCK)):
                    self.wfile.write(DATA[offset:min(offset + len(BLOCK), end)])
                    self.wfile.flush()
                    if path == '/truncated':
                        self.close_connection = True
                        return
                    if path == '/timeout':
                        time.sleep(.3)
                    if path == '/slow':
                        time.sleep(.015)
            except OSError:
                # Windows also reports an aborted loopback peer as WinError
                # 10053 after the deliberate timeout/cancel fixtures.
                pass

    # Explicit test-only port, no preview service and no fallback port selection.
    server = ThreadingHTTPServer(('127.0.0.1', 18763), Handler)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    yield 'http://127.0.0.1:18763'
    server.shutdown()
    server.server_close()
    worker.join(2)


def proxy(monkeypatch, reply, range_header=None):
    adapter = SimpleNamespace(get_stream_response=lambda *a: reply)
    monkeypatch.setattr(media.StorageEngine, 'get_adapter', lambda *a: adapter)
    grant = SimpleNamespace(source=SimpleNamespace(type='fixture', config={}),
                            song=SimpleNamespace(file_path='/synthetic', mime_type='audio/wav'))
    return media._stream_media(grant, lambda: None, lambda: False, range_header)


@pytest.mark.parametrize('path,header', [('/normal', None), ('/slow', None),
    ('/normal', 'bytes=65536-131071'), ('/redirect', None)])
def test_real_http_bytes_and_release(upstream, monkeypatch, path, header):
    with requests.Session() as session:
        session.trust_env = False
        reply = session.get(upstream + path, stream=True, allow_redirects=False,
                            headers={'Range': header} if header else {}, timeout=(1, 1))
        response = proxy(monkeypatch, reply, header)
        try:
            raw = b''.join(response.response)
            assert raw == (BLOCK if header else DATA)
            assert response.status_code == (206 if header else 200)
            if header:
                assert response.headers['Content-Range'] == f'bytes 65536-131071/{len(DATA)}'
        finally:
            response.close()
        assert reply.raw.closed


@pytest.mark.parametrize('path,kind', [('/truncated', 'upstream_truncated'),
                                     ('/timeout', 'upstream_read_timeout')])
def test_real_http_failure_has_no_error_body_or_replay(upstream, monkeypatch, caplog, path, kind):
    with requests.Session() as session:
        session.trust_env = False
        reply = session.get(upstream + path + '?signature=fixture-secret', stream=True, timeout=(1, .08))
        response = proxy(monkeypatch, reply)
        received = []
        with caplog.at_level(logging.INFO):
            try:
                with pytest.raises(OSError, match='Media transfer interrupted'):
                    for chunk in response.response:
                        received.append(chunk)
            finally:
                response.close()
        assert b''.join(received) == BLOCK
        assert reply.raw.closed
        assert f'kind={kind}' in caplog.text and 'bytes_yielded=65536' in caplog.text
        assert 'fixture-secret' not in caplog.text and '127.0.0.1' not in caplog.text


def test_eof_empty_chunks_and_close_classification(monkeypatch, caplog):
    closed = []
    def body():
        try:
            yield b''
            yield BLOCK
            yield b''
            yield BLOCK
        finally:
            closed.append(True)
    reply = Response(body(), headers={'Content-Length': str(2 * len(BLOCK))})
    response = proxy(monkeypatch, reply)
    with caplog.at_level(logging.INFO):
        assert next(response.response) == BLOCK
        response.close()
    assert closed and 'kind=downstream_closed' in caplog.text
    assert 'upstream_' not in caplog.text


def test_clean_eof_shorter_than_length(monkeypatch, caplog):
    reply = Response([b'ab'], headers={'Content-Length': '4'})
    response = proxy(monkeypatch, reply)
    with pytest.raises(OSError), caplog.at_level(logging.INFO):
        list(response.response)
    response.close()
    assert 'kind=upstream_truncated' in caplog.text and 'bytes_yielded=2' in caplog.text


def test_disconnect_during_read_is_not_upstream_fault(app, monkeypatch, caplog):
    disconnected = threading.Event()
    def body():
        yield BLOCK
        disconnected.set()
        raise requests.exceptions.ReadTimeout('fixture-secret')
    with app.test_request_context(environ_overrides={'musecenter.client_disconnected': disconnected}):
        response = proxy(monkeypatch, Response(body(), headers={'Content-Length': str(len(DATA))}))
    with caplog.at_level(logging.INFO), pytest.raises(OSError):
        list(response.response)
    response.close()
    assert 'kind=downstream_closed' in caplog.text and 'upstream_read_timeout' not in caplog.text


def test_empty_chunks_do_not_end_successful_stream(monkeypatch):
    response = proxy(monkeypatch, Response([b'', b'ab', b'', b'cd'], headers={'Content-Length':'4'}))
    try: assert b''.join(response.response) == b'abcd'
    finally: response.close()


def test_webdav_logs_no_url_or_exception_payload(monkeypatch, caplog, capsys):
    from app.services import webdav_client
    class Session:
        def get(self, *a, **kw):
            raise requests.exceptions.ReadTimeout('https://user:password@fixture/?signature=fixture-secret')
    monkeypatch.setattr(webdav_client, '_get_session', lambda: Session())
    client = WebDAVClient({'baseUrl': 'https://user:password@fixture/'})
    with caplog.at_level(logging.DEBUG):
        assert client.get_file_stream('/secret-path') is None
    assert 'kind=read_timeout' in caplog.text
    assert not capsys.readouterr().out
    for secret in ['password', 'fixture-secret', 'secret-path', 'https://']:
        assert secret not in caplog.text


def scope():
    return {'type':'http', 'http_version':'1.1', 'method':'GET', 'path':'/api/player/stream',
            'query_string':b'', 'headers':[], 'server':('fixture',80),
            'client':('fixture',1), 'scheme':'http', 'root_path':''}


def shutdown(app):
    for lane in app.lanes.values():
        lane.executor.shutdown(wait=True)


def test_asgi_send_cancel_closes_without_extra_read(caplog):
    reads, closed = [], []
    def wsgi(environ, start_response):
        start_response('200 OK', [('Content-Length', '12')])
        def body():
            try:
                for _ in range(3):
                    reads.append(True)
                    yield b'abcd'
            finally: closed.append(True)
        return body()
    app = ShareArtworkASGI(wsgi)
    async def scenario():
        async def receive(): return {'type':'http.request', 'body':b''}
        async def send(message):
            if message['type'] == 'http.response.body':
                raise OSError('fixture downstream closed')
        await app(scope(), receive, send)
        await asyncio.sleep(0)
        assert app.lanes['media'].active == 0
    try:
        with caplog.at_level(logging.INFO): asyncio.run(scenario())
        assert len(reads) == 1 and closed
        assert 'kind=client_disconnect' in caplog.text
    finally: shutdown(app)


def test_asgi_known_disconnect_does_not_read():
    reads, closed = [], []
    class Body:
        def __iter__(self): return self
        def __next__(self): reads.append(True); return b'abcd'
        def close(self): closed.append(True)
    def wsgi(environ, start_response):
        start_response('200 OK', [])
        return Body()
    app = ShareArtworkASGI(wsgi)
    disconnected = threading.Event(); disconnected.set()
    async def scenario():
        conn = ApplicationCommunicator(_ArtworkInstance(wsgi, app.lanes['media'].executor, disconnected), scope())
        await conn.send_input({'type':'http.request', 'body':b''})
        with pytest.raises(_ClientDisconnected): await conn.wait(timeout=2)
    try:
        asyncio.run(scenario())
        assert not reads and closed
    finally: shutdown(app)


def test_media_capacity_is_explicit_503(caplog):
    app = ShareArtworkASGI(lambda *a: pytest.fail('must not enter upstream'))
    app.lanes['media'].active = 4
    async def scenario():
        conn = ApplicationCommunicator(app, scope())
        await conn.send_input({'type':'http.request', 'body':b''})
        start = await conn.receive_output(2)
        assert start['status'] == 503 and (b'retry-after', b'1') in start['headers']
        await conn.receive_output(2); await conn.wait(2)
    try:
        with caplog.at_level(logging.INFO): asyncio.run(scenario())
        assert 'request_capacity_rejected lane=media active=4 capacity=4' in caplog.text
    finally: shutdown(app)
