"""Explicit database maintenance; run once before starting application workers."""
import argparse
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', choices=('upgrade', 'seed', 'upgrade-and-seed', 'current'))
    parser.add_argument('--database-url', help='Optional explicit SQLAlchemy URL; otherwise use normal Config')
    args = parser.parse_args(argv)
    from config import Config
    from app import create_app
    from app.services.database_bootstrap import upgrade_schema, initialize_defaults, upgrade_and_seed, MIGRATIONS

    class MaintenanceConfig(Config):
        AUTO_CREATE_SCHEMA = False
        HEALTH_MONITOR_ENABLED = False
    if args.database_url:
        MaintenanceConfig.SQLALCHEMY_DATABASE_URI = args.database_url
    application = create_app(MaintenanceConfig)
    with application.app_context():
        if args.operation == 'upgrade':
            upgrade_schema()
        elif args.operation == 'seed':
            initialize_defaults()
        elif args.operation == 'upgrade-and-seed':
            upgrade_and_seed()
        else:
            from flask_migrate import current
            current(directory=str(MIGRATIONS))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
