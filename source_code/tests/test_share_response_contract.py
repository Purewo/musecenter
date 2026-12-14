"""Record actual envelopes and type/scope/optional-data/media/time behavior."""
from scripts.check_share_response import run


def test_actual_wsgi_share_responses():
    result = run()
    assert result['passed'] and result['shares_created'] == 1
    cases = {r['label']: r for r in result['records']}
    assert cases['create_no_art']['response']['data']['song']['duration'] == 0
    assert cases['anonymous_read_0']['response']['code'] == 20000
    assert cases['range']['headers']['Content-Range'] == 'bytes 2-5/300'
    assert cases['expired']['response']['code'] == 41000
    assert cases['forged']['response']['code'] == 41003
