"""baseline schema

Revision ID: 001_baseline
Revises:
Create Date: 2026-05-15

"""
from alembic import op
import sqlalchemy as sa

revision = '001_baseline'
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'user',
        sa.Column('id', sa.String(64), primary_key=True),
        sa.Column('nickname', sa.String(64)),
        sa.Column('avatar_url', sa.String(256)),
        sa.Column('vip_level', sa.Integer, default=0),
        sa.Column('username', sa.String(64), unique=True, nullable=True, index=True),
        sa.Column('password_hash', sa.String(128), nullable=True),
        sa.Column('role', sa.String(16), nullable=False, server_default='user'),
        sa.Column('created_at', sa.DateTime),
    )

    op.create_table(
        'media_file',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('source_id', sa.String(64), nullable=False, server_default='default-id'),
        sa.Column('file_path', sa.String(1024), nullable=False, index=True),
        sa.Column('file_name', sa.String(256)),
        sa.Column('file_size', sa.Integer),
        sa.Column('mime_type', sa.String(64)),
        sa.Column('title', sa.String(256), index=True),
        sa.Column('artist', sa.String(256), index=True),
        sa.Column('album', sa.String(256), index=True),
        sa.Column('year', sa.String(32)),
        sa.Column('genre', sa.String(64)),
        sa.Column('track_number', sa.Integer, default=0),
        sa.Column('duration', sa.Integer, default=0),
        sa.Column('bitrate', sa.Integer, default=0),
        sa.Column('sample_rate', sa.Integer, default=0),
        sa.Column('bits_per_sample', sa.Integer, default=0),
        sa.Column('channels', sa.Integer, default=0),
        sa.Column('codec', sa.String(32)),
        sa.Column('cover_id', sa.String(64), index=True),
        sa.Column('manual_cover_id', sa.String(64), index=True),
        sa.Column('cover_source', sa.String(32), server_default='none', index=True),
        sa.Column('created_at', sa.DateTime),
        sa.Column('updated_at', sa.DateTime),
        sa.UniqueConstraint('source_id', 'file_path', name='uix_source_path'),
    )

    op.create_table(
        'storage_source',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('name', sa.String(50), nullable=False),
        sa.Column('type', sa.String(20), nullable=False),
        sa.Column('status', sa.String(20), server_default='offline'),
        sa.Column('config_json', sa.Text, nullable=False),
        sa.Column('created_at', sa.DateTime),
        sa.Column('updated_at', sa.DateTime),
    )

    op.create_table(
        'playlist',
        sa.Column('id', sa.String(50), primary_key=True),
        sa.Column('name', sa.String(100), nullable=False),
        sa.Column('description', sa.String(255)),
        sa.Column('cover_url', sa.String(255)),
        sa.Column('user_id', sa.String(50), sa.ForeignKey('user.id'), nullable=False),
        sa.Column('sort_order', sa.Integer, default=0, index=True),
        sa.Column('created_at', sa.DateTime),
        sa.Column('updated_at', sa.DateTime),
    )

    op.create_table(
        'playlist_track',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('playlist_id', sa.String(50), sa.ForeignKey('playlist.id'), nullable=False, index=True),
        sa.Column('song_id', sa.Integer, sa.ForeignKey('media_file.id'), nullable=False, index=True),
        sa.Column('sort_order', sa.Integer, default=0),
        sa.Column('added_at', sa.DateTime),
    )

    op.create_table(
        'favorite',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('user_id', sa.String(64), sa.ForeignKey('user.id'), nullable=False, index=True),
        sa.Column('song_id', sa.Integer, sa.ForeignKey('media_file.id'), nullable=False, index=True),
        sa.Column('added_at', sa.DateTime),
    )

    op.create_table(
        'play_history',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('user_id', sa.String(64), sa.ForeignKey('user.id'), nullable=False, index=True),
        sa.Column('song_id', sa.Integer, sa.ForeignKey('media_file.id'), nullable=False, index=True),
        sa.Column('played_at', sa.DateTime),
        sa.Column('duration_played', sa.Integer, default=0),
    )

    op.create_table(
        'metadata_edit_audit',
        sa.Column('id', sa.Integer, primary_key=True),
        sa.Column('song_id', sa.Integer, sa.ForeignKey('media_file.id'), nullable=False, index=True),
        sa.Column('mode', sa.String(32), nullable=False, server_default='db_only'),
        sa.Column('actor', sa.String(64), nullable=False, server_default='system'),
        sa.Column('changes_json', sa.Text, nullable=False),
        sa.Column('created_at', sa.DateTime, index=True),
    )


def downgrade():
    op.drop_table('metadata_edit_audit')
    op.drop_table('play_history')
    op.drop_table('favorite')
    op.drop_table('playlist_track')
    op.drop_table('playlist')
    op.drop_table('storage_source')
    op.drop_table('media_file')
    op.drop_table('user')
