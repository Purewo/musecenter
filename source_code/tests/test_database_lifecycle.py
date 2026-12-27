"""Only synthetic temporary databases. Never import a live preview or start servers."""
from pathlib import Path
import runpy
import pytest
from sqlalchemy import inspect, text
from app import create_app, initialize_defaults
from app.extensions import db
from app.services.database_bootstrap import upgrade_schema, upgrade_and_seed
from config import Config

ROOT = Path(__file__).resolve().parents[1]


def config(tmp_path, auto=False):
    tmp_path.mkdir(parents=True, exist_ok=True)
    class Isolated(Config):
        TESTING = True
        AUTO_CREATE_SCHEMA = auto
        HEALTH_MONITOR_ENABLED = False
        RATELIMIT_ENABLED = False
        SQLALCHEMY_DATABASE_URI = 'sqlite:///' + (tmp_path / 'lifecycle.db').as_posix()
        CACHE_DIR = str(tmp_path / 'cache')
    return Isolated


@pytest.mark.parametrize('old', ['005_scan_upload_state', '007_song_share', '007_song_cover_state', '008_merge_share_cover', '014_agent_library_scope'])
def test_old_graph_upgrade_seed_and_reopen_preserve(tmp_path, old):
    cfg = config(tmp_path)
    app = create_app(cfg)
    with app.app_context():
        upgrade_schema(old)
        db.session.execute(text("INSERT INTO user(id,nickname,username,password_hash,role,is_active) VALUES ('default-user','Keep','owner','synthetic-password-hash','admin',1)"))
        db.session.execute(text("INSERT INTO media_file(id,source_id,file_path,title) VALUES(1,'fixture','/only-synthetic.mp3','Keep song')"))
        db.session.execute(text("INSERT INTO upload_history(id,kind,status,actor,song_id,filename) VALUES(1,'song','success','default-user',1,'keep.mp3')"))
        db.session.execute(text("INSERT INTO scan_state(id,is_scanning,phase,phase_detail,current_file,processed_count,discovered_count,errors_json,stop_requested) VALUES(1,1,'scanning','keep','keep.mp3',7,9,'[\"keep error\"]',1)"))
        db.session.commit()
        before = dict(db.session.execute(text('SELECT * FROM scan_state')).mappings().one())
        for _ in range(2):
            upgrade_and_seed()
            initialize_defaults()
        assert db.session.execute(text('SELECT version_num FROM alembic_version')).scalar() == '015_external_music_sources'
        tables = set(inspect(db.engine).get_table_names())
        assert {'external_source_configs', 'kugou_transfer_tasks', 'scrape_state'} <= tables
        assert db.session.execute(text('SELECT id FROM scrape_state')).scalar() == 1
        assert dict(db.session.execute(text('SELECT * FROM scan_state')).mappings().one()) == before
        assert db.session.execute(text("SELECT password_hash FROM user WHERE id='default-user'")).scalar() == 'synthetic-password-hash'
        assert db.session.execute(text('SELECT title FROM media_file WHERE id=1')).scalar() == 'Keep song'
        assert db.session.execute(text('SELECT filename FROM upload_history WHERE id=1')).scalar() == 'keep.mp3'
        assert db.session.execute(text('SELECT count(*) FROM user')).scalar() == 1
        db.session.remove()
        db.engine.dispose()
    reopened = create_app(cfg)
    with reopened.app_context():
        assert db.session.execute(text('SELECT is_scanning FROM scan_state')).scalar() == 1
        assert db.session.execute(text('SELECT count(*) FROM upload_history')).scalar() == 1
        db.session.remove()
        db.engine.dispose()


def test_empty_explicit_and_legacy_defaults(tmp_path):
    cfg = config(tmp_path)
    app = create_app(cfg)
    with app.app_context():
        assert inspect(db.engine).get_table_names() == []
        upgrade_schema()
        assert db.session.execute(text('SELECT count(*) FROM user')).scalar() == 0
        initialize_defaults()
        initialize_defaults()
        assert db.session.execute(text('SELECT count(*) FROM scan_state')).scalar() == 1
        assert db.session.execute(text('SELECT count(*) FROM user')).scalar() == 1
        db.session.remove()
        db.engine.dispose()


