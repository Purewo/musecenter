"""Synthetic cache/images and controlled task delays; actual WSGI responses."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
import os
from pathlib import Path
import socket
import threading
import time
from unittest.mock import Mock

from PIL import Image
import pytest
from sqlalchemy import event
from app.extensions import db
from app.models.media import MediaFile
from app.models.song_share import SongShare
from app.models.storage import StorageSource
from app.services import song_share_service as shares
from app.services import lyrics_service, song_share_media
from app.services.song_cover_service import persist_asset
from app.utils import cache


def png(color):
    out=io.BytesIO()
    Image.new('RGB',(16,16),color).save(out,format='PNG')
    return out.getvalue()


@pytest.fixture(autouse=True)
def isolated(app, tmp_path, monkeypatch, request):
    clock={'now':1800000000}
    loop=None
    if request.node.name=='test_actual_flask_through_artwork_asgi':
        import asyncio
        # Windows creates its own event-loop wakeup socketpair here, before
        # forbidding outbound requests. No HTTP listener/client is involved.
        loop=asyncio.new_event_loop()
        clock['_loop']=loop
    monkeypatch.setattr(shares,'now_epoch',lambda:clock['now'])
    monkeypatch.setitem(app.config,'CACHE_DIR',str(tmp_path/'cache'))
    monkeypatch.setattr(socket.socket,'connect',lambda *a,**k:pytest.fail('network forbidden'))
    cache.clear_cover_path_cache()
    yield clock
    if loop:loop.close()


@pytest.fixture
def make(client, auth_headers):
    def factory(kind='db'):
        raw=png('purple')
        source=StorageSource(id='cover-fixture',type='local',name='Fixture',status='connected',config_json='{}')
        song=MediaFile(source_id=source.id,file_path='/synthetic.wav',title='Synthetic',artist='Fixture')
        db.session.add_all([source,song])
        if kind=='db':
            song.manual_cover_id=persist_asset(raw,'image/png').id
        else:
            song.cover_id=hashlib.md5(raw).hexdigest()
            directory=Path(cache.get_cache_root())/('embedded/songs' if kind=='file' else 'legacy/deep')
            directory.mkdir(parents=True,exist_ok=True)
            (directory/(song.cover_id+'.png')).write_bytes(raw)
        db.session.commit()
        body=client.post('/api/shares',headers=auth_headers,json={'songId':str(song.id)}).json['data']
        return song,body,raw
    return factory


def test_cold_hot_before_after_and_actual_wire(client,make,monkeypatch):
    song,created,raw=make('file')
    root=Path(cache.get_cache_root())
    for n in range(40): (root/f'a{n:03}').mkdir()
    walk=os.walk
    # Controlled slow directory enumeration, not an assumed production latency.
    visited=[]
    def delayed(path):
        for row in sorted(walk(path),key=lambda x:x[0]):
            visited.append(row[0]); time.sleep(.001); yield row
    monkeypatch.setattr(cache.os,'walk',delayed)
    def old_lookup():
        for directory,_,files in cache.os.walk(str(root)):
            for ext in cache.COVER_EXTENSIONS:
                name=song.cover_id+'.'+ext
                if name in files:return os.path.join(directory,name)
    samples=[]
    for temperature in ('cold','hot','hot'):
        cache.clear_cover_path_cache() if temperature=='cold' else None
        visited.clear(); start=time.perf_counter(); old_lookup(); before=(time.perf_counter()-start)*1000
        before_walks=len(visited)
        visited.clear(); start=time.perf_counter(); path=cache.get_cover_absolute_path(song.cover_id); after=(time.perf_counter()-start)*1000
        assert Path(path).read_bytes()==raw and not visited and before_walks>=40
        samples.append({'temperature':temperature,'before_lookup_ms':before,'after_lookup_ms':after,'before_directories':before_walks,'after_directories':0})
    records=[]
    for temperature in ('cold','hot','hot'):
        if temperature=='cold':cache.clear_cover_path_cache()
        for kind,path in [('detail','/api/shares/'+created['shareToken']),('image',created['song']['coverUrl'])]:
            start=time.perf_counter(); response=client.get(path); wire=response.get_data(); elapsed=(time.perf_counter()-start)*1000
            assert response.status_code==200
            if kind=='image':
                assert wire==raw and response.mimetype=='image/png'
            records.append({'temperature':temperature,'segment':kind,'elapsed_ms':elapsed,'http_status':response.status_code,
                'headers':{k:response.headers[k] for k in ['Content-Type','Cache-Control','Referrer-Policy']},
                'body':response.json if kind=='detail' else None,'wire_sha256':hashlib.sha256(wire).hexdigest()})
            response.close()
    Path(__file__).with_name('share-cover-timing.json').write_text(json.dumps({
        'fixture':'40 synthetic directories, generated PNG, 1ms injected delay per os.walk directory; old resolver vs new resolver on same fixture',
        'cold_definition':'empty application path-location cache, not OS disk/page cache or browser/network cache',
        'lookup_samples':samples,'wsgi_samples':records,'transport':'Flask in-process WSGI; no TCP/proxy/browser',
        'limits':'Measured local synthetic work only; not a live blank-image diagnosis or external one-second promise.'},ensure_ascii=False,indent=2),encoding='utf-8')


def test_metadata_projection_avoids_blob(client,make):
    _,created,_=make()
    statements=[]
    def capture(conn,cursor,statement,*a):statements.append(statement)
    event.listen(db.engine,'before_cursor_execute',capture)
    try: assert client.get('/api/shares/'+created['shareToken']).status_code==200
    finally:event.remove(db.engine,'before_cursor_execute',capture)
    asset_queries=[q for q in statements if 'song_cover_asset' in q]
    assert asset_queries and all('song_cover_asset.data' not in q for q in asset_queries)


@pytest.mark.parametrize('kind',['db','file','legacy'])
def test_image_update_conditional_no_stale_cache(client,make,kind):
    song,created,raw=make(kind)
    route=created['song']['coverUrl']
    first=client.get(route); assert first.data==raw; first.close()
    replacement=png('green')
    song.manual_cover_id=persist_asset(replacement,'image/png').id
    db.session.commit()
    result=client.get(route,headers={'If-Modified-Since':'Wed, 31 Dec 2099 23:59:59 GMT','If-None-Match':'*'})
    assert result.status_code==200 and result.data==replacement
    assert result.headers['Cache-Control']=='no-store' and 'ETag' not in result.headers and 'Last-Modified' not in result.headers
    assert client.get(route+'?songId='+str(song.id)).status_code==200
    assert client.get(route+'?songId='+str(song.id+1)).status_code==403
    result.close()


@pytest.mark.parametrize('kind,status',[('expired',410),('revoked',404),('tampered',403),('creator_disabled',410),('binding',403)])
def test_hot_cache_never_authorizes(client,make,isolated,default_user,kind,status):
    song,created,_=make('file'); route=created['song']['coverUrl']
    warm=client.get(route); assert warm.status_code==200; warm.close()
    if kind=='expired':isolated['now']=created['expiresAt']
    elif kind=='revoked':db.session.delete(db.session.get(SongShare,created['shareId']))
    elif kind=='tampered':route=route.replace('/cover','forged/cover')
    elif kind=='creator_disabled':default_user.is_active=False
    else:song.file_path='/replaced.wav'
    db.session.commit()
    for method in ('GET','HEAD'):
        response=client.open(route,method=method,headers={'If-Modified-Since':'Wed, 31 Dec 2099 23:59:59 GMT'})
        assert response.status_code==status and response.headers['Cache-Control']=='no-store'
        response.close()


def test_missing_appearing_deleted_and_bounded_locations(client,make):
    song,created,raw=make('file'); path=Path(cache.get_cover_absolute_path(song.cover_id))
    path.unlink()
    missing=client.get(created['song']['coverUrl']); assert missing.status_code==404
    assert client.get('/api/shares/'+created['shareToken']).json['data']['song']['coverUrl'] is None
    path.write_bytes(raw)
    appeared=client.get(created['song']['coverUrl']); assert appeared.data==raw; appeared.close()
    for n in range(520):
        key=hashlib.md5(str(n).encode()).hexdigest()
        candidate=path.parent/(key+'.png');candidate.write_bytes(raw)
        assert cache.get_cover_absolute_path(key)==str(candidate)
    assert len(cache._cover_paths)<=512


@pytest.mark.parametrize('task',['lyrics','media'])
def test_slow_task_does_not_lock_other_wsgi_request(app,client,make,monkeypatch,task):
    _,created,raw=make()
    entered=threading.Event(); release=threading.Event()
    def slow(*a,**kw):
        entered.set()
        assert release.wait(3)
        if task=='lyrics':raise RuntimeError('controlled lyric failure')
        from flask import Response
        return Response(b'fixture',mimetype='audio/wav')
    monkeypatch.setattr(lyrics_service,'read_song_lyrics',slow) if task=='lyrics' else monkeypatch.setattr(song_share_media,'stream_song_share',slow)
    def request():
        with app.test_client() as other:return other.get('/api/shares/'+created['shareToken']+('/lyrics' if task=='lyrics' else '/stream')).status_code
    with ThreadPoolExecutor(max_workers=1) as pool:
        future=pool.submit(request)
        assert entered.wait(2)
        try:
            response=client.get(created['song']['coverUrl'])
            assert response.status_code==200 and response.data==raw and not release.is_set()
            response.close()
        finally:release.set()
        assert future.result(timeout=3)==(502 if task=='lyrics' else 200)


def test_expiry_after_slow_image_read(client,make,monkeypatch,isolated):
    _,created,_=make()
    import app.api.shares as api
    original=api.share_cover_asset
    def delayed(grant):
        result=original(grant); isolated['now']=created['expiresAt']; return result
    monkeypatch.setattr(api,'share_cover_asset',delayed)
    response=client.get(created['song']['coverUrl'])
    assert response.status_code==410 and response.json['data'] is None


def test_actual_flask_through_artwork_asgi(app,make,isolated):
    import asyncio
    from app.utils.share_artwork_asgi import ShareArtworkASGI
    from tests.test_share_artwork_asgi import request
    _,created,raw=make()
    async def run():
        wrapper=ShareArtworkASGI(app)
        messages=await request(wrapper,created['song']['coverUrl'])
        assert messages[0]['status']==200
        assert b''.join(m.get('body',b'') for m in messages)==raw
        isolated['now']=created['expiresAt']
        expired=await request(wrapper,created['song']['coverUrl'])
        assert expired[0]['status']==410
    isolated['_loop'].run_until_complete(run())
