"""Finite loopback WSGI fixture: disposable SQLite and synthetic metadata only."""
import contextlib
import json
import os
import socket
import sys
import tempfile
import threading
from unittest.mock import patch
from wsgiref.simple_server import make_server, WSGIRequestHandler

os.environ['MUSECENTER_IGNORE_LOCAL_CONFIG'] = '1'
os.environ['MUSECENTER_HEALTH_MONITOR'] = '0'
sys.path.insert(0, os.environ['SEARCH_BACKEND_SOURCE'])


def forbidden(*args, **kwargs):
    raise AssertionError('fixture backend outbound network forbidden')


class LocalRequestHandler(WSGIRequestHandler):
    def address_string(self):
        return self.client_address[0]  # No reverse DNS.


with tempfile.TemporaryDirectory(dir=os.environ['SEARCH_FIXTURE_TMP']) as tmp, \
        patch.object(socket.socket, 'connect', forbidden), \
        patch.object(socket, 'getaddrinfo', forbidden), contextlib.redirect_stdout(sys.stderr):
    from app import create_app
    from app.extensions import db
    from app.models.media import MediaFile
    from app.models.user import User
    from app.utils.jwt import encode_token
    from config import Config

    class Isolated(Config):
        TESTING = True
        RATELIMIT_ENABLED = False
        SECRET_KEY = 'synthetic-artist-suggest-fixture-only'
        JWT_SECRET_KEY = SECRET_KEY
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + tmp.replace('\\', '/') + '/fixture.db'
        CACHE_DIR = tmp + '/cache'

    app = create_app(Isolated)
    with app.app_context():
        db.session.add_all([User(id='artist-fixture-a', role='user'), User(id='artist-fixture-b', role='user')])
        metadata = [('伤不起', '王麟、老猫'), ('学猫叫', '小潘潘 & 小峰峰'), ('檐上猫', '屋檐乐队'),
                    ('合唱甲', '老猫'), ('合唱乙', '王麟; 老猫、老猫'), ('猫', '猫'),
                    ('近似', '老猫咪'), ('摇滚', 'AC/DC'), ('民谣', 'Simon&Garfunkel'),
                    ('外文', 'Guest feat. Singer')]
        rows = [MediaFile(source_id='synthetic', file_path='/never-read/' + str(i),
                          title=title, artist=artist, duration=100) for i, (title, artist) in enumerate(metadata)]
        db.session.add_all(rows)
        db.session.commit()
        ids = [str(row.id) for row in rows]
        tokens = {key: encode_token('artist-fixture-' + key, 'user') for key in ['a', 'b']}

    # A fixed test-only non-privileged port. An occupied port is an error, never replaced/killed.
    server = make_server('127.0.0.1', 48769, app, handler_class=LocalRequestHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        sys.__stdout__.write(json.dumps({'ready': True, 'tokens': tokens, 'ids': ids}) + '\n')
        sys.__stdout__.flush()
        assert sys.stdin.readline().strip() == 'stop'
    finally:
        server.shutdown()
        thread.join(timeout=3)
        server.server_close()
        with app.app_context():
            db.session.remove()
            db.engine.dispose()
