"""Separate schema lifecycle from idempotent default rows. Requires app context."""
from pathlib import Path
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError
from app.extensions import db

MIGRATIONS = Path(__file__).resolve().parents[2] / 'migrations'


def initialize_defaults():
    """Insert missing owned rows only; commit, never reset a live scan or account.

    A savepoint tolerates another worker inserting the same singleton. Call at
    a lifecycle boundary, not within an unrelated business transaction.
    """
    from app.models.scan_state import ScanState
    from app.models.scrape_job import ScrapeState
    from app.models.user import User
    try:
        for model, key, factory in ((ScanState, 1, ScanState.default),
                (ScrapeState, 1, ScrapeState.default),
                (User, 'default-user', lambda: User(id='default-user', nickname='MusicLover', vip_level=1))):
            if db.session.get(model, key) is None:
                try:
                    with db.session.begin_nested():
                        db.session.add(factory())
                        db.session.flush()
                except IntegrityError:
                    if db.session.get(model, key) is None:
                        raise
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise


def initialize_legacy_database():
    """AUTO_CREATE_SCHEMA compatibility only: create missing tables then seed.

    create_all is not a migration and cannot upgrade existing table columns.
    Production releases must run the explicit migration entry first.
    """
    db.create_all()
    initialize_defaults()


def upgrade_schema(revision='head'):
    """Run the real migration graph; never stamp, drop data or implicitly seed."""
    from flask_migrate import upgrade
    with db.engine.connect() as connection:
        tables = set(inspect(connection).get_table_names())
        has_revision = 'alembic_version' in tables and connection.execute(
            text('SELECT version_num FROM alembic_version LIMIT 1')
        ).first() is not None
        if not has_revision and tables.intersection(db.metadata.tables):
            raise RuntimeError(
                'Unversioned MuseCenter schema. Verify the schema against a backed-up copy '
                'before establishing a migration baseline.'
            )
    upgrade(directory=str(MIGRATIONS), revision=revision)


def upgrade_and_seed():
    """Release/preview order. Failed migration prevents seed; no scheduler here."""
    upgrade_schema()
    initialize_defaults()
