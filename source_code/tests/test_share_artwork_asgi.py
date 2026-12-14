"""Real adapter scheduling without sockets, preview imports or private data."""
import asyncio
import json
from pathlib import Path
import threading
import time
from asgiref.testing import ApplicationCommunicator
from asgiref.wsgi import WsgiToAsgi
import pytest
from app.utils.share_artwork_asgi import ShareArtworkASGI


async def request(app, path, received=None):
    scope={'type':'http','http_version':'1.1','method':'GET','path':path,'query_string':b'',
        'headers':[], 'server':('fixture',80),'client':('fixture',1),'scheme':'http','root_path':''}
    conn=ApplicationCommunicator(app,scope)
    await conn.send_input({'type':'http.request','body':b'','more_body':False})
    messages=[]
    while True:
        message=await conn.receive_output(timeout=3)
        messages.append(message)
        if message['type']=='http.response.body' and not message.get('more_body',False):break
    await conn.wait(timeout=3)
    if received is not None:received.set()
    return messages


@pytest.mark.parametrize('slow_path',['/api/shares/fixture/lyrics','/api/shares/fixture/stream'])
def test_adapter_queue_before_after(slow_path):
    async def scenario(adapter_type):
        started=threading.Event(); release=threading.Event(); got=threading.Event()
        def wsgi(environ,start_response):
            if environ['PATH_INFO']==slow_path:
                started.set(); assert release.wait(3)
            start_response('200 OK',[('Content-Type','image/png'),('Content-Length','3')])
            return [b'PNG']
        adapter=adapter_type(wsgi)
        slow=asyncio.create_task(request(adapter,slow_path))
        while not started.is_set():await asyncio.sleep(.001)
        begin=time.perf_counter()
        duration=[]
        async def cover():
            result=await request(adapter,'/api/shares/fixture/cover',got)
            duration.append((time.perf_counter()-begin)*1000)
            return result
        image=asyncio.create_task(cover())
        await asyncio.sleep(.1)
        completed_before_release=got.is_set()
        release.set()
        outputs=await image;await slow
        assert outputs[-2]['body']==b'PNG'
        return {'adapter':adapter_type.__name__,'elapsed_ms':(time.perf_counter()-begin)*1000,
            'cover_response_ms':duration[0],
            'cover_completed_while_task_blocked':completed_before_release,'controlled_hold_ms':100}
    before=asyncio.run(scenario(WsgiToAsgi)); after=asyncio.run(scenario(ShareArtworkASGI))
    assert not before['cover_completed_while_task_blocked'] and after['cover_completed_while_task_blocked']
    path=Path(__file__).with_name('share-cover-asgi-'+slow_path.rsplit('/',1)[-1]+'.json')
    path.write_text(json.dumps({'slow_path':slow_path,'before':before,'after':after,
        'scope':'Actual asgiref adapters; synthetic WSGI app, in-process ASGI messages, no TCP/browser/live preview'},indent=2),encoding='utf-8')


def test_worker_lane_is_bounded():
    async def scenario():
        release=threading.Event(); lock=threading.Lock(); counts={'active':0,'peak':0}
        def wsgi(environ,start_response):
            with lock:
                counts['active']+=1; counts['peak']=max(counts['peak'],counts['active'])
            assert release.wait(3)
            with lock:counts['active']-=1
            start_response('200 OK',[('Content-Length','0')]); return []
        app=ShareArtworkASGI(wsgi)
        pending=[asyncio.create_task(request(app,'/api/shares/fixture/cover')) for _ in range(6)]
        await asyncio.sleep(.1)
        try:assert counts['peak']==4 and counts['active']==4
        finally:release.set()
        await asyncio.gather(*pending)
    asyncio.run(scenario())


@pytest.mark.parametrize('stream_path', ['/api/player/stream', '/api/shares/fixture/stream'])
def test_lyrics_completes_while_audio_iterable_held(stream_path):
    async def scenario():
        started, release = threading.Event(), threading.Event()
        def wsgi(environ, start_response):
            start_response('200 OK', [('Content-Type', 'application/octet-stream')])
            if environ['PATH_INFO'] == stream_path:
                def audio():
                    yield b'audio'
                    started.set()
                    assert release.wait(3)
                    yield b'end'
                return audio()
            return [b'lyrics']
        adapter = ShareArtworkASGI(wsgi)
        held = asyncio.create_task(request(adapter, stream_path))
        try:
            while not started.is_set():
                await asyncio.sleep(.001)
            result = await request(adapter, '/api/shares/fixture/lyrics')
            assert result[-2]['body'] == b'lyrics'
            assert not held.done()
        finally:
            release.set()
            await held
            for lane in adapter.lanes.values():
                lane.executor.shutdown(wait=True)
    asyncio.run(scenario())
