"""Synthetic real HTTP and adapter lifecycle checks; never import preview.py.

Only test-owned loopback ports 24685/24686. All media/images/SQLite are fixtures.
"""
import asyncio
from contextlib import contextmanager
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
from pathlib import Path
import socket
import threading
import time
import wave

from flask import g, request
from PIL import Image
import pytest
import requests
import uvicorn

from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.models.user import User
from app.services import song_share_media as media, song_share_service as shares
from app.services.song_cover_service import persist_asset
from app.utils import cache
from app.utils.jwt import encode_token
from app.utils.share_artwork_asgi import ShareArtworkASGI
from config import Config
from asgiref.wsgi import WsgiToAsgi


class PreviousDispatch(ShareArtworkASGI):
    def __init__(self, app):
        super().__init__(app)
        self.standard = WsgiToAsgi(app)
    """Exact former ordinary-cover dispatch, retaining the existing share lane."""
    async def __call__(self, scope, receive, send):
        if scope.get('path', '').startswith('/api/library/covers/') or scope.get('path','').endswith('/stream'):
            return await self.standard(scope, receive, send)
        return await super().__call__(scope, receive, send)


@contextmanager
def http_server(adapter):
    trace = []
    state = {'trace':trace, 'completed':{}}
    async def observed(scope, receive, send):
        category = 'cover' if '/covers/' in scope.get('path','') else 'media' if scope.get('path','').endswith('/stream') else 'share'
        request_id = dict(scope['headers']).get(b'x-fixture-request',b'').decode()
        trace.append(category+'-entered')
        try: return await adapter(scope,receive,send)
        finally:
            trace.append(category+'-finished')
            if request_id in state['completed']: state['completed'][request_id].set()
    server = uvicorn.Server(uvicorn.Config(observed, host='127.0.0.1', port=24685,
        http='h11', lifespan='off', access_log=False, log_level='error', log_config=None))
    worker = threading.Thread(target=server.run, daemon=True)
    worker.start()
    try:
        deadline = time.monotonic() + 3
        while not server.started and worker.is_alive() and time.monotonic() < deadline:
            time.sleep(.01)
        assert server.started, 'test-owned port 24685 failed/busy; no alternate port or process termination'
        yield state
    finally:
        server.should_exit = True
        worker.join(5)
    assert not worker.is_alive(), 'fixture ASGI listener did not stop'


