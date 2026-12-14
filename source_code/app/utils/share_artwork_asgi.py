"""Bounded independent business, media, lyrics and artwork WSGI lanes."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
import re
import threading
import logging
from asgiref.sync import sync_to_async
from asgiref.wsgi import WsgiToAsgi, WsgiToAsgiInstance

_path = re.compile(r'^/api/shares/[^/]+(?:/(?:cover|avatar))?/?$')
_media_path = re.compile(r'^/api/(?:player/stream|shares/[^/]+/stream)/?$')
_lyrics_path = re.compile(r'^/api/(?:lyrics/(?:fetch|search)|shares/[^/]+/lyrics)/?$')
_cover_path = re.compile(r'^/api/library/covers/[^/]+/?$')
logger = logging.getLogger(__name__)


class _ClientDisconnected(OSError):
    pass


class _ArtworkInstance(WsgiToAsgiInstance):
    def __init__(self, wsgi_app, executor, disconnected=None):
        super().__init__(wsgi_app)
        self.executor = executor
        self.disconnected = disconnected or threading.Event()

    async def run_wsgi_app(self, body):
        return await sync_to_async(self._run_wsgi_app, thread_sensitive=False,
                                   executor=self.executor)(body)

    def _run_wsgi_app(self, body):
        # asgiref 3.8.1's original synchronous implementation handles environ,
        # streaming and Content-Length; do not copy media logic. It does not
        # close the returned WSGI iterable, including on Content-Length break.
        # Close it on this same worker even when iteration/send raises.
        application = self.wsgi_application
        responses = []

        def tracked(environ, start_response):
            environ['musecenter.client_disconnected'] = self.disconnected
            response = application(environ, start_response)
            responses.append(response)
            def checked():
                iterator = iter(response)
                while True:
                    if self.disconnected.is_set():
                        raise _ClientDisconnected('Client disconnected')
                    try:
                        chunk = next(iterator)
                    except StopIteration:
                        return
                    except Exception:
                        if self.disconnected.is_set():
                            raise _ClientDisconnected('Client disconnected') from None
                        raise
                    if self.disconnected.is_set():
                        raise _ClientDisconnected('Client disconnected')
                    yield chunk
            return checked()

        self.wsgi_application = tracked
        try:
            return WsgiToAsgiInstance.__dict__['run_wsgi_app'].func(self, body)
        finally:
            self.wsgi_application = application
            for response in responses:
                close = getattr(response, 'close', None)
                if close is not None:
                    close()


class _Lane:
    def __init__(self, name, capacity):
        self.capacity = capacity
        self.active = 0
        self.executor = ThreadPoolExecutor(max_workers=capacity, thread_name_prefix=name)


class ShareArtworkASGI:
    """Five per-process bounded pools. No executor/admission waiting queue.

    Slow synchronous I/O cannot be killed safely. Disconnect signals stop delivery
    and close the iterable when I/O returns; capacity stays charged until then.
    """
    def __init__(self, wsgi_app):
        self.wsgi_app = wsgi_app
        self.lanes = {name: _Lane(name, size) for name, size in
                      [('business',8),('media',4),('lyrics',4),('share',4),('cover',4)]}
        self._artwork_tasks = set()
        self.response_deadlines = {'business':30, 'lyrics':30, 'media':21600, 'share':30, 'cover':30}

    @staticmethod
    def lane_name(scope):
        path = scope.get('path','')
        if scope.get('method') in {'GET','HEAD'}:
            if _cover_path.fullmatch(path): return 'cover'
            if _path.fullmatch(path): return 'share'
            if _media_path.fullmatch(path): return 'media'
            if _lyrics_path.fullmatch(path): return 'lyrics'
        return 'business'

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            raise ValueError('HTTP WSGI adapter requires HTTP scope')
        name = self.lane_name(scope)
        lane = self.lanes[name]
        # No await between check and reservation: atomic on the ASGI event loop.
        # No unbounded executor queue, and overload never waits for a slow job.
        if lane.active >= lane.capacity:
            logger.info('request_capacity_rejected lane=%s active=%d capacity=%d', name, lane.active, lane.capacity)
            body = b'{"code":50300,"message":"Server busy; retry later","data":null}'
            await send({'type':'http.response.start','status':503,'headers':[
                (b'content-type',b'application/json'),(b'cache-control',b'no-store'),
                (b'retry-after',b'1'),(b'content-length',str(len(body)).encode())]})
            await send({'type':'http.response.body','body':b'' if scope.get('method')=='HEAD' else body})
            return
        lane.active += 1
        disconnected = threading.Event()
        body_done = asyncio.Event()
        response_started = False
        async def input_body():
            message = await asyncio.wait_for(receive(), timeout=10)
            if message['type'] == 'http.disconnect': disconnected.set()
            if message['type'] == 'http.request' and not message.get('more_body',False): body_done.set()
            return message
        async def output(message):
            nonlocal response_started
            if disconnected.is_set(): raise _ClientDisconnected('Client disconnected')
            if message['type'] == 'http.response.start': response_started = True
            try:
                await send(message)
            except OSError:
                disconnected.set()
                raise _ClientDisconnected('Client disconnected') from None
        async def watch_disconnect():
            await body_done.wait()
            while True:
                message = await receive()
                if message['type'] == 'http.disconnect':
                    disconnected.set()
                    return
                return  # no second body is expected after complete request input
        async def serve():
            watch = asyncio.create_task(watch_disconnect())
            try:
                return await _ArtworkInstance(self.wsgi_app,lane.executor,disconnected)(scope,input_body,output)
            except _ClientDisconnected:
                logger.info('request_closed kind=client_disconnect lane=%s', name)
            finally:
                watch.cancel()
                await asyncio.gather(watch,return_exceptions=True)
        try:
            work = asyncio.create_task(serve())
        except BaseException:
            lane.active -= 1
            raise
        self._artwork_tasks.add(work)
        def finished(task):
            lane.active -= 1
            self._artwork_tasks.discard(task)
            if not task.cancelled(): task.exception()
        work.add_done_callback(finished)
        try:
            return await asyncio.wait_for(asyncio.shield(work),self.response_deadlines[name])
        except asyncio.TimeoutError:
            disconnected.set()
            if response_started:
                # Abort transport, never claim successful EOF for a partial body.
                raise OSError('Response time limit exceeded') from None
            body = b'{"code":50400,"message":"Request timed out","data":null}'
            await send({'type':'http.response.start','status':504,'headers':[
                (b'content-type',b'application/json'),(b'cache-control',b'no-store'),
                (b'content-length',str(len(body)).encode())]})
            await send({'type':'http.response.body','body':b'' if scope.get('method')=='HEAD' else body})
        except asyncio.CancelledError:
            disconnected.set()
            raise
