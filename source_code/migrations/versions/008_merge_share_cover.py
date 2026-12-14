"""Join independently delivered share and song artwork migrations."""

revision = '008_merge_share_cover'
down_revision = ('007_song_share', '007_song_cover_state')
branch_labels = None
depends_on = None


def upgrade():
    pass


def downgrade():
    pass