def test_real_http_cover_during_held_media(tmp_path, monkeypatch):
    class FixtureConfig(Config):
        TESTING = True
        SECRET_KEY = JWT_SECRET_KEY = 'synthetic-cover-queue-key'
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'fixture.sqlite').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')
        HEALTH_MONITOR_ENABLED = False
        RATELIMIT_ENABLED = False

    application = create_app(FixtureConfig)
    raw = io.BytesIO()
    Image.new('RGB', (32, 32), 'purple').save(raw, 'PNG')
    image = raw.getvalue()
    raw = io.BytesIO()
    with wave.open(raw, 'wb') as audio_file:
        audio_file.setnchannels(1); audio_file.setsampwidth(1); audio_file.setframerate(8000)
        audio_file.writeframes(b'\x80' * 160000)
    audio = raw.getvalue()
    clock = {'now': 1800000000}
    monkeypatch.setattr(shares, 'now_epoch', lambda: clock['now'])
    seen_users = []

    @application.before_request
    def observe_context():
        if request.path.startswith('/api/library/covers/'):
            seen_users.append((g.user['id'], g.user['is_anonymous']))

    with application.app_context():
        db.create_all()
        user = User(id='fixture-user', nickname='Fixture', role='user', is_active=True)
        source = StorageSource(id='fixture-source', type='webdav', name='Fixture',
                               status='connected', config_json='{}')
        asset = persist_asset(image, 'image/png')
        asset_id = asset.id
        song = MediaFile(source_id=source.id, file_path='/synthetic.wav', title='Fixture',
                         artist='Fixture', manual_cover_id=asset_id, mime_type='audio/wav', file_size=len(audio))
        db.session.add_all([user, source, song]); db.session.commit()
        song_id = str(song.id)
        token = encode_token(user.id, 'user')
        headers = {'Authorization': 'Bearer ' + token}
        created = application.test_client().post('/api/shares', headers=headers,
                                                  json={'songId': song_id}).json['data']
        disk_id = hashlib.md5(b'fixture-file-key').hexdigest()
        directory = Path(cache.get_cache_root()) / 'embedded' / 'songs'
        directory.mkdir(parents=True, exist_ok=True)
        (directory / (disk_id + '.png')).write_bytes(image)
    cover = '/api/library/covers/' + asset_id
    disk_cover = '/api/library/covers/' + disk_id
    stream_path = '/api/shares/' + created['shareToken'] + '/stream?songId=' + song_id
    share_cover = created['song']['coverUrl']
    held = threading.Event(); release = threading.Event()
    resources = {'opened': 0, 'closed': 0}

    class SlowSource(BaseHTTPRequestHandler):
        def log_message(self, *args): pass
        def do_GET(self):
            assert self.path == '/synthetic.wav'
            self.send_response(200)
            self.send_header('Content-Length', str(len(audio)))
            self.send_header('Accept-Ranges', 'bytes')
            self.send_header('Connection', 'close')
            self.end_headers()
            self.wfile.write(audio[:65536]); self.wfile.flush()
            held.set()
            assert release.wait(5), 'finite synthetic hold exceeded'
            self.wfile.write(audio[65536:]); self.wfile.flush()

    # Permit only our two HTTP endpoints and Windows asyncio's own wakeup pair.
    native_connect, native_pair = socket.socket.connect, socket.socketpair
    internal = threading.local()
    def own_pair(*args, **kwargs):
        internal.pair = True
        try: return native_pair(*args, **kwargs)
        finally: internal.pair = False
    def fixture_connect(sock, address):
        assert address[0] == '127.0.0.1' and (address[1] in {24685, 24686} or getattr(internal, 'pair', False))
        return native_connect(sock, address)
    monkeypatch.setattr(socket, 'socketpair', own_pair)
    monkeypatch.setattr(socket.socket, 'connect', fixture_connect)
    upstream_session = requests.Session(); upstream_session.trust_env = False

    class Adapter:
        def get_stream_response(self, path, range_header=None):
            assert path == '/synthetic.wav' and range_header is None
            response = upstream_session.get('http://127.0.0.1:24686/synthetic.wav', stream=True, timeout=(1, 5))
            resources['opened'] += 1
            close = response.close
            def closed():
                resources['closed'] += 1
                close()
            response.close = closed
            return response
    monkeypatch.setattr(media.StorageEngine, 'get_adapter', lambda *args: Adapter())
    upstream = ThreadingHTTPServer(('127.0.0.1', 24686), SlowSource)
    upstream.daemon_threads = True
    upstream_worker = threading.Thread(target=upstream.serve_forever, daemon=True)
    upstream_worker.start()
    samples = []
    session = requests.Session(); session.trust_env = False

    def get(label, path, method='GET', extra=None, timeout=1):
        complete = state['completed'][label] = threading.Event()
        start = time.perf_counter()
        response = session.request(method, 'http://127.0.0.1:24685' + path,
                                   headers={**(extra or {}),'X-Fixture-Request':label}, timeout=timeout)
        # The last Content-Length byte can precede ASGI completion. Finish the
        # previous request before reusing its HTTP/1 connection in this fixture.
        assert complete.wait(1), 'fixture ASGI request did not finish after body'
        samples.append({'case': label, 'elapsed_ms': round((time.perf_counter()-start)*1000, 3),
            'status': response.status_code, 'bytes': len(response.content),
            'while_stream_held': held.is_set() and not release.is_set(),
            'headers': {k: response.headers[k] for k in ('Content-Type', 'Content-Length',
                'Cache-Control', 'ETag', 'Content-Range') if k in response.headers},
            'sha256': hashlib.sha256(response.content).hexdigest(),
            'business_code': response.json()['code'] if response.headers.get('Content-Type','').startswith('application/json') else None})
        return response

    try:
        for adapter_type in (PreviousDispatch, ShareArtworkASGI):
            held.clear(); release.clear()
            with http_server(adapter_type(application)) as state:
                label = adapter_type.__name__
                normal = get(label + '-normal-control', cover)
                assert normal.status_code == 200 and normal.content == image
                try:
                    slow = session.get('http://127.0.0.1:24685' + stream_path, stream=True, timeout=(1, 5))
                except requests.RequestException:
                    pytest.fail(str({'adapter': label,'held':held.is_set(),'resources':resources,'asgi_trace':state['trace']}))
                assert slow.status_code == 200 and held.wait(1)
                try:
                    if adapter_type is PreviousDispatch:
                        start = time.perf_counter()
                        with pytest.raises(requests.exceptions.ReadTimeout):
                            get('before-held-cover', cover, timeout=.3)
                        samples.append({'case':'before-held-cover', 'exception':'ReadTimeout',
                            'elapsed_ms': round((time.perf_counter()-start)*1000,3),
                            'status':None, 'body_received':False, 'while_stream_held':True})
                        valid = get('before-held-share-control', share_cover)
                        assert valid.status_code == 200 and valid.content == image
                    else:
                        for kind, path in [('db',cover), ('disk',disk_cover)]:
                            cache.clear_cover_path_cache()
                            cold = get(kind+'-cold-held', path, extra=headers)
                            warm = get(kind+'-warm-held', path)
                            assert cold.status_code == warm.status_code == 200
                            assert cold.content == warm.content == image
                            assert cold.headers['Content-Length'] == str(len(image))
                            assert 'max-age=2592000' in cold.headers['Cache-Control']
                            conditional = get(kind+'-conditional-held', path, extra={'If-None-Match':cold.headers['ETag']})
                            assert conditional.status_code == 304 and conditional.content == b''
                            head = get(kind+'-head-held', path, method='HEAD')
                            assert head.status_code == 200 and head.content == b''
                            assert head.headers['Content-Length'] == str(len(image))
                            partial = get(kind+'-range-held', path, extra={'Range':'bytes=0-7'})
                            assert partial.status_code == 206 and partial.content == image[:8]
                            assert partial.headers['Content-Range'] == f'bytes 0-7/{len(image)}'
                        missing = get('missing-held', '/api/library/covers/'+'0'*64)
                        assert missing.status_code == 404 and missing.content == b'Cover not found'
                        shared = get('share-held', share_cover)
                        assert shared.status_code == 200 and shared.content == image
                        assert shared.headers['Cache-Control'] == 'no-store'
                        wrong = get('wrong-song-held', share_cover+'?songId=999999')
                        forged = get('forged-held', '/api/shares/invalid/cover')
                        assert wrong.status_code == forged.status_code == 403
                        assert not release.is_set()
                finally:
                    release.set()
                    assert slow.content == audio  # original stream length/bytes, no media rewrite
                    slow.close()
                if adapter_type is ShareArtworkASGI:
                    clock['now'] = created['expiresAt']
                    expired = get('share-exact-expiry', share_cover)
                    assert expired.status_code == 410 and expired.headers['Cache-Control'] == 'no-store'
                    with application.app_context():
                        replacement = io.BytesIO()
                        Image.new('RGB', (32,32), 'blue').save(replacement, 'PNG')
                        updated = persist_asset(replacement.getvalue(), 'image/png')
                        updated_id = updated.id
                        db.session.commit()
                    changed = get('new-cover-id', '/api/library/covers/'+updated_id)
                    assert changed.status_code == 200 and changed.content == replacement.getvalue()
                    unchanged = get('old-content-id', cover)
                    assert unchanged.content == image
                    (directory / (disk_id + '.png')).unlink()  # no retained send_file handle
                    removed = get('removed-file', disk_cover)
                    assert removed.status_code == 404
    finally:
        release.set()
        upstream.shutdown(); upstream.server_close(); upstream_worker.join(2)
        session.close(); upstream_session.close()
        with application.app_context():
            db.session.remove(); db.engine.dispose()
    assert not upstream_worker.is_alive()
    assert resources['closed'] >= resources['opened'] == 2
    assert ('fixture-user',False) in seen_users and any(anonymous for _, anonymous in seen_users)
    fixed_held = [s for s in samples if s['while_stream_held'] and not s['case'].startswith(('before-', 'Previous'))]
    assert fixed_held and all(s['elapsed_ms'] < 1000 for s in fixed_held)
    report = {'passed':True, 'transport':'real loopback HTTP -> uvicorn/h11 -> production adapter -> Flask/SQLite/send_file; media -> controlled HTTP source',
        'deadline_ms':1000, 'baseline_timeout_ms':300, 'samples':samples,
        'cold_definition':'application path cache cleared; OS disk cache not controlled',
        'upstream_resources':resources, 'test_servers_stopped':True,
        'private_storage_accessed':False, 'preview_imported_or_restarted':False,
        'flask_identity_hook_preserved':True, 'stream_bytes_verified':len(audio),
        'limits':'Local synthetic measurements prove queue isolation, not the unique cause of the live modal spinner or external network latency.'}
    Path(__file__).with_name('playlist-cover-queue-http.json').write_text(json.dumps(report,indent=2),encoding='utf-8')