def test_015_adopts_matching_tables_created_by_legacy_startup(tmp_path):
    from flask_migrate import downgrade

    cfg = config(tmp_path)
    app = create_app(cfg)
    with app.app_context():
        upgrade_schema('014_agent_library_scope')
        db.session.execute(text("INSERT INTO user(id,role) VALUES ('keep-account','user')"))
        db.session.commit()
    legacy = create_app(config(tmp_path, auto=True))
    with legacy.app_context():
        db.session.execute(text("UPDATE scrape_state SET processed_count=42 WHERE id=1"))
        db.session.commit()
        upgrade_and_seed()
        upgrade_and_seed()
        assert db.session.execute(text('SELECT processed_count FROM scrape_state')).scalar() == 42
        downgrade(directory=str(ROOT / 'migrations'), revision='014_agent_library_scope')
        assert 'scrape_state' not in inspect(db.engine).get_table_names()
        assert db.session.execute(text("SELECT role FROM user WHERE id='keep-account'")).scalar() == 'user'
        upgrade_and_seed()
        assert db.session.execute(text('SELECT processed_count FROM scrape_state')).scalar() == 0
        db.session.remove()
        db.engine.dispose()


def test_unversioned_legacy_database_is_not_stamped(tmp_path):
    app = create_app(config(tmp_path, auto=True))
    with app.app_context():
        with pytest.raises(RuntimeError, match="Unversioned MuseCenter schema"):
            upgrade_and_seed()
        assert 'alembic_version' not in inspect(db.engine).get_table_names()
        assert db.session.execute(text("SELECT nickname FROM user WHERE id='default-user'")).scalar() == 'MusicLover'
        db.session.remove()
        db.engine.dispose()


def test_015_rejects_an_incompatible_existing_table(tmp_path, caplog):
    app = create_app(config(tmp_path))
    with app.app_context():
        upgrade_schema('014_agent_library_scope')
        db.session.execute(text('CREATE TABLE external_source_configs (provider INTEGER PRIMARY KEY)'))
        db.session.commit()
        with pytest.raises(SystemExit) as failure:
            upgrade_and_seed()
        assert failure.value.code == 1
        assert 'Incompatible existing table for migration 015' in caplog.text
        assert db.session.execute(text('SELECT version_num FROM alembic_version')).scalar() == '014_agent_library_scope'
        db.session.remove()
        db.engine.dispose()


def test_manage_entry_and_migration_failure_blocks_seed(tmp_path, monkeypatch):
    import app.services.database_bootstrap as bootstrap
    tmp_path.mkdir(exist_ok=True)
    entry = runpy.run_path(str(ROOT / 'scripts/manage_database.py'))
    uri = 'sqlite:///' + (tmp_path / 'managed.db').as_posix()
    for command in ['upgrade', 'seed', 'upgrade-and-seed', 'current']:
        assert entry['main']([command, '--database-url', uri]) == 0
    with monkeypatch.context() as scoped:
        def fail(): raise RuntimeError('migration failure')
        scoped.setattr(bootstrap, 'upgrade_schema', fail)
        scoped.setattr(bootstrap, 'initialize_defaults', lambda: pytest.fail('must not seed after failure'))
        with pytest.raises(RuntimeError, match='migration failure'):
            bootstrap.upgrade_and_seed()


def test_preview_entry_in_synthetic_root(tmp_path, monkeypatch):
    monkeypatch.delenv('MUSECENTER_PREVIEW_SECRET', raising=False)
    code = compile((ROOT / 'preview.py').read_text(encoding='utf-8'), 'synthetic-preview.py', 'exec')
    def load():
        namespace = {'__file__': str(tmp_path / 'preview.py'), '__name__': 'synthetic_preview'}
        exec(code, namespace)
        return namespace
    first = load()
    second = load()
    assert first['app'].config['SECRET_KEY'] == second['app'].config['SECRET_KEY']
    assert first['app'].config['AUTO_CREATE_SCHEMA'] is False
    assert first['app'].config['HEALTH_MONITOR_ENABLED'] is False
    assert callable(first['asgi_app'])
    assert (tmp_path / 'cache/preview/preview.db').is_file()
    assert first['app'].test_client().get('/api/health').status_code == 200
    with second['app'].app_context():
        assert db.session.execute(text('SELECT version_num FROM alembic_version')).scalar() == '015_external_music_sources'
        assert db.session.execute(text('SELECT count(*) FROM user')).scalar() == 1
        db.session.remove()
        db.engine.dispose()


@pytest.mark.parametrize('entry', ['run.py', 'run_nondebug.py'])
def test_old_wsgi_entry_without_server(tmp_path, monkeypatch, entry):
    monkeypatch.setattr(Config, 'SQLALCHEMY_DATABASE_URI', config(tmp_path).SQLALCHEMY_DATABASE_URI)
    monkeypatch.setattr(Config, 'CACHE_DIR', str(tmp_path / 'cache'))
    monkeypatch.setattr(Config, 'HEALTH_MONITOR_ENABLED', False)
    result = runpy.run_path(str(ROOT / entry), run_name='entry_fixture')
    assert result['app'].test_client().get('/api/health').status_code == 200
    with result['app'].app_context():
        assert db.session.execute(text('SELECT count(*) FROM user')).scalar() == 1
        db.session.remove()
        db.engine.dispose()
