import os
import tempfile
import unittest

from config import Config
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
from app.models.user import User


class MetadataEditingApiTestCase(unittest.TestCase):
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

            admin = db.session.get(User, 'admin-user')
            if not admin:
                admin = User(id='admin-user', nickname='Admin', vip_level=1)
                db.session.add(admin)

            media = MediaFile(
                source_id='src-1',
                file_path='/music/test-song.mp3',
                file_name='test-song.mp3',
                title='Old Title',
                artist='Old Artist',
                album='Old Album',
                year='2020',
                genre='Old Genre',
                track_number=1,
            )
            db.session.add(media)
            db.session.commit()
            self.media_id = media.id

    def tearDown(self):
        try:
            os.close(self.db_fd)
        except Exception:
            pass
        if os.path.exists(self.db_path):
            os.unlink(self.db_path)

    def test_normal_user_can_edit_basic_fields(self):
        resp = self.client.patch(
            f'/api/library/songs/{self.media_id}/metadata',
            json={
                'mode': 'db_only',
                'patch': {
                    'title': 'New Title',
                    'artist': 'New Artist',
                    'genre': 'Pop'
                }
            },
            headers={'X-Actor': 'default-user'}
        )
        assert resp.status_code == 200
        body = resp.get_json()
        assert body['code'] == 20000
        changed = body['data']['changed']
        assert changed['title']['to'] == 'New Title'
        assert changed['artist']['to'] == 'New Artist'
        assert changed['genre']['to'] == 'Pop'

    def test_normal_user_cannot_edit_restricted_fields(self):
        resp = self.client.patch(
            f'/api/library/songs/{self.media_id}/metadata',
            json={
                'mode': 'db_only',
                'patch': {
                    'year': '2024'
                }
            },
            headers={'X-Actor': 'default-user'}
        )
        assert resp.status_code == 403
        body = resp.get_json()
        assert body['code'] == 41003

    def test_admin_can_edit_restricted_fields(self):
        resp = self.client.patch(
            f'/api/library/songs/{self.media_id}/metadata',
            json={
                'mode': 'db_only',
                'patch': {
                    'year': '2024',
                    'trackNumber': 8
                }
            },
            headers={'X-Actor': 'admin-user', 'X-Role': 'admin'}
        )
        assert resp.status_code == 200
        body = resp.get_json()
        assert body['code'] == 20000
        assert body['data']['changed']['year']['to'] == '2024'
        assert body['data']['changed']['trackNumber']['to'] == 8

    def test_invalid_year_rejected(self):
        resp = self.client.patch(
            f'/api/library/songs/{self.media_id}/metadata',
            json={
                'mode': 'db_only',
                'patch': {
                    'year': '20ab'
                }
            },
            headers={'X-Actor': 'admin-user', 'X-Role': 'admin'}
        )
        assert resp.status_code == 400
        body = resp.get_json()
        assert body['code'] == 40001

    def test_invalid_track_number_rejected(self):
        resp = self.client.patch(
            f'/api/library/songs/{self.media_id}/metadata',
            json={
                'mode': 'db_only',
                'patch': {
                    'trackNumber': -1
                }
            },
            headers={'X-Actor': 'admin-user', 'X-Role': 'admin'}
        )
        assert resp.status_code == 400
        body = resp.get_json()
        assert body['code'] == 40001

    def test_unknown_field_rejected(self):
        resp = self.client.patch(
            f'/api/library/songs/{self.media_id}/metadata',
            json={
                'mode': 'db_only',
                'patch': {
                    'foo': 'bar'
                }
            },
            headers={'X-Actor': 'default-user'}
        )
        assert resp.status_code == 400
        body = resp.get_json()
        assert body['code'] == 40001


if __name__ == '__main__':
    unittest.main()
