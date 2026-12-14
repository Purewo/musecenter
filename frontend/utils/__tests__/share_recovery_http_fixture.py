"""Finite owned HTTP fixture, synthetic 179s WAV only. No preview/runtime data.

Production Flask -> WsgiToAsgi -> uvicorn/h11, and a controlled HTTP upstream.
Stdio is solely test control; the production JS client uses actual HTTP.
"""
import io
import json
import logging
import os
from pathlib import Path
import socket
import sys
import tempfile
import threading
import time
import wave
from contextlib import redirect_stdout
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'
os.environ['MUSECENTER_HEALTH_MONITOR'] = '0'
sys.path.insert(0, os.environ['SHARE_BACKEND_SOURCE'])
from asgiref.wsgi import WsgiToAsgi
import requests
import uvicorn
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.user import User
from app.services import song_share_service as shares
from app.services import song_share_media as media
from app.services import lyrics_service as lyrics
from app.utils.cache import save_lyrics_file
from config import Config

def output(value):
    sys.__stdout__.write(json.dumps(value) + '\n'); sys.__stdout__.flush()

# Reject any connection outside the two owned fixtures. Windows asyncio's
# synchronous wakeup socketpair is the only transient local exception.
native_connect, native_pair = socket.socket.connect, socket.socketpair
internal = threading.local()
def pair(*args, **kwargs):
    internal.pair = True
    try: return native_pair(*args, **kwargs)
    finally: internal.pair = False
def connect(sock, address):
    assert address[0] == '127.0.0.1' and (address[1] in {24683, 24684} or getattr(internal, 'pair', False))
    return native_connect(sock, address)
socket.socketpair, socket.socket.connect = pair, connect

with tempfile.TemporaryDirectory(prefix='share-recovery-') as directory, redirect_stdout(sys.stderr):
    temp = Path(directory)
    class Isolated(Config):
        TESTING = True
        SECRET_KEY = 'synthetic-recovery-fixture-only'
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (temp / 'isolated.db').as_posix()
        CACHE_DIR = str(temp / 'cache')
    app = create_app(Isolated)
    clock = {'now': 1800000000}
    shares.now_epoch = lambda: clock['now']
    lyrics.syncedlyrics.search = lambda *args, **kwargs: None
    raw = io.BytesIO()
    with wave.open(raw, 'wb') as wav:
        wav.setnchannels(1); wav.setsampwidth(1); wav.setframerate(8000)
        wav.writeframes(b'\x80' * (179 * 8000))
    payload = raw.getvalue()
    with app.app_context():
        assert 'config_local' not in sys.modules and 'health_scheduler' not in app.extensions
        source = StorageSource(id='synthetic-http', type='webdav', name='Synthetic', status='connected', config_json='{}')
        user = User(id='synthetic-http', nickname='真实合成分享人', role='user')
        song = MediaFile(source_id=source.id, file_path='/fixture.wav', title='合成179秒', artist='合成歌手', duration=179, mime_type='audio/wav', file_size=len(payload))
        song.manual_lyrics_id = save_lyrics_file('[00:00]起点\n[01:01]一分钟\n[01:31]新位置')
        db.session.add_all([source, user, song]); db.session.commit()
        from app.utils.jwt import encode_token
        created = app.test_client().post('/api/shares', json={'songId':str(song.id)}, headers={'Authorization':'Bearer ' + encode_token(user.id)}).json['data']
    mode = {'value':'normal', 'opened':0, 'closed':0}
    class Source(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        def log_message(self, *args): pass
        def do_GET(self):
            kind = mode['value']; start, end, status = 0, len(payload)-1, 200
            if self.headers.get('Range') and kind != 'ignore':
                left, right = self.headers['Range'][6:].split('-'); start = int(left); end = int(right) if right else end; status = 206
            body = payload[start:end+1]
            self.send_response(status); self.send_header('Content-Length', str(len(body))); self.send_header('Connection','close')
            if status == 206: self.send_header('Content-Range', f'bytes {start}-{end}/{len(payload)}')
            self.end_headers()
            try:
                if kind in {'short','timeout'}:
                    self.wfile.write(body[:65536]); self.wfile.flush()
                    if kind == 'timeout': time.sleep(.2)
                else: self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError): pass
            self.close_connection = True
    session = requests.Session(); session.trust_env = False
    class Adapter:
        def get_stream_response(self, path, range_header=None):
            assert path == '/fixture.wav'
            response = session.get('http://127.0.0.1:24684/audio', headers={'Range':range_header} if range_header else {}, stream=True, timeout=(1,.05))
            mode['opened'] += 1; close = response.close
            def closed(): mode['closed'] += 1; close()
            response.close = closed
            return response
    media.StorageEngine.get_adapter = lambda *args: Adapter()
    logs = io.StringIO(); handler = logging.StreamHandler(logs)
    logger = logging.getLogger('uvicorn.error'); logger.addHandler(handler)
    source_http = ThreadingHTTPServer(('127.0.0.1',24684),Source); source_http.daemon_threads = True
    source_thread = threading.Thread(target=source_http.serve_forever,daemon=True)
    server = uvicorn.Server(uvicorn.Config(WsgiToAsgi(app),host='127.0.0.1',port=24683,http='h11',lifespan='off',access_log=False,log_config=None,log_level='error'))
    worker = threading.Thread(target=server.run,daemon=True)
    # Finite failsafe even if the parent exits without a close command.
    guard = threading.Timer(60, lambda: (setattr(server,'should_exit',True), source_http.shutdown()))
    source_thread.start(); worker.start(); guard.start()
    try:
        for _ in range(100):
            if server.started: break
            time.sleep(.02)
        assert server.started
        output({'ready':True,'token':created['shareToken'],'songId':created['song']['id'],'epoch':clock['now'],'expiresAt':created['expiresAt']})
        for line in sys.stdin:
            command = json.loads(line)
            if command['control'] == 'close': break
            if command['control'] == 'lyrics_mode':
                kind=command['value']; assert kind in {'text','none','failure','lrc'}
                with app.app_context():
                    bound=db.session.get(MediaFile,int(created['song']['id']))
                    bound.manual_lyrics_id=save_lyrics_file('[00:00]起点\n[01:01]一分钟\n[01:31]新位置') if kind=='lrc' else save_lyrics_file('真实原文\n第二句') if kind=='text' else None
                    db.session.commit()
                def provider(*args, **kwargs):
                    if kind=='failure': raise RuntimeError('synthetic-private-provider-details')
                    return None
                lyrics.syncedlyrics.search=provider
                output({'ok':True}); continue
            if command['control'] == 'mode':
                assert command['value'] in {'normal','short','timeout','ignore'}; mode['value'] = command['value']
            elif command['control'] == 'expire': clock['now'] = created['expiresAt']
            output({'ok':True})
    finally:
        guard.cancel(); server.should_exit = True; worker.join(5)
        source_http.shutdown(); source_http.server_close(); source_thread.join(2); session.close(); logger.removeHandler(handler)
        with app.app_context(): db.session.remove(); db.engine.dispose()
        output({'stopped':True,'servers_stopped':not worker.is_alive() and not source_thread.is_alive(),
                'strict_interruption_logged':'Media transfer interrupted' in logs.getvalue(),
                'false_normal_end_logged':'Too little data for declared Content-Length' in logs.getvalue(),
                'upstream_opened':mode['opened'],'upstream_closed':mode['closed']})
