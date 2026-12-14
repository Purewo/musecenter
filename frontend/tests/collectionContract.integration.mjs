// Real Flask responses consumed by the production TS client, over stdio only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { writeFile } from 'node:fs/promises';
import { Server } from 'node:net';
import { createServer } from 'vite';

const fixture = String.raw`
import sys, os, json, socket, contextlib, io
sys.path.insert(0, os.environ['COLLECTION_BACKEND_SOURCE'])
def forbidden(*a, **k): raise RuntimeError('Network forbidden in collection fixture')
socket.create_connection = socket.getaddrinfo = forbidden
socket.socket.connect = socket.socket.bind = forbidden
from config import Config
from sqlalchemy.pool import StaticPool
from sqlalchemy import event
from app import create_app
from app.extensions import db
from app.models.media import MediaFile
class TestConfig(Config):
    TESTING = True
    SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
    SQLALCHEMY_ENGINE_OPTIONS = {'poolclass': StaticPool}
    RATELIMIT_ENABLED = False
    HEALTH_MONITOR_ENABLED = False
with contextlib.redirect_stdout(sys.stderr):
    app = create_app(TestConfig)
with app.app_context():
    from PIL import Image
    from app.services.song_cover_service import persist_asset
    image = io.BytesIO()
    Image.new('RGB', (1, 1), 'red').save(image, 'PNG')
    cover = persist_asset(image.getvalue(), 'image/png').id
    rows = [('Same','Artist album','artist-only'), ('Other','Same','album-only'),
            ('Same Junior','Nearby','nearby'), ('Same; Guest; Same','Duet','duet'),
            ('AC/DC','Special %_?#','special'), ('X','Top','top-1'), ('Y','Top','top-2'),
            ('Clear','Cleared','cleared')]
    for i, (artist, album, title) in enumerate(rows):
        db.session.add(MediaFile(source_id='synthetic', file_path=str(i), artist=artist,
            album=album, title=title, track_number=i, cover_id=cover,
            cover_mode='cleared' if artist == 'Clear' else 'legacy'))
    db.session.commit()
    client = app.test_client()
    for line in sys.stdin:
        request = json.loads(line)
        statements = []
        def trace(conn, cursor, sql, parameters, context, many):
            if sql.lstrip().upper().startswith('SELECT'): statements.append(sql)
        event.listen(db.engine, 'before_cursor_execute', trace)
        try:
            with contextlib.redirect_stdout(sys.stderr):
                response = client.get(request['path'])
            print(json.dumps({'status': response.status_code, 'body': response.get_json(),
                              'selects': len(statements), 'sql': statements}), flush=True)
        finally:
            event.remove(db.engine, 'before_cursor_execute', trace)
`;
for (const key of ['COLLECTION_PYTHON', 'COLLECTION_PY_ENV', 'COLLECTION_BACKEND_SOURCE']) assert.ok(process.env[key], key);
const child = spawn(process.env.COLLECTION_PYTHON, ['-u', '-c', fixture], {
    cwd: process.env.COLLECTION_BACKEND_SOURCE,
    env: { ...process.env, ...JSON.parse(process.env.COLLECTION_PY_ENV), MUSECENTER_IGNORE_LOCAL_CONFIG: '1',
        MUSECENTER_HEALTH_MONITOR: '0', MUSECENTER_CACHE_DIR: process.env.MUSECENTER_CACHE_DIR },
    stdio: ['pipe', 'pipe', 'pipe'],
});
const pending = [];
let stderr = '';
child.stderr.on('data', value => { stderr += value; });
createInterface({ input: child.stdout }).on('line', line => {
    const next = pending.shift();
    try { if (!next) throw Error('Unexpected fixture output'); next.resolve(JSON.parse(line)); }
    catch (error) { next?.reject(error); }
});
child.on('error', error => { for (const next of pending.splice(0)) next.reject(error); });
child.on('exit', code => { for (const next of pending.splice(0)) next.reject(Error(`Fixture exit ${code}: ${stderr}`)); });
const request = path => new Promise((resolve, reject) => {
    pending.push({ resolve, reject }); child.stdin.write(JSON.stringify({ path }) + '\n');
});
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('Network listener forbidden'); };
const oldFetch = globalThis.fetch, oldStorage = globalThis.localStorage;
let loader;
const checks = [], requests = [];
const check = async (name, fn) => { await fn(); checks.push(name); };
try {
    loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
    const { apiClient, mapApiSongToSong } = await loader.ssrLoadModule('/utils/apiClient.ts');
    const { collectionIdentity, albumCoverCandidates } = await loader.ssrLoadModule('/utils/albumCover.ts');
    let token = null;
    globalThis.localStorage = { getItem: () => token };
    globalThis.fetch = async url => {
        assert.ok(url.startsWith('/api/albums'));
        const result = await request(url); requests.push({ path: url, ...result });
        return new Response(JSON.stringify(result.body), { status: result.status });
    };
    const albums = (await apiClient.getAlbums(1, 200)).list;
    const artists = (await apiClient.getFeaturedAlbums(1, 200)).list;
    const a = artists.find(x => x.id === 'Same'), b = albums.find(x => x.id === 'Same');
    await check('real_list_keys_select_distinct_homonymous_details', async () => {
        assert.notEqual(collectionIdentity(a), collectionIdentity(b));
        const artist = await apiClient.getAlbumDetail(a.id, a.collectionId);
        const album = await apiClient.getAlbumDetail(b.id, b.collectionId);
        assert.deepEqual(artist.tracks.map(x => x.title), ['artist-only', 'duet']);
        assert.deepEqual(album.tracks.map(x => x.title), ['album-only']);
        assert.equal(artist.info.collectionId, a.collectionId);
        assert.equal(album.info.collectionId, b.collectionId);
    });
    await check('special_characters_and_unspaced_artist_separator_roundtrip', async () => {
        for (const card of [artists.find(x => x.id === 'AC/DC'), albums.find(x => x.id === 'Special %_?#')]) {
            const detail = await apiClient.getAlbumDetail(card.id, card.collectionId);
            assert.equal(detail.info.collectionId, card.collectionId);
            assert.deepEqual(detail.tracks.map(x => x.title), ['special']);
        }
    });
    await check('global_sql_order_precedes_page_and_frontend_preserves_metadata', async () => {
        const pages = [];
        for (let page = 1; page <= 4; page++) pages.push(await apiClient.getAlbums(page, 2));
        assert.deepEqual(pages.flatMap(p => p.list.map(collectionIdentity)), albums.map(collectionIdentity));
        assert.equal(pages[0].list[0].id, 'Top');
        assert.equal(pages.at(-1).pagination.hasNextPage, false);
        assert.equal((await apiClient.getAlbums(99, 2)).list.length, 0);
        await assert.rejects(apiClient.getAlbums(0, 2), e => e.status === 400 && e.code === 40001);
        for (const r of requests.filter(r => r.path.includes('pageSize=2') && r.body.code === 20000 && r.body.data.list.length)) {
            assert.ok(r.selects <= 4);
            assert.match(r.sql[1], /ORDER BY[\s\S]*LIMIT/);
        }
    });
    await check('legacy_compatibility_and_explicit_ambiguity', async () => {
        assert.deepEqual((await apiClient.getAlbumDetail('AC/DC')).tracks.map(x => x.title), ['special']);
        await assert.rejects(apiClient.getAlbumDetail('Same'), e => e.status === 409 && e.code === 40901);
        const response = requests.at(-1).body;
        assert.deepEqual(response.data.candidates.map(x => x.collectionId).sort(), [a.collectionId, b.collectionId].sort());
        await assert.rejects(apiClient.getAlbumDetail('Same', 'v1.invalid'), e => e.status === 400);
    });
    await check('real_list_detail_cover_and_cleared_wire_state', async () => {
        for (const card of [a, b, albums.find(x => x.id === 'Cleared')]) {
            const detail = await apiClient.getAlbumDetail(card.id, card.collectionId);
            assert.equal(detail.info.coverUrl, card.coverUrl);
            const covers = albumCoverCandidates(card.collectionId, detail.info, card, detail.tracks.map(mapApiSongToSong));
            if (card.id === 'Cleared') assert.deepEqual(covers, []);
            else assert.equal(covers[0], card.coverUrl);
        }
        assert.deepEqual(albumCoverCandidates(b.collectionId, null, a, []), []);
    });
    await check('inflight_actual_backend_payload_rejected_after_account_change', async () => {
        const inflight = apiClient.getAlbumDetail(a.id, a.collectionId);
        token = 'synthetic-account-switch';
        await assert.rejects(inflight, e => e.reason === 'stale');
        token = null;
    });
    const report = { passed: checks.length, checks, requests, browser_started: false, listeners_started: false,
        database: 'in-memory SQLite, eight synthetic tracks; temporary cache', transport: 'stdio Flask test_client to production apiClient' };
    if (process.env.COLLECTION_CONTRACT_REPORT) await writeFile(process.env.COLLECTION_CONTRACT_REPORT, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ passed: checks.length, checks, requests: requests.length, browser_started: false, listeners_started: false }));
} finally {
    globalThis.fetch = oldFetch; globalThis.localStorage = oldStorage;
    child.stdin.end();
    await loader?.close(); Server.prototype.listen = listen;
}
