import asyncio
import json
from sqlalchemy import inspect, text
from app import create_app
from app.extensions import db
from app.services.database_bootstrap import upgrade_schema
from config import Config


def test_incremental_and_empty_migration(tmp_path):
    for previous in (None, '010_search_history'):
        class Isolated(Config):
            TESTING = True
            AUTO_CREATE_SCHEMA = False
            HEALTH_MONITOR_ENABLED = False
            RATELIMIT_ENABLED = False
            WEBDAV_CONFIG = {}
            SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / (str(previous)+'.db')).as_posix()
            CACHE_DIR = str(tmp_path/'cache')
        app = create_app(Isolated)
        with app.app_context():
            if previous:
                upgrade_schema(previous)
                db.session.execute(text("INSERT INTO user(id,nickname,role,is_active) VALUES('keep','Keep','admin',1)"))
                db.session.execute(text("INSERT INTO media_file(id,source_id,file_path,title) VALUES(1,'mock','/mock.mp3','Keep song')"))
                db.session.commit()
            upgrade_schema('011_agent_mcp')
            upgrade_schema('011_agent_mcp')
            assert {'agent_tokens','agent_audit','agent_upload_sessions'} <= set(inspect(db.engine).get_table_names())
            assert db.session.execute(text('SELECT count(*) FROM agent_tokens')).scalar() == 0
            if previous:
                assert db.session.execute(text('SELECT nickname FROM user')).scalar() == 'Keep'
                assert db.session.execute(text('SELECT title FROM media_file')).scalar() == 'Keep song'
            db.session.remove()
            db.engine.dispose()


def test_existing_asgi_adapter_without_network(app, client, owner):
    from app.utils.share_artwork_asgi import ShareArtworkASGI
    from datetime import datetime, timedelta
    secret = client.post('/api/mcp/tokens', headers=owner, json={
        'name':'asgi-test', 'expires_at':(datetime.utcnow()+timedelta(days=1)).isoformat()+'Z'
    }).json['data']['secret']
    adapter = ShareArtworkASGI(app)
    async def run():
        body = json.dumps({'jsonrpc':'2.0','id':1,'method':'ping'}).encode()
        queue = asyncio.Queue()
        await queue.put({'type':'http.request','body':body,'more_body':False})
        output = []
        async def send(message):
            output.append(message)
        scope = {'type':'http','http_version':'1.1','method':'POST','path':'/mcp',
                 'raw_path':b'/mcp','root_path':'','scheme':'http','query_string':b'',
                 'server':('localhost',80),'client':('127.0.0.1',12345),
                 'headers':[(b'host',b'localhost'),(b'content-type',b'application/json'),
                            (b'authorization',('Bearer '+secret).encode()),
                            (b'accept',b'application/json, text/event-stream'),
                            (b'content-length',str(len(body)).encode())]}
        await asyncio.wait_for(adapter(scope, queue.get, send), 5)
        assert output[0]['status'] == 200
        assert json.loads(b''.join(m.get('body',b'') for m in output))['result'] == {}
    try:
        asyncio.run(run())
    finally:
        for lane in adapter.lanes.values():
            lane.executor.shutdown(wait=True)
