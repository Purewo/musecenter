import base64
import io
import os
import tempfile
import unittest

from config import Config
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.user import User
from app.utils.cache import get_cache_path, save_cover_to_cache

PNG_BASE64 = (
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8'
    '/w8AAgMBgJ9l9Z8AAAAASUVORK5CYII='
)


class SongCoverApiTestCase(unittest.TestCase):
    def setUp(self):
        self.db_fd, self.db_path = tempfile.mkstemp(suffix='.db')

        class TestConfig(Config):
            TESTING = True
            SQLALCHEMY_DATABASE_URI = 'sqlite:///' + self.db_path

        self.app = create_app(TestConfig)
        self.client = self.app.test_client()

        with self.app.app_context():
            db.drop_all()
            db.create_all()

            user = db.session.get(User, 'default-user')
            if not user:
                user = User(id='default-user', nickname='MusicLover', vip_level=1)
                db.session.add(user)

            embedded_cover_data = f'data:image/png;base64,{PNG_BASE64}'
            embedded_cover_id = save_cover_to_cache(embedded_cover_data, source='embedded', entity='songs')

            media = MediaFile(
                source_id='src-1',
                file_path='/music/test-song.mp3',
                file_name='test-song.mp3',
                title='Song With Cover',
                cover_id=embedded_cover_id,
                cover_source='embedded',
            )
            db.session.add(media)
            db.session.commit()
            self.media_id = media.id
            self.embedded_cover_id = embedded_cover_id

    def tearDown(self):
        try:
            os.close(self.db_fd)
        except Exception:
            pass
        if os.path.exists(self.db_path):
            os.unlink(self.db_path)

    def test_upload_song_cover_sets_manual_cover(self):
        png_bytes = base64.b64decode(PNG_BASE64)
        resp = self.client.post(
            f'/api/library/songs/{self.media_id}/cover',
            data={'cover': (io.BytesIO(png_bytes), 'cover.png')},
            content_type='multipart/form-data'
        )
        assert resp.status_code == 200
        body = resp.get_json()
        assert body['code'] == 20000
        assert body['data']['coverSource'] == 'manual'
        assert body['data']['coverUrl'].startswith('/api/library/covers/')

        with self.app.app_context():
            media = db.session.get(MediaFile, self.media_id)
            assert media.manual_cover_id is not None
            assert media.cover_source == 'manual'
            manual_dir = get_cache_path('manual', 'songs')
            assert any(name.startswith(media.manual_cover_id) for name in os.listdir(manual_dir))

    def test_delete_manual_cover_falls_back_to_embedded(self):
        with self.app.app_context():
            media = db.session.get(MediaFile, self.media_id)
            media.manual_cover_id = 'manual-cover-id'
            media.cover_source = 'manual'
            db.session.commit()

        resp = self.client.delete(f'/api/library/songs/{self.media_id}/cover')
        assert resp.status_code == 200
        body = resp.get_json()
        assert body['code'] == 20000
        assert body['data']['removedManualCover'] is True
        assert body['data']['coverSource'] == 'embedded'
        assert body['data']['coverUrl'] == f'/api/library/covers/{self.embedded_cover_id}'

    def test_upload_song_cover_rejects_non_image(self):
        resp = self.client.post(
            f'/api/library/songs/{self.media_id}/cover',
            data={'cover': (io.BytesIO(b'hello'), 'cover.txt')},
            content_type='multipart/form-data'
        )
        assert resp.status_code == 400
        body = resp.get_json()
        assert body['code'] == 40001


if __name__ == '__main__':
    unittest.main()
