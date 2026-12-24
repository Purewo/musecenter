"""Single/batch upload example. Agent secret is read only from MC_AGENT_TOKEN."""
import argparse
import hashlib
import json
import os
import time
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', required=True, help='Same-origin HTTPS /mcp URL')
    parser.add_argument('--source', required=True)
    parser.add_argument('--target', required=True)
    parser.add_argument('--session', help='Resume a previously printed session ID')
    parser.add_argument('files', nargs='+', type=Path)
    args = parser.parse_args()
    endpoint = urlsplit(args.url)
    if endpoint.scheme != 'https' and not (endpoint.scheme == 'http' and endpoint.hostname in ('localhost', '127.0.0.1', '::1')):
        parser.error('HTTPS required except loopback development')
    if endpoint.username or endpoint.password or endpoint.path != '/mcp' or endpoint.query or endpoint.fragment:
        parser.error('Use a credential-free /mcp URL')
    token = os.environ['MC_AGENT_TOKEN']
    origin = endpoint.scheme + '://' + endpoint.netloc
    headers = {'Authorization': 'Bearer '+token, 'Accept': 'application/json, text/event-stream',
               'MCP-Protocol-Version': '2025-06-18'}

    def request(url, method, body=None, content_type='application/json', retry=False):
        target = urlsplit(urljoin(origin, url))
        if (target.scheme, target.netloc) != (endpoint.scheme, endpoint.netloc):
            raise RuntimeError('Refusing credential forwarding to another origin')
        for attempt in range(3):
            try:
                # Disable redirects: never forward the agent credential to a different origin.
                from urllib.request import HTTPRedirectHandler, build_opener
                class NoRedirect(HTTPRedirectHandler):
                    def redirect_request(self, *unused, **kwargs):
                        return None
                req = Request(target.geturl(), data=body, method=method,
                              headers={**headers, 'Content-Type': content_type})
                with build_opener(NoRedirect).open(req, timeout=60) as response:
                    raw = response.read()
                    return json.loads(raw) if raw else None
            except (HTTPError, URLError, TimeoutError) as exc:
                if not retry or attempt == 2 or (isinstance(exc, HTTPError) and exc.code < 500 and exc.code != 429):
                    raise RuntimeError('Transfer failed; retain session ID and resume after checking status') from None
                time.sleep(2 ** attempt)

    def rpc(method, params):
        result = request(args.url, 'POST', json.dumps({'jsonrpc':'2.0','id':1,'method':method,'params':params}).encode())
        if 'error' in result:
            raise RuntimeError('MCP protocol request failed')
        return result['result']

    def call(name, values):
        result = rpc('tools/call', {'name':name,'arguments':values})
        if result.get('isError'):
            raise RuntimeError('MCP tool failed: '+result['content'][0]['text'])
        return json.loads(result['content'][0]['text'])

    rpc('initialize', {'protocolVersion':'2025-06-18','capabilities':{},'clientInfo':{'name':'upload-example','version':'1'}})
    request(args.url, 'POST', json.dumps({'jsonrpc':'2.0','method':'notifications/initialized'}).encode())
    manifest = [{'name':p.name, 'size':p.stat().st_size, 'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in args.files]
    binding = {'source_id':args.source,'target_path':args.target}
    if args.session:
        session = request('/api/mcp/upload-sessions/'+args.session, 'GET')['data']
    else:
        session = call('music_upload_prepare', {**binding,'files':manifest})
    print('Session:', session['session_id'], flush=True)
    session = request('/api/mcp/upload-sessions/'+session['session_id'], 'GET')['data']
    if len(session['files']) != len(manifest):
        raise RuntimeError('Resume requires the original file list in original order')
    for row, file, expected in zip(session['files'], args.files, manifest):
        if any(row.get(key) != expected[key] for key in ('name','size')):
            raise RuntimeError('Resume manifest mismatch')
        if row['status'] in ('uploaded','committed'):
            continue
        url = '/api/mcp/upload-sessions/'+session['session_id']+'/files/'+row['file_id']
        request(url, 'PUT', file.read_bytes(), 'application/octet-stream', retry=True)
    result = call('music_upload_commit', {**binding,'session_id':session['session_id']})
    print(json.dumps(result, ensure_ascii=False))
    if result['state'] != 'completed':
        raise SystemExit('Partial result: inspect each file and resume with --session')


if __name__ == '__main__':
    main()
