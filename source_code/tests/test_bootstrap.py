"""Regression checks for isolated startup and migration of an empty database."""
from unittest.mock import patch

from flask_migrate import upgrade
from sqlalchemy import inspect, text
from alembic.script import ScriptDirectory
from alembic.config import Config as AlembicConfig

from app import create_app, initialize_defaults
from app.extensions import db
from config import Config


def test_empty_database_migration_and_reopen(tmp_path):
    class MigrationConfig(Config):
        TESTING = True
        AUTO_CREATE_SCHEMA = False
        HEALTH_MONITOR_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'empty.db').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')
        RATELIMIT_ENABLED = False

    application = create_app(MigrationConfig)
    with application.app_context():
        assert inspect(db.engine).get_table_names() == []
        upgrade()
        initialize_defaults()
        migration_config = AlembicConfig()
        migration_config.set_main_option('script_location', 'migrations')
        assert db.session.execute(text('select version_num from alembic_version')).scalar() == \
            ScriptDirectory.from_config(migration_config).get_current_head()
        actual = inspect(db.engine)
        assert set(actual.get_table_names()) == set(db.metadata.tables) | {'alembic_version'}
        for name, table in db.metadata.tables.items():
            assert {c['name'] for c in actual.get_columns(name)} == set(table.columns.keys())
        assert db.session.execute(text('select count(*) from storage_source')).scalar() == 0
        assert db.session.execute(text('select count(*) from media_file')).scalar() == 0
        # Running the real migration twice must preserve seeded rows.
        upgrade()
        initialize_defaults()
        assert db.session.execute(text('select count(*) from user')).scalar() == 1
        db.session.remove()
        db.engine.dispose()

    reopened = create_app(MigrationConfig)
    assert reopened.test_client().get('/api/library/songs').status_code == 200
    assert reopened.test_client().get('/api/ops/health/summary').get_json()['data']['storage']['total'] == 0


def test_monitor_disabled_without_testing(tmp_path):
    class QuietConfig(Config):
        TESTING = False
        RATELIMIT_ENABLED = False
        HEALTH_MONITOR_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
        CACHE_DIR = str(tmp_path / 'cache')

    with patch('apscheduler.schedulers.background.BackgroundScheduler.start') as start:
        application = create_app(QuietConfig)
        start.assert_not_called()
    assert 'health_scheduler' not in application.extensions


def test_ops_uses_database_scan_state(client, db):
    from app.api.library import _update_scan_state
    _update_scan_state(phase='queued', processedCount=7)
    response = client.get('/api/ops/health/summary')
    assert response.status_code == 200
    assert response.get_json()['data']['scan']['processedCount'] == 7
    assert response.get_json()['data']['scan'] == client.get('/api/library/status').get_json()['data']


def test_explicit_cors_origin_and_cache_isolation(app, client, tmp_path):
    from app.utils.cache import get_cache_root, get_lyrics_cache_root
    with patch.dict(app.config, {'CORS_ORIGINS': ['https://preview.example.test'], 'CACHE_DIR': str(tmp_path)}):
        response = client.options('/api/auth/login', headers={
            'Origin': 'https://preview.example.test',
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'Authorization, Content-Type',
        })
        assert response.status_code == 200
        assert response.headers['Access-Control-Allow-Origin'] == 'https://preview.example.test'
        assert 'Access-Control-Allow-Origin' not in client.get('/api/health', headers={'Origin': 'https://unlisted.example.test'}).headers
        assert get_cache_root() == str(tmp_path / 'covers')
        assert get_lyrics_cache_root() == str(tmp_path / 'lyrics' / 'manual')


def test_blueprint_import_failure_is_fatal():
    from app import register_blueprints
    from flask import Flask
    with patch('app.os.listdir', return_value=['missing_api.py']):
        import pytest
        with pytest.raises(RuntimeError, match='missing_api'):
            register_blueprints(Flask(__name__))
