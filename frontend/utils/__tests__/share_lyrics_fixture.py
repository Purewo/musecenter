"""Synthetic shared-lyrics WSGI bridge. No TCP/provider/private storage access."""
import base64
from contextlib import redirect_stdout
import io
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
from unittest.mock import patch
import wave

os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'
os.environ['MUSECENTER_HEALTH_MONITOR'] = '0'
sys.path.insert(0, os.environ['SHARE_BACKEND_SOURCE'])
def forbidden(*args, **kwargs): raise AssertionError('external network forbidden')
with tempfile.TemporaryDirectory(prefix='share-lyrics-core-') as directory, patch.object(socket.socket,'connect',forbidden), patch.object(socket,'getaddrinfo',forbidden), redirect_stdout(sys.stderr):
    from app import create_app
    from app.extensions import db
    from app.models.media import MediaFile
    from app.models.storage import StorageSource
    from app.models.user import User
    from app.models.song_share import SongShare
    from app.services import lyrics_service as lyrics
    from app.services import song_share_service as shares
    from app.utils.cache import save_lyrics_file
    from app.utils.jwt import encode_token
    from config import Config
    root = Path(directory)
    class Isolated(Config):
        TESTING = True
        RATELIMIT_ENABLED = False
        SECRET_KEY = 'synthetic-lyrics-core-only'
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (root/'isolated.db').as_posix()
        CACHE_DIR = str(root/'cache')
    app = create_app(Isolated)
    app.static_folder = str(root/'static')
    clock = {'now':1800000000}
    shares.now_epoch = lambda: clock['now']
    lyrics.syncedlyrics.search = lambda *args, **kwargs: None
    raw = io.BytesIO()
    with wave.open(raw,'wb') as wav:
        wav.setnchannels(1); wav.setsampwidth(1); wav.setframerate(8000)
        wav.writeframes(b'\x80'*(179*8000))
    (root/'synthetic.wav').write_bytes(raw.getvalue())
    with app.app_context():
        assert 'config_local' not in sys.modules and 'health_scheduler' not in app.extensions
        source = StorageSource(id='synthetic-local',type='local',name='Synthetic',status='connected')
        source.config = {'path':directory}
        user = User(id='synthetic-creator',role='user',nickname='真实合成分享人')
        song = MediaFile(source_id=source.id,file_path='/synthetic.wav',mime_type='audio/wav',duration=179,title='真实合成歌曲',artist='真实合成歌手')
        song.manual_lyrics_id = save_lyrics_file('[00:00.00]起点\n[01:01.00]一分钟\n[01:31.00]新位置')
        db.session.add_all([source,user,song]); db.session.commit()
        client = app.test_client()
        created = client.post('/api/shares',headers={'Authorization':'Bearer '+encode_token(user.id)},json={'songId':str(song.id)}).json['data']
        def output(value): sys.__stdout__.write(json.dumps(value)+'\n'); sys.__stdout__.flush()
        output({'ready':True,'token':created['shareToken'],'songId':str(song.id),'epoch':clock['now'],'expiresAt':created['expiresAt']})
        try:
            for number,line in enumerate(sys.stdin):
                assert number < 80
                item=json.loads(line)
                if item.get('control')=='close': break
                if item.get('control')=='mode':
                    kind=item['value']; assert kind in {'lrc','text','none','failure'}
                    song.manual_lyrics_id=save_lyrics_file('[00:00.00]起点\n[01:01.00]一分钟\n[01:31.00]新位置') if kind=='lrc' else save_lyrics_file('<b>真实原文</b>\n第二句') if kind=='text' else None
                    db.session.commit()
                    def provider(*args, **kwargs):
                        if kind=='failure': raise RuntimeError('private/raw/provider/details')
                        return None
                    lyrics.syncedlyrics.search=provider
                    output({'ok':True}); continue
                if item.get('control')=='expire': clock['now']=created['expiresAt']; output({'ok':True}); continue
                if item.get('control')=='rows': output({'count':SongShare.query.count(),'expiresAt':SongShare.query.first().expires_at}); continue
                response=client.open(item['path'],method=item.get('method','GET'),headers=item.get('headers',{}))
                output({'status':response.status_code,'headers':list(response.headers.items()),'body':base64.b64encode(response.data).decode('ascii')}); response.close()
        finally:
            db.session.remove(); db.engine.dispose()