def scope(path, method='GET'):
    return {'type':'http','http_version':'1.1','method':method,'path':path,'query_string':b'',
        'headers':[], 'server':('fixture',80),'client':('fixture',1),'scheme':'http','root_path':''}


@pytest.mark.parametrize('failure', ['none','iteration','send'])
def test_lane_closes_wsgi_iterable_on_its_worker(failure):
    closed = []
    worker = []
    class Body:
        def __iter__(self):
            if failure == 'iteration': raise ValueError('fixture iteration failure')
            yield b'123456'  # adapter must retain its original Content-Length truncation
        def close(self): closed.append(threading.get_ident())
    def wsgi(environ, start):
        worker.append(threading.get_ident())
        start('200 OK',[('Content-Length','3')])
        return Body()
    async def scenario():
        sent=[]
        async def receive(): return {'type':'http.request','body':b''}
        async def send(message):
            if failure == 'send': raise ValueError('fixture disconnected send')
            sent.append(message)
        operation = ShareArtworkASGI(wsgi)(scope('/api/library/covers/fixture'), receive, send)
        if failure == 'none':
            await operation
            assert b''.join(m.get('body',b'') for m in sent) == b'123'
        else:
            with pytest.raises(ValueError): await operation
    asyncio.run(scenario())
    assert len(worker) == 1 and closed == worker and worker[0] != threading.get_ident()


