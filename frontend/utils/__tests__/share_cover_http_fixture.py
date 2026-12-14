"""Finite actual ASGI/HTTP fixture. Only generated PNG/WAV and disposable DB."""
import base64
from contextlib import redirect_stdout
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
from unittest.mock import patch
import wave

os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'
os.environ['MUSECENTER_HEALTH_MONITOR'] = '0'
sys.path.insert(0, os.environ['SHARE_BACKEND_SOURCE'])

def forbidden(*a, **k): raise AssertionError('external request forbidden')

with tempfile.TemporaryDirectory(prefix='share-cover-http-', dir=os.environ['SHARE_FIXTURE_TMP']) as directory, redirect_stdout(sys.stderr):
    import requests
    import uvicorn
    from flask import request
    from PIL import Image
    from app import create_app
    from app.extensions import db
    from app.models.media import MediaFile
    from app.models.storage import StorageSource
    from app.models.user import User
    from app.models.song_share import SongShare
    from app.services import song_share_service as shares, lyrics_service
    from app.services.song_cover_service import persist_asset
    from app.utils.cache import save_lyrics_file
    from app.utils.jwt import encode_token
    from app.utils.share_artwork_asgi import ShareArtworkASGI
    from config import Config
    root = Path(directory)
    class Isolated(Config):
        TESTING=True
        RATELIMIT_ENABLED=False
        SECRET_KEY='synthetic-cover-http-only'
        JWT_SECRET_KEY=SECRET_KEY
        SQLALCHEMY_DATABASE_URI='sqlite:///'+(root/'fixture.db').as_posix()
        CACHE_DIR=str(root/'cache')
    app=create_app(Isolated)
    entered,release=threading.Event(),threading.Event()
    control={'hold':None,'cover_delay_ms':0}
    @app.before_request
    def controlled_delay():
        if request.path.endswith('/cover') and control['cover_delay_ms']:
            time.sleep(control['cover_delay_ms']/1000)
        if control['hold'] and request.path.endswith('/'+control['hold']):
            entered.set()
            if not release.wait(5): raise RuntimeError('controlled hold not released')
    clock={'now':1800000000}
    shares.now_epoch=lambda:clock['now']
    lyrics_service.syncedlyrics.search=forbidden
    def png(color):
        output=io.BytesIO();Image.new('RGB',(16,16),color).save(output,format='PNG');return output.getvalue()
    red,blue=png('red'),png('blue')
    output=io.BytesIO()
    with wave.open(output,'wb') as wav:
        wav.setnchannels(1);wav.setsampwidth(1);wav.setframerate(8000);wav.writeframes(b'\x80'*(179*8000))
    (root/'synthetic.wav').write_bytes(output.getvalue())
    with app.app_context():
        assert 'config_local' not in sys.modules and 'health_scheduler' not in app.extensions
        source=StorageSource(id='synthetic',type='local',name='Fixture',status='connected');source.config={'path':directory}
        user=User(id='cover-fixture',role='user',nickname='Synthetic Sharer')
        song=MediaFile(source_id=source.id,file_path='/synthetic.wav',title='Synthetic Song',artist='Synthetic Artist',duration=179,mime_type='audio/wav')
        song.manual_cover_id=persist_asset(red,'image/png').id
        song.manual_lyrics_id=save_lyrics_file('[00:00.00]start\n[01:01.00]minute')
        db.session.add_all([source,user,song]);db.session.commit();song_id=str(song.id)
        created=app.test_client().post('/api/shares',headers={'Authorization':'Bearer '+encode_token(user.id)},json={'songId':song_id}).json['data']
    server=uvicorn.Server(uvicorn.Config(ShareArtworkASGI(app),host='127.0.0.1',port=48773,log_level='warning',lifespan='off'))
    thread=threading.Thread(target=server.run,daemon=True)
    def out(value):sys.__stdout__.write(json.dumps(value)+'\n');sys.__stdout__.flush()
    with patch.object(requests.sessions.Session,'request',forbidden):
        thread.start()
        for _ in range(200):
            if server.started:break
            if not thread.is_alive():raise RuntimeError('test port48773 startup failed; no replacement port selected')
            time.sleep(.01)
        assert server.started
        out({'ready':True,'created':created,'red_sha256':hashlib.sha256(red).hexdigest(),'blue_sha256':hashlib.sha256(blue).hexdigest(),'epoch':clock['now']})
        try:
            for number,line in enumerate(sys.stdin):
                assert number<60
                item=json.loads(line);command=item['control']
                if command=='close':break
                if command=='hold':
                    control['hold']=item['kind'];entered.clear();release.clear()
                elif command=='entered':assert entered.wait(3)
                elif command=='release':control['hold']=None;release.set()
                elif command=='delay':control['cover_delay_ms']=item['ms']
                elif command in ('replace','clear','revoke','rows','expire'):
                    with app.app_context():
                        song=db.session.get(MediaFile,int(song_id))
                        if command=='replace':
                            song.manual_cover_id=persist_asset(blue,'image/png').id
                            song.cover_mode='manual'
                        if command=='clear':song.cover_mode='cleared'
                        if command=='revoke':db.session.delete(db.session.get(SongShare,created['shareId']))
                        if command=='expire':clock['now']=created['expiresAt']
                        if command=='rows':
                            rows=SongShare.query.all();out({'count':len(rows),'expiresAt':rows[0].expires_at if rows else None});continue
                        db.session.commit()
                else:raise AssertionError(command)
                out({'ok':True})
        finally:
            release.set();server.should_exit=True;thread.join(timeout=5);assert not thread.is_alive()
            with app.app_context():db.session.remove();db.engine.dispose()
