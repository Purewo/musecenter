"""Production WSGI routes on synthetic songs; no audio/network/browser."""
import json
from pathlib import Path
import socket
import pytest
from app.models.media import MediaFile
from app.services.artist_names import split_artists


@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    monkeypatch.setattr(socket.socket, 'connect', lambda *a, **k: pytest.fail('network forbidden'))


def add(db, title, artist):
    item = MediaFile(source_id='fixture', file_path='/fixture/' + str(MediaFile.query.count()),
        title=title, artist=artist, duration=100)
    db.session.add(item)
    db.session.commit()
    return item


@pytest.mark.parametrize('raw,expected', [
    ('王麟、老猫', ['王麟', '老猫']), (' A ; B，C；D, E ', ['A','B','C','D','E']),
    ('A feat. B FT C with D / E & F', ['A','B','C','D','E','F']),
    ('AC/DC', ['AC/DC']), ('Simon&Garfunkel', ['Simon&Garfunkel']),
    ('猫-乐队+Friends.中文和名字', ['猫-乐队+Friends.中文和名字']),
    ('Cat、cat、 CAT 、Unknown Artist', ['Cat']), (None, []),
])
def test_grammar(raw, expected):
    assert split_artists(raw) == expected


def test_screenshot_reproduction_and_real_click(client, db, auth_headers):
    collaboration = add(db, '伤不起', '王麟、老猫')
    add(db, '学猫叫', '小潘潘、小峰峰')
    add(db, '檐上猫', 'Fixture')
    direct = add(db, '合作之外', '老猫')
    add(db, '不应混入', '老猫咪')
    response = client.get('/api/search/suggest?q=猫', headers=auth_headers)
    assert response.status_code == 200 and response.json['code'] == 20000
    data = response.json['data']
    assert '伤不起' not in data['keywords'] and '王麟、老猫' not in data['keywords']
    assert {'学猫叫','檐上猫','老猫'} <= set(data['keywords'])
    artist = next(i for i in data['suggestions'] if i['label'] == '老猫')
    assert artist == {'type':'artist','key':'artist:老猫','label':'老猫',
        'target':{'kind':'artist','q':'老猫','artist':'老猫'}}
    click = client.get('/api/search/', query_string={k:v for k,v in artist['target'].items() if k != 'kind'})
    assert {s['id'] for s in click.json['data']['songs']} == {str(collaboration.id), str(direct.id)}
    formal = client.get('/api/search/?q=猫')
    assert len(formal.json['data']['songs']) == 5  # explicit full-text search retains artist-field matches
    names = {i['name']: i['songCount'] for i in formal.json['data']['artists']}
    assert names['老猫'] == 2 and '王麟、老猫' not in names
    assert db.session.get(MediaFile, collaboration.id).artist == '王麟、老猫'
    title = client.get('/api/search/suggest?q=伤不起').json['data']['suggestions']
    assert title == [{'type':'song','key':'song:伤不起','label':'伤不起','target':{'kind':'search','q':'伤不起'}}]
    records = []
    for label, request, result in [('suggest', {'q':'猫'}, response), ('artist_click', artist['target'], click), ('formal',{'q':'猫'}, formal)]:
        records.append({'label':label,'request':request,'http_status':result.status_code,
            'body':result.json,'wire_json':result.get_data(as_text=True),
            'cache_control':result.headers.get('Cache-Control')})
    Path(__file__).with_name('artist-suggest-evidence.json').write_text(json.dumps({
        'transport':'Flask test_client invokes production WSGI routes; synthetic DB, no TCP/live preview',
        'records':records, 'original_artist_unchanged':True},ensure_ascii=False,indent=2),encoding='utf-8')


def test_typed_dedup_counts_and_artist_pagination(client, db):
    add(db, '猫', '猫、猫、CAT、cat')
    add(db, '二', '猫 & Cat')
    add(db, '三', '猫咪')
    items = client.get('/api/search/suggest?q=猫').json['data']['suggestions']
    assert {(i['type'],i['label']) for i in items} >= {('artist','猫'),('song','猫')}
    assert len({i['key'] for i in items}) == len(items)
    full = client.get('/api/search/?q=猫&pageSize=1').json['data']
    assert full['artists'][0]['name'] == '猫' and full['artists'][0]['songCount'] == 2
    assert full['pagination']['artists']['total'] == 2
    ids = []
    for page in (1,2):
        result = client.get('/api/search/',query_string={'q':'猫','artist':'猫','page':page,'pageSize':1}).json['data']
        assert result['pagination']['songs']['total'] == 2
        ids.extend(s['id'] for s in result['songs'])
    assert len(set(ids)) == 2


def test_artist_frequency_is_scoped_and_tier_first(client, db, auth_headers, admin_headers):
    a = add(db, 'A', '阿猫')
    b = add(db, 'B', '小猫')
    add(db, 'C', '猫')
    for headers, item, event_id in [(auth_headers,b,'artist-event-0001'),(admin_headers,a,'artist-event-0002')]:
        assert client.post('/api/user/play-events',headers=headers,json={
            'songId':str(item.id),'eventId':event_id,'listenedSeconds':30}).status_code == 200
    for headers, expected in [(auth_headers,['猫','小猫','阿猫']),(admin_headers,['猫','阿猫','小猫']),({},['猫','小猫','阿猫'])]:
        result = client.get('/api/search/suggest?q=猫',headers=headers).json['data']
        assert result['keywords'] == expected


def test_top8_no_album_leak_and_empty(client, db):
    for n in range(12): add(db, f'普通{n}', f'猫{n:02}')
    unrelated = add(db, 'Unrelated', 'Fixture')
    unrelated.album = '猫专辑'
    db.session.commit()
    for _ in range(2):
        result = client.get('/api/search/suggest?q=猫').json['data']
        assert len(result['suggestions']) == 8 and all(i['type']=='artist' for i in result['suggestions'])
        assert result['keywords'] == [f'猫{n:02}' for n in range(8)]
    for q in ('','   ','nonexistent'):
        assert client.get('/api/search/suggest',query_string={'q':q}).json['data'] == {'keywords':[],'suggestions':[]}


@pytest.mark.parametrize('params', [{'artist':''},{'artist':'x'*257},{'artist':['a','b']}])
def test_bad_artist_filter(client, params):
    assert client.get('/api/search/',query_string={'q':'猫',**params}).status_code == 400


def test_exact_band_filter_does_not_split(client, db):
    add(db,'Band work','AC/DC')
    add(db,'Not Band','AC / DC')
    result = client.get('/api/search/',query_string={'q':'AC/DC','artist':'AC/DC'}).json['data']
    assert result['pagination']['songs']['total'] == 1
    assert result['artists'][0]['name'] == 'AC/DC'


def test_unicode_artist_identity(client, db):
    add(db, 'One', 'BJÖRK')
    add(db, 'Two', 'Björk、Partner')
    response = client.get('/api/search/suggest?q=björk').json['data']['suggestions']
    assert len(response) == 1 and response[0]['key'] == 'artist:björk'
    filtered = client.get('/api/search/', query_string={'q':'björk','artist':'björk'}).json['data']
    assert filtered['pagination']['songs']['total'] == 2
