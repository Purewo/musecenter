"""Cross-language upload contract using only temporary storage and in-memory DB."""
import io
import json
import subprocess
from pathlib import Path

from test_song_upload import local_source, _make_minimal_mp3


def test_flask_responses_reach_typescript_parser(client, local_source, admin_headers, monkeypatch):
    source, _ = local_source

    def upload(files):
        return client.post('/api/library/songs/upload', data={
            ('files' if isinstance(files, list) else 'file'): files,
            'sourceId': source.id, 'path': '/',
        }, content_type='multipart/form-data', headers=admin_headers)

    success = upload((io.BytesIO(_make_minimal_mp3()), 'bridge.mp3'))
    mixed = upload([(io.BytesIO(_make_minimal_mp3()), 'batch.mp3'),
                    (io.BytesIO(b'bad'), 'bad.exe')])

    class FailingAdapter:
        def write_file(self, path, data):
            return False, 'simulated bridge failure'

    with monkeypatch.context() as scoped:
        scoped.setattr('app.services.library_uploads.StorageEngine.get_adapter', lambda *_: FailingAdapter())
        failure = upload((io.BytesIO(_make_minimal_mp3()), 'failure.mp3'))
    history = client.get('/api/library/uploads?page=1&pageSize=50', headers=admin_headers)
    assert [success.status_code, mixed.status_code, failure.status_code, history.status_code] == [200, 200, 400, 200]
    responses = {name: {'status': response.status_code, 'body': response.get_json()}
                 for name, response in [('success', success), ('mixed', mixed), ('failure', failure), ('history', history)]}
    script = Path(__file__).resolve().parents[2] / 'frontend/tests/uploadBackendContract.integration.mjs'
    result = subprocess.run(['node', str(script)], input=json.dumps(responses), text=True,
                            capture_output=True, timeout=30)
    assert result.returncode == 0, result.stdout + result.stderr
