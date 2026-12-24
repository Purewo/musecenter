from datetime import datetime, timedelta

import pytest

from app.models.media import MediaFile


def _song(db, *, source, title, artist='戴佩妮', filename=None, size=100, age=0):
    media = MediaFile(
        source_id=source,
        file_path=f'/{source}/{filename or title}.mp3',
        file_name=filename or f'{title}.mp3',
        file_size=size,
        title=title,
        artist=artist,
        created_at=datetime(2024, 1, 1) + timedelta(days=age),
        duration=100,
    )
    db.session.add(media)
    return media


@pytest.mark.parametrize('query', ['野蔷薇', '野薔薇'])
def test_simplified_and_traditional_query_find_each_original_across_pages(client, db, query):
    simplified = _song(db, source='cloud-a', title='野蔷薇', size=3600000)
    traditional = _song(db, source='cloud-a', title='野薔薇 2019 Live Concert', size=34500000, age=1)
    db.session.commit()

    first = client.get('/api/library/songs', query_string={'q': query, 'page': 1, 'pageSize': 1})
    second = client.get('/api/library/songs', query_string={'q': query, 'page': 2, 'pageSize': 1})
    assert first.status_code == second.status_code == 200
    first_data = first.json['data']
    second_data = second.json['data']
    assert first_data['pagination'] == {
        'page': 1, 'pageSize': 1, 'total': 2, 'totalPages': 2, 'hasNextPage': True}
    assert second_data['pagination']['hasNextPage'] is False
    rows = first_data['list'] + second_data['list']
    assert {row['id'] for row in rows} == {str(simplified.id), str(traditional.id)}
    by_id = {row['id']: row for row in rows}
    assert by_id[str(simplified.id)]['title'] == '野蔷薇'
    assert by_id[str(simplified.id)]['size'] == 3600000
    assert by_id[str(traditional.id)]['title'] == '野薔薇 2019 Live Concert'
    assert by_id[str(traditional.id)]['size'] == 34500000


@pytest.mark.parametrize(('field', 'query'), [
    ('artist', '戴佩妮'),
    ('filename', 'live-set'),
])
def test_search_matches_display_artist_and_filename_fallback(client, db, field, query):
    kwargs = {'title': '歌名', 'filename': 'live-set.mp3'}
    if field == 'artist':
        kwargs['artist'] = '戴佩妮'
        kwargs['filename'] = 'other-file.mp3'
    media = _song(db, source='cloud-a', **kwargs)
    db.session.commit()

    response = client.get('/api/library/songs', query_string={'q': query})
    assert response.status_code == 200
    assert [row['id'] for row in response.json['data']['list']] == [str(media.id)]


def test_source_scope_is_applied_before_search_and_pagination(client, db):
    allowed = _song(db, source='cloud-a', title='野蔷薇')
    other = _song(db, source='cloud-b', title='野薔薇')
    db.session.commit()

    response = client.get('/api/library/songs', query_string={
        'sourceId': 'cloud-a', 'q': '野蔷薇', 'pageSize': 1})
    data = response.json['data']
    assert response.status_code == 200
    assert [row['id'] for row in data['list']] == [str(allowed.id)]
    assert data['pagination']['total'] == 1
    assert str(other.id) not in {row['id'] for row in data['list']}


def test_percent_and_underscore_are_literal_search_characters(client, db):
    exact = _song(db, source='cloud-a', title='mix_100% live')
    _song(db, source='cloud-a', title='mixX100Y live')
    db.session.commit()

    response = client.get('/api/library/songs', query_string={'q': 'mix_100%'})
    assert response.status_code == 200
    assert [row['id'] for row in response.json['data']['list']] == [str(exact.id)]


def test_empty_or_whitespace_query_keeps_existing_listing_pagination(client, db):
    _song(db, source='cloud-a', title='older', age=0)
    newest = _song(db, source='cloud-a', title='newest', age=2)
    db.session.commit()

    plain = client.get('/api/library/songs', query_string={'page': 1, 'pageSize': 1})
    blank = client.get('/api/library/songs', query_string={'q': '   ', 'page': 1, 'pageSize': 1})
    assert plain.status_code == blank.status_code == 200
    assert blank.json == plain.json
    assert blank.json['data']['list'][0]['id'] == str(newest.id)

@pytest.mark.parametrize(('title', 'query'), [
    ('玫瑰花園開放', '玫瑰花园开放'),
    ('玫瑰花园開放', '玫瑰花園開放'),
    ('ÉTÉ Live', 'été'),
])
def test_normalized_substrings_include_mixed_script_and_unicode_case(client, db, title, query):
    media = _song(db, source='cloud-a', title=title, filename='unrelated.flac')
    db.session.commit()
    response = client.get('/api/library/songs', query_string={'sourceId': 'cloud-a', 'q': query})
    assert response.status_code == 200
    assert [row['id'] for row in response.json['data']['list']] == [str(media.id)]
