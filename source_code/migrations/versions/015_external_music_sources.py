"""Create external source, transfer and scraper state tables."""

from alembic import op
import sqlalchemy as sa

revision = '015_external_music_sources'
down_revision = '014_agent_library_scope'
branch_labels = None
depends_on = None


def _create_or_verify(name, *elements):
    # Older WSGI startup may already have created these tables on a versioned DB.
    # Verify the shape before allowing Alembic to adopt existing rows.
    if op.get_context().as_sql:
        op.create_table(name, *elements)
        return
    connection = op.get_bind()
    inspector = sa.inspect(connection)
    if not inspector.has_table(name):
        op.create_table(name, *elements)
        return

    columns = {column["name"]: column for column in inspector.get_columns(name)}
    expected = sa.Table(name, sa.MetaData(), *elements)
    actual_pk = inspector.get_pk_constraint(name)["constrained_columns"]
    if list(expected.primary_key.columns.keys()) != actual_pk or columns.keys() != set(expected.c.keys()):
        raise RuntimeError(f"Incompatible existing table for migration 015: {name}")
    for column in expected.c:
        existing = columns[column.name]
        actual_type = existing["type"].compile(dialect=connection.dialect)
        expected_type = column.type.compile(dialect=connection.dialect)
        if actual_type != expected_type or existing["nullable"] != column.nullable:
            raise RuntimeError(f"Incompatible existing column for migration 015: {name}.{column.name}")


def upgrade():
    _create_or_verify(
        'external_source_configs',
        sa.Column('provider', sa.String(length=40), nullable=False),
        sa.Column('enabled', sa.Boolean(), nullable=False),
        sa.Column('base_url', sa.String(length=512), nullable=False),
        sa.Column('extra_json', sa.Text(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('provider'),
    )
    _create_or_verify(
        'kugou_transfer_tasks',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('status', sa.String(length=24), nullable=False),
        sa.Column('progress', sa.Integer(), nullable=False),
        sa.Column('stage_message', sa.String(length=256), nullable=False),
        sa.Column('song_hash', sa.String(length=64), nullable=False),
        sa.Column('album_id', sa.String(length=64), nullable=True),
        sa.Column('album_audio_id', sa.String(length=64), nullable=True),
        sa.Column('title', sa.String(length=256), nullable=False),
        sa.Column('artist', sa.String(length=256), nullable=False),
        sa.Column('album', sa.String(length=256), nullable=False),
        sa.Column('year', sa.String(length=16), nullable=True),
        sa.Column('duration', sa.Integer(), nullable=False),
        sa.Column('cover_url', sa.String(length=1024), nullable=True),
        sa.Column('requested_quality', sa.String(length=32), nullable=False),
        sa.Column('resolved_quality', sa.String(length=32), nullable=True),
        sa.Column('resolved_ext', sa.String(length=16), nullable=True),
        sa.Column('file_size', sa.BigInteger(), nullable=False),
        sa.Column('source_id', sa.String(length=36), nullable=False),
        sa.Column('source_name', sa.String(length=128), nullable=False),
        sa.Column('target_path', sa.String(length=1024), nullable=False),
        sa.Column('filename', sa.String(length=512), nullable=True),
        sa.Column('song_id', sa.Integer(), nullable=True),
        sa.Column('actor', sa.String(length=128), nullable=False),
        sa.Column('error', sa.String(length=512), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    _create_or_verify(
        'scrape_state',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('is_scraping', sa.Boolean(), nullable=False),
        sa.Column('mode', sa.String(length=24), nullable=False),
        sa.Column('source_id', sa.String(length=36), nullable=True),
        sa.Column('target_path', sa.String(length=1024), nullable=True),
        sa.Column('current_song_id', sa.Integer(), nullable=True),
        sa.Column('current_song_title', sa.String(length=256), nullable=False),
        sa.Column('total_count', sa.Integer(), nullable=False),
        sa.Column('processed_count', sa.Integer(), nullable=False),
        sa.Column('updated_count', sa.Integer(), nullable=False),
        sa.Column('skipped_count', sa.Integer(), nullable=False),
        sa.Column('failed_count', sa.Integer(), nullable=False),
        sa.Column('stop_requested', sa.Boolean(), nullable=False),
        sa.Column('errors_json', sa.Text(), nullable=False),
        sa.Column('recent_results_json', sa.Text(), nullable=False),
        sa.Column('started_at', sa.DateTime(), nullable=True),
        sa.Column('last_updated_at', sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint('id'),
    )


def downgrade():
    op.drop_table('scrape_state')
    op.drop_table('kugou_transfer_tasks')
    op.drop_table('external_source_configs')
