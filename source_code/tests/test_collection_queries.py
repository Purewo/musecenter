import json
import os
import subprocess
from pathlib import Path
import pytest
from sqlalchemy import event
from sqlalchemy.orm import Query
from app.models.media import MediaFile
from app.api import album


@pytest.mark.parametrize('args', ['page=0', 'page=-1', 'page=x', 'pageSize=0', 'pageSize=-1', 'pageSize=201'])
def test_bad_pagination(client, args):
    for endpoint in ['/api/albums/', '/api/albums/featured']:
        assert client.get(endpoint + '?' + args).status_code == 400


def test_global_order_and_boundaries(client, db):
    for i, name in enumerate(['Z', 'B', 'A', 'Top', 'Top']):
        db.session.add(MediaFile(source_id='f', file_path=str(i), album=name, artist='Artist', title=str(i)))
    db.session.commit()
    pages = [client.get(f'/api/albums/?page={p}&pageSize=2').json['data'] for p in [1, 2, 3]]
    assert [x['title'] for p in pages for x in p['list']] == ['Top', 'A', 'B', 'Z']
    assert [p['pagination']['hasNextPage'] for p in pages] == [True, False, False]
    assert pages[0]['pagination']['total'] == 4


@pytest.mark.parametrize('scale', [100, 1000])
@pytest.mark.parametrize('with_cover', [False, True])
def test_query_evidence(app, db, monkeypatch, scale, with_cover):
    # Same isolated rows and request for the exact baseline and candidate.
    cover = None
    if with_cover:
        import io
        from PIL import Image
        from app.services.song_cover_service import persist_asset
        image = io.BytesIO()
        Image.new('RGB', (1, 1), 'red').save(image, 'PNG')
        cover = persist_asset(image.getvalue(), 'image/png').id
    for i in range(scale):
        db.session.add(MediaFile(source_id='f', file_path=str(i), album=f'Album{i:04}',
            artist=f'Artist{i % 40:02}', title=str(i), cover_id=cover))
    db.session.commit()
    raw = subprocess.check_output(['git', 'show', '9672c6f78a34524a408cb083966219f52d0ba28e:MuseCenter/source_code/app/api/album.py'])
    baseline = {'__name__': 'baseline_album'}
    exec(compile(raw, 'baseline_album.py', 'exec'), baseline)
    evidence = []
    original_all = Query.all
    for version, functions in [('baseline', [baseline['get_all_albums'], baseline['get_featured_albums']]),
                               ('candidate', [album.get_all_albums, album.get_featured_albums])]:
        for endpoint, function in zip(['albums', 'featured'], functions):
            statements, materialized = [], []
            def sql(conn, cursor, statement, parameters, context, many):
                if statement.lstrip().upper().startswith('SELECT'):
                    statements.append(statement)
            def tracked(query):
                rows = original_all(query)
                materialized.append(len(rows))
                return rows
            event.listen(db.engine, 'before_cursor_execute', sql)
            monkeypatch.setattr(Query, 'all', tracked)
            try:
                with app.test_request_context('/api/albums/?page=1&pageSize=10'):
                    result = function()[0].get_json()
                    assert len(result['data']['list']) == 10
            finally:
                event.remove(db.engine, 'before_cursor_execute', sql)
                monkeypatch.setattr(Query, 'all', original_all)
            evidence.append(dict(version=version, endpoint=endpoint, scale=scale, with_cover=with_cover,
                selects=len(statements), query_all_rows=materialized, sql=statements))
            if version == 'candidate':
                assert len(statements) == (4 if with_cover else 3)
                assert materialized == [10, 10]
                assert 'LIMIT' in statements[1] and 'ORDER BY' in statements[1]
    target = os.environ.get('COLLECTION_EVIDENCE_DIR')
    if target:
        Path(target, f'queries-{scale}-{with_cover}.json').write_text(json.dumps(evidence, indent=2), encoding='utf-8')