def test_cancellation_keeps_four_cover_slots_until_cleanup_and_share_lane_independent():
    release = threading.Event(); lock = threading.Lock()
    state = {'active':0,'peak':0,'closed':0}
    class Body:
        def __iter__(self): return iter(())
        def close(self):
            with lock: state['closed'] += 1
    def wsgi(environ,start):
        if environ['PATH_INFO'].startswith('/api/library/covers/'):
            with lock:
                state['active'] += 1
                state['peak'] = max(state['peak'], state['active'])
            try: assert release.wait(3)
            finally:
                with lock: state['active'] -= 1
        start('200 OK',[('Content-Length','0')]); return Body()
    async def scenario():
        app = ShareArtworkASGI(wsgi)
        async def receive(): return {'type':'http.request','body':b''}
        async def send(message): pass
        tasks=[asyncio.create_task(app(scope('/api/library/covers/'+str(n)),receive,send)) for n in range(4)]
        deadline=time.monotonic()+2
        while state['active'] < 4 and time.monotonic() < deadline: await asyncio.sleep(.005)
        assert state['active'] == 4
        for task in tasks: task.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)
        extra=[asyncio.create_task(app(scope('/api/library/covers/'+str(n)),receive,send)) for n in range(4,6)]
        try:
            await asyncio.wait_for(app(scope('/api/shares/fixture/cover'),receive,send),1)
            await asyncio.sleep(.05)
            assert state['active'] == state['peak'] == 4
            assert all(task.done() for task in extra)  # bounded immediate overload
        finally: release.set()
        await asyncio.gather(*extra)
        deadline=time.monotonic()+1
        while app.lanes['cover'].active and time.monotonic() < deadline:
            await asyncio.sleep(.001)  # cancelled callers' shielded cleanup can finish last
        assert app.lanes['cover'].active == app.lanes['share'].active == 0
        assert not app._artwork_tasks
    try: asyncio.run(scenario())
    finally: release.set()
    assert state == {'active':0,'peak':4,'closed':5}


@pytest.mark.parametrize('path,method', [('/api/library/covers/x','POST'),
    ('/api/library/covers/x/extra','GET'),
    ('/api/player/stream','GET'),('/api/shares/fixture/lyrics','GET')])
def test_dispatch_does_not_expand_to_other_routes(path,method):
    assert ShareArtworkASGI.lane_name(scope(path,method)) == ('media' if path=='/api/player/stream' else 'lyrics' if path.endswith('/lyrics') else 'business')
