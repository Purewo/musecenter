"""Finite real HTTP/SQLite, fixture-only upstreams. No preview imports/browser."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import hashlib
import json
from pathlib import Path
import threading
import time
import wave

from asgiref.wsgi import WsgiToAsgi
from flask import has_request_context, request
from sqlalchemy import event
import requests
import uvicorn
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.user import User
from app.models.playlist import Playlist
from app.models.storage import StorageSource
from app.services import song_share_media as media, lyrics_service as lyrics, song_share_service as shares
from app.utils.jwt import encode_token
from app.utils.share_artwork_asgi import ShareArtworkASGI
from config import Config


@contextmanager
def listener(adapter):
    server=uvicorn.Server(uvicorn.Config(adapter,host='127.0.0.1',port=24687,
        http='h11',lifespan='off',access_log=False,log_config=None,log_level='critical'))
    thread=threading.Thread(target=server.run,daemon=True); thread.start()
    try:
        deadline=time.monotonic()+3
        while not server.started and thread.is_alive() and time.monotonic()<deadline: time.sleep(.01)
        assert server.started, 'test port 24687 busy/start failed; do not kill or select another port'
        yield
    finally:
        server.should_exit=True; thread.join(5)
    assert not thread.is_alive()


def http(path,headers=None,timeout=2):
    with requests.Session() as session:
        session.trust_env=False
        return session.get('http://127.0.0.1:24687'+path,
            headers={'Connection':'close',**(headers or {})},timeout=timeout)


def test_real_refreshes_during_media_cache_and_lyrics(tmp_path,monkeypatch):
    class C(Config):
        TESTING=True
        SECRET_KEY=JWT_SECRET_KEY='isolated-refresh-key'
        SQLALCHEMY_DATABASE_URI='sqlite:///'+(tmp_path/'db.sqlite').as_posix()
        CACHE_DIR=str(tmp_path/'cache')
        HEALTH_MONITOR_ENABLED=False
        RATELIMIT_ENABLED=False
    app=create_app(C)
    raw=io.BytesIO()
    with wave.open(raw,'wb') as out:
        out.setnchannels(1); out.setsampwidth(1); out.setframerate(8000); out.writeframes(b'\x80'*160000)
    audio=raw.getvalue()
    clock={'now':1800000000}
    monkeypatch.setattr(shares,'now_epoch',lambda:clock['now'])
    with app.app_context():
        users=[User(id='refresh-a',nickname='A',role='user'),User(id='refresh-b',nickname='B',role='user')]
        source=StorageSource(id='fixture',type='webdav',name='Fixture',status='connected',config_json='{}')
        song=MediaFile(source_id='fixture',file_path='/synthetic.wav',title='Fixture',artist='Singer',mime_type='audio/wav',file_size=len(audio))
        db.session.add_all(users+[source,song]); db.session.commit()
        song_id=str(song.id)
        auth=[{'Authorization':'Bearer '+encode_token(u.id,'user')} for u in users]
        for u in users: db.session.add(Playlist(id=u.id,name=u.id,user_id=u.id))
        db.session.commit()
        created=app.test_client().post('/api/shares',headers=auth[0],json={'songId':song_id}).json['data']
        sql=[]; lock=threading.Lock()
        def observed(conn,cursor,statement,parameters,context,executemany):
            if has_request_context() and statement.lstrip().upper().startswith('SELECT'):
                # Store categories only, never capabilities/query parameters.
                with lock: sql.append(request.path.split('/')[2])
        event.listen(db.engine,'before_cursor_execute',observed)
    closed_resources=set()
    release=threading.Event(); entered={'media':0,'lyrics':0}; counts={'open':0,'closed':0}
    class Source(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_GET(self):
            kind='lyrics' if self.path=='/lyrics' else 'media'
            with lock: entered[kind]+=1
            if kind=='lyrics':
                assert release.wait(25)
                body=b'[00:00.00] Fixture\n[00:10.00] Next'
                self.send_response(200); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)
                return
            range_header=self.headers.get('Range'); start,end=0,len(audio)-1; status=200
            if range_header:
                left,right=range_header[6:].split('-'); start=int(left); end=int(right) if right else end
                if start>=len(audio):
                    self.send_response(416); self.send_header('Content-Range',f'bytes */{len(audio)}'); self.send_header('Content-Length','0'); self.end_headers(); return
                status=206
            body=audio[start:end+1]
            self.send_response(status); self.send_header('Content-Length',str(len(body))); self.send_header('Accept-Ranges','bytes')
            if status==206:self.send_header('Content-Range',f'bytes {start}-{end}/{len(audio)}')
            self.end_headers()
            try:
                self.wfile.write(body[:65536]); self.wfile.flush()
                assert release.wait(25)
                self.wfile.write(body[65536:]); self.wfile.flush()
            except (BrokenPipeError,ConnectionResetError):pass
    upstream=ThreadingHTTPServer(('127.0.0.1',24688),Source); upstream.daemon_threads=True
    thread=threading.Thread(target=upstream.serve_forever,daemon=True); thread.start()
    class Adapter:
        def get_stream_response(self,path,range_header=None):
            assert path=='/synthetic.wav'
            session=requests.Session(); session.trust_env=False
            r=session.get('http://127.0.0.1:24688/audio',headers={'Range':range_header} if range_header else {},stream=True,timeout=(1,25))
            with lock:
                counts['open']+=1
                resource_id=counts['open']
            native=r.close
            def close():
                with lock:
                    counts['closed']+=1
                    closed_resources.add(resource_id)
                native(); session.close()
            r.close=close
            return r
    def provider(*args,**kwargs):
        with requests.Session() as session:
            session.trust_env=False
            return session.get('http://127.0.0.1:24688/lyrics',timeout=25).text
    monkeypatch.setattr(media.StorageEngine,'get_adapter',lambda *args:Adapter())
    monkeypatch.setattr(lyrics.syncedlyrics,'search',provider)
    ordinary=f'/api/player/stream?id={song_id}&mode=proxy'
    share='/api/shares/'+created['shareToken']
    report={'rounds':[],'baseline':{},'private_storage_accessed':False}
    try:
        # Negative control, actual default adapter and same Flask DB/routes.
        with listener(WsgiToAsgi(app)), ThreadPoolExecutor(1) as pool:
            job=pool.submit(http,ordinary,None,25)
            deadline=time.monotonic()+3
            while entered['media']<1 and time.monotonic()<deadline:time.sleep(.01)
            start=time.perf_counter()
            try:
                http('/api/home/new',auth[0],.3)
                assert False,'baseline did not queue'
            except requests.exceptions.ReadTimeout:
                report['baseline']={'status':None,'body_received':False,'elapsed_ms':(time.perf_counter()-start)*1000}
            finally:release.set()
            assert job.result().content==audio
        release.clear(); entered.update(media=0,lyrics=0)
        # This fixture holds all slow operations over 10 seconds to probe lane
        # isolation. Give its lyric waiters 20 seconds; production's six-second
        # timeout/retry contract is covered in test_share_lyrics. Ordinary and
        # share reads of the same song now intentionally coalesce upstream.
        app.extensions['lyrics_coordinator'] = lyrics.LyricsCoordinator(wait_seconds=20)
        adapter=ShareArtworkASGI(app)
        with listener(adapter), ThreadPoolExecutor(16) as pool:
            media_jobs=[pool.submit(http,p,None,25) for p in [ordinary,ordinary+'&complete=1',share+'/stream']]
            lyric_jobs=[pool.submit(http,p,None,25) for p in [share+'/lyrics','/api/lyrics/fetch?trackId='+song_id,
                '/api/lyrics/search?trackName=Fixture','/api/lyrics/search?trackName=Other']]
            deadline=time.monotonic()+3
            while (entered['media']<3 or entered['lyrics']<3 or adapter.lanes['lyrics'].active<4) and time.monotonic()<deadline:time.sleep(.01)
            assert entered=={'media':3,'lyrics':3}
            assert adapter.lanes['lyrics'].active==4
            started=time.monotonic()
            for number in range(3):
                while time.monotonic()-started<number*5.1:time.sleep(.01)
                paths=['/api/home/new','/api/library/songs','/api/playlists/','/api/auth/me','/api/health','/api/search/suggest?q=Fixture']
                def checked(path):
                    start=time.perf_counter(); r=http(path,auth[number%2]); elapsed=(time.perf_counter()-start)*1000
                    body=r.json(); assert r.status_code==200 and body['code']==20000 and body['data'] is not None
                    if path=='/api/auth/me': assert body['data']['user']['id']==('refresh-a' if number%2==0 else 'refresh-b')
                    if path in {'/api/home/new','/api/library/songs'}:assert body['data']['list'][0]['title']=='Fixture'
                    if path=='/api/playlists/':assert [p['id'] for p in body['data']]==['refresh-a' if number%2==0 else 'refresh-b']
                    if path.startswith('/api/search/'):assert 'Fixture' in json.dumps(body['data'])
                    assert elapsed<2000
                    return {'path':path,'status':r.status_code,'code':body['code'],'elapsed_ms':elapsed,'body_sha256':hashlib.sha256(r.content).hexdigest(),'expected_fixture_body_verified':True}
                results=list(pool.map(checked,paths))
                assert not any(j.done() for j in media_jobs+lyric_jobs)
                report['rounds'].append({'number':number+1,'since_hold_seconds':time.monotonic()-started,'long_tasks_unfinished':True,'responses':results,'sql_selects_so_far':len(sql)})
            r=http('/api/lyrics/search?trackName=overload'); assert r.status_code==503 and r.json()['code']==50300
            fourth=pool.submit(http,ordinary,None,25)
            deadline=time.monotonic()+2
            while adapter.lanes['media'].active<4 and time.monotonic()<deadline:time.sleep(.01)
            start=time.perf_counter(); r=http(ordinary); elapsed=(time.perf_counter()-start)*1000
            assert r.status_code==503 and elapsed<2000
            report['overload']={'media_status':503,'lyrics_status':503,'media_ms':elapsed,'queue_capacity':0}
            assert http('/api/home/new',auth[0]).json()['data']['list'][0]['title']=='Fixture'
            assert http(share).status_code==200
            assert http('/api/library/covers/'+'0'*64).status_code==404
            report['saturated_lane_controls']={'business':200,'share_metadata':200,'cover_missing':404}
            release.set()
            for job in media_jobs+[fourth]:assert job.result().content==audio
            for job in lyric_jobs:assert job.result().json()['code']==20000
            for header,status in [(None,200),('bytes=0-7',206),('bytes=999999-',416)]:
                r=http(ordinary,{'Range':header} if header else None); assert r.status_code==status
                if status==206:assert r.content==audio[:8] and r.headers['Content-Length']=='8'
                if status==200:assert r.content==audio
                if status==416:assert r.content==b''
            with requests.Session() as session:
                session.trust_env=False
                for path in [ordinary,share+'/stream']:
                    head=session.head('http://127.0.0.1:24687'+path,headers={'Connection':'close'},timeout=2)
                    assert head.status_code==200 and head.content==b'' and head.headers['Content-Length']==str(len(audio))
            for _ in range(3):
                with requests.Session() as session:
                    session.trust_env=False
                    r=session.get('http://127.0.0.1:24687'+ordinary,stream=True,timeout=2); r.close()
                assert http('/api/auth/me',auth[1]).json()['data']['user']['id']=='refresh-b'
            clock['now']=created['expiresAt']; assert http(share+'/stream').status_code==410
            clock['now']=1800000000
            from app.models.song_share import SongShare
            with app.app_context():
                db.session.query(SongShare).delete(); db.session.commit()
            assert http(share+'/stream').status_code==404
            deadline=time.monotonic()+3
            while adapter._artwork_tasks and time.monotonic()<deadline:time.sleep(.01)
            assert not adapter._artwork_tasks and all(l.active==0 for l in adapter.lanes.values())
            report.update(sql_select_count=len(sql),sql_categories=sorted(set(sql)),slots_recovered=True,range_statuses=[200,206,416],share_expiry_status=410,share_revoked_status=404)
        for lane in adapter.lanes.values():lane.executor.shutdown(wait=True)
    finally:
        release.set(); upstream.shutdown(); upstream.server_close(); thread.join(2)
        with app.app_context():db.session.remove(); db.engine.dispose()
    assert len(closed_resources)==counts['open'] and not thread.is_alive()
    counts['distinct_closed']=len(closed_resources)
    report.update(passed=True,upstream_resources=counts,servers_stopped=True)
    Path(__file__).with_name('refresh-concurrency-http.json').write_text(json.dumps(report,indent=2),encoding='utf8')


def test_deadline_keeps_actual_worker_slot_and_business_overload():
    release=threading.Event()
    def wsgi(environ,start):
        assert release.wait(3)
        start('200 OK',[('Content-Length','0')]); return []
    async def scenario():
        app=ShareArtworkASGI(wsgi)
        app.response_deadlines['business']=.05
        async def one():
            messages=[]; received=False
            async def receive():
                nonlocal received
                if not received:
                    received=True; return {'type':'http.request','body':b''}
                await asyncio.Event().wait()
            async def send(message):messages.append(message)
            await app({'type':'http','http_version':'1.1','method':'GET','path':'/api/health',
                'query_string':b'','headers':[],'server':('fixture',80),'client':('fixture',1),'scheme':'http','root_path':''},receive,send)
            return messages[0]['status']
        try:
            assert await asyncio.gather(*(one() for _ in range(8)))==[504]*8
            assert app.lanes['business'].active==8
            assert await one()==503
        finally:release.set()
        deadline=time.monotonic()+2
        while app._artwork_tasks and time.monotonic()<deadline:await asyncio.sleep(.005)
        assert not app._artwork_tasks and app.lanes['business'].active==0
        for lane in app.lanes.values():lane.executor.shutdown(wait=True)
    asyncio.run(scenario())
