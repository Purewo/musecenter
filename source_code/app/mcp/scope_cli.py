"""Targeted repair of an identified legacy MCP credential."""
from datetime import datetime

import click
from flask.cli import with_appcontext
from sqlalchemy import or_

from app.extensions import db
from app.models.agent import AgentAudit, AgentToken, UPGRADED_LIBRARY
from app.models.user import User


def create_scope_app():
    """Use the deployed database settings without seeding or starting a scheduler."""
    from app import create_app
    from config import Config

    class ScopeConfig(Config):
        AUTO_CREATE_SCHEMA = False
        HEALTH_MONITOR_ENABLED = False

    return create_app(ScopeConfig)


@click.command('mcp-legacy-library-scope')
@click.option('--user-id', required=True)
@click.option('--token-id', type=click.UUID, required=True)
@click.option('--rollback', is_flag=True)
@with_appcontext
def legacy_library_scope(user_id, token_id, rollback):
    target = AgentToken.query.filter_by(id=str(token_id), user_id=user_id)
    token = target.with_for_update().one_or_none()
    if token is None or token.scopes != []:
        raise click.ClickException('Expected an identified token with an empty directory list.')

    previous, desired = (UPGRADED_LIBRARY, None) if rollback else (None, UPGRADED_LIBRARY)
    if not rollback:
        now = datetime.utcnow()
        user = db.session.get(User, user_id)
        if (user is None or not user.is_active or token.revoked_at or token.is_expired(now)
                or not isinstance(token.permissions, list) or 'library.read' not in token.permissions):
            raise click.ClickException('Expected an active account and active library.read token.')
        target = target.filter(AgentToken.revoked_at.is_(None),
                               or_(AgentToken.expires_at.is_(None), AgentToken.expires_at > now),
                               User.query.filter_by(id=user_id, is_active=True).exists())

    if token.library_scope_mode == desired:
        click.echo('Already in the requested scope.')
        return
    if token.library_scope_mode != previous:
        raise click.ClickException('The token scope is outside this repair.')

    changed = target.filter_by(library_scope_mode=previous).update(
        {AgentToken.library_scope_mode: desired}, synchronize_session=False)
    if changed != 1:
        db.session.rollback()
        raise click.ClickException('The token changed. Verify its current scope and status.')
    operation = 'library_scope_rollback' if rollback else 'library_scope_upgrade'
    db.session.add(AgentAudit(token_id=str(token_id), user_id=user_id,
                              operation=operation, outcome='success'))
    db.session.commit()
    click.echo('Updated the identified token scope.')
