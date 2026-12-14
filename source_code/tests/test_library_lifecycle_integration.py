"""Cross-service checks only; fixture DB/cache, no storage network or listeners."""
import ast
import asyncio
import io
import json
from pathlib import Path
import subprocess
from unittest.mock import Mock

from app import create_app, initialize_defaults
from app.models.media import MediaFile
from app.models.storage import StorageSource
from app.services import library_scan_state as state


def test_routes_and_authorization_decorators_preserved():
    root = Path(__file__).resolve().parents[2]
    for relative in ['source_code/app/api/library.py', 'source_code/app/api/metadata_editor.py', 'source_code/app/api/observability.py']:
        old = subprocess.check_output(['git', 'show', '0624bb2156490440f87807f8da7c954a3048c62b:MuseCenter/' + relative])
        def routes(raw):
            return {n.name: [ast.dump(d, include_attributes=False) for d in n.decorator_list]
                    for n in ast.parse(raw).body if isinstance(n, ast.FunctionDef) and n.decorator_list}
        assert routes(old) == routes((root / relative).read_bytes())


def test_factory_wires_scheduler_and_testing_never_constructs_one(app, monkeypatch):
    import app.services.health_scheduler as health
    original = health.start_health_scheduler
    calls = []
    factory = Mock(side_effect=AssertionError('Background scheduler forbidden'))
    def wrapped(application):
        calls.append(application)
        return original(application, factory)
    monkeypatch.setattr(health, 'start_health_scheduler', wrapped)
    fresh = create_app(type('TestingConfig', (), dict(app.config)))
    assert calls == [fresh]
    factory.assert_not_called()
    assert 'health_scheduler' not in fresh.extensions
    assert fresh.test_client().get('/api/health').json['code'] == 20000


def test_upload_metadata_collection_and_scan_state_share_services(client, db, tmp_path, admin_headers):
    source = StorageSource(id='synthetic', name='Fixture', type='local', status='connected',
                           config_json=json.dumps({'path': tmp_path.as_posix()}))
    db.session.add(source); db.session.commit()
    upload = client.post('/api/library/songs/upload', headers=admin_headers,
        data={'sourceId': source.id, 'path': '/', 'file': (io.BytesIO(b'\xff\xfb\x90\x04' + b'\0' * 413), 'fixture.mp3')})
    assert upload.status_code == 200 and upload.json['code'] == 20000
    song = MediaFile.query.one()
    song_id = song.id
    patch = client.patch(f'/api/library/songs/{song_id}/metadata', headers=admin_headers,
        json={'mode': 'db_only', 'patch': {'title': 'Fixture', 'artist': 'Same; Guest', 'album': 'Same'}})
    assert patch.status_code == 200
    albums = client.get('/api/albums/').json['data']['list']
    artists = client.get('/api/albums/featured').json['data']['list']
    a = next(x for x in albums if x['id'] == 'Same')
    b = next(x for x in artists if x['id'] == 'Same')
    assert a['collectionId'] != b['collectionId']
    for card in [a, b]:
        detail = client.get('/api/albums/by-id/' + card['collectionId']).json['data']
        assert [t['id'] for t in detail['tracks']] == [str(song_id)]
    assert client.get('/api/albums/Same').status_code == 409
    bad = client.patch(f'/api/library/songs/{song_id}/metadata', headers=admin_headers,
        json={'mode': 'db_only', 'patch': {'title': 'Must roll back', 'year': 'bad'}})
    assert bad.status_code == 400
    assert db.session.get(MediaFile, song_id).title == 'Fixture'
    state._update_scan_state(isScanning=True, phase='scanning', processedCount=7, stopRequested=True)
    initialize_defaults()
    assert client.get('/api/library/status').json['data']['processedCount'] == 7
    assert client.get('/api/ops/health/summary').json['data']['scan']['stopRequested'] is True
    assert client.get('/api/library/uploads', headers=admin_headers).json['code'] == 20000


def test_startup_auth_smoke_protected_routes(client, auth_headers):
    for path in ['/api/library/actions/scan', '/api/library/songs/upload']:
        assert client.post(path).status_code == 401
        assert client.post(path, headers=auth_headers).status_code == 403
    assert client.patch('/api/library/songs/1/metadata', json={}).status_code == 401
    assert client.get('/api/library/songs/1/metadata-editor', headers=auth_headers).status_code == 403


def test_asgi_wrapper_retains_factory_app_without_server(app):
    from app.utils.share_artwork_asgi import ShareArtworkASGI
    # Windows asyncio creates a wakeup socketpair, rejected by the conservative
    # runner guard. Actual ASGI HTTP is verified by the controlled release probe.
    wrapper = ShareArtworkASGI(app)
    assert wrapper.wsgi_app is app
    assert callable(wrapper)
    assert app.test_client().get('/api/health').json['data']['status'] == 'online'
