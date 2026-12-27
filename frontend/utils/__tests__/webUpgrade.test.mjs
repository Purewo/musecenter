import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const bundle = await build({
    stdin: { resolveDir: new URL('../../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), contents: `
        export * from './utils/apiClient';
        export * from './utils/kugouPlayback';
        export * from './utils/kugouSourceAddress';
        export * from './utils/lyrics';
        export * from './utils/latestRequest';
        export * from './utils/webUpgradeWorkflows';
        export * from './utils/songLyricsReader';
        export * from './utils/commentPagination';
        export * from './utils/lyricsCandidates';
        export * from './utils/accountSession';
        export * from './hooks/useLyricsSearch';
        export * from './utils/playerAppearance';
        export * from './utils/playbackSpectrum';
    ` },
    bundle: true, write: false, platform: 'node', format: 'esm',
});
const {
    apiClient, fetchKugouMedia, setAuthToken, validateKugouSourceAddress, kugouPreviewSong, providerMediaUrls, prepareAudioTrack, kugouReplyKey,
    parseLrc, activeLyricIndex, createLatestRequest, confirmedScrapeCandidate, submitAuthorizedTransfers,
    createSongLyricsReader, createCommentPagination, defaultLyricsQuery, rankLyricsCandidates, isKugouTrackPlaying,
    accountSession, createLyricsSearch, kugouPreviewQueue, normalizePlayerBackground, isSpectrumSource, openPlaybackSpectrum,
} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

const deferred = () => {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
};
const envelope = (data, status = 200, code = 20000) =>
    new Response(JSON.stringify({ data, code, message: 'synthetic fixture' }), { status });
const tokenStorage = new Map();
globalThis.localStorage = {
    getItem: key => tokenStorage.get(key) ?? null,
    setItem: (key, value) => tokenStorage.set(key, value),
    removeItem: key => tokenStorage.delete(key),
};
globalThis.window = new EventTarget();
globalThis.fetch = () => assert.fail('Every request requires a mock');
setAuthToken('synthetic-user');
const track = { hash: 'fixture&hash', albumAudioId: '88', albumId: '50', duration: 154.9, artist: 'Test', title: 'Clip', album: 'Test' };
const target = { sourceId: 'fixture-source', targetPath: '/example' };
const status = { writableSources: [{ id: target.sourceId }], capabilities: { canTransfer: true } };
const grant = { isTrial: false, downloadAllowed: true, duration: 155, quality: '128' };
const transfer = (api, signal = new AbortController().signal, isCurrent = () => true) =>
    submitAuthorizedTransfers(api, [track], target, signal, isCurrent);

test('API sends encoded pagination and uses the current account only on API requests', async () => {
    const requests = [];
    globalThis.fetch = async (input, init) => {
        const url = new URL(input, 'https://fixture.invalid');
        requests.push({ url, init });
        return envelope(url.pathname.endsWith('comments') ? { list: [], hasMore: true } : { list: [], pagination: { page: 2 } });
    };
    await apiClient.searchKugou(' 甲 & B ', 2, 10);
    await apiClient.getKugouComments(track, 'newest', 3);
    assert.equal(requests[0].url.searchParams.get('q'), '甲 & B');
    assert.equal(requests[0].url.searchParams.get('pageSize'), '10');
    assert.equal(requests[1].url.searchParams.get('sort'), 'newest');
    assert.equal(requests[1].url.searchParams.get('hash'), track.hash);
    assert.equal(requests[1].url.searchParams.get('duration'), '155');
    for (const { init, url } of requests) {
        assert.equal(init.headers.get('Authorization'), 'Bearer synthetic-user');
        assert.equal(init.cache, 'no-store');
        assert.match(url.pathname, /^\/api\/kugou\//);
    }
    assert.deepEqual(kugouReplyKey({ id: '1', specialChildId: '2', commentCode: '3' }, '88'),
        { tid: '1', specialId: '2', code: '3', albumAudioId: '88' });
    assert.equal(kugouReplyKey({ id: '', specialChildId: '2' }), null);
});

test('admin methods retain offline, permission, conflict and media lookup failures', async () => {
    globalThis.fetch = async (url, init) => {
        switch (url) {
            case '/api/external-sources/kugou/test':
                assert.deepEqual(JSON.parse(init.body), { baseUrl: 'https://adapter.invalid' });
                return envelope({ online: false, error: 'offline' });
            case '/api/external-sources/kugou': return envelope(null, 403, 41003);
            case '/api/kugou/transfer': {
                const body = JSON.parse(init.body);
                assert.equal(body.sourceId, target.sourceId);
                assert.equal(body.items[0].sourceId, undefined);
                assert.equal(body.items[0].url, undefined);
                return envelope({ tasks: [], errors: [] });
            }
            case '/api/kugou/transfers/task': return envelope(null, 409, 40901);
            case '/api/library/songs/123': return envelope(null, 404, 40002);
            case '/api/library/actions/scrape/stop': return envelope(null);
            default: return envelope(null, 502, 50200);
        }
    };
    assert.equal((await apiClient.testKugouSource('https://adapter.invalid')).online, false);
    await assert.rejects(apiClient.unbindKugouSource(), { status: 403, code: 41003 });
    await assert.rejects(apiClient.deleteKugouTransfer('task'), { status: 409, code: 40901 });
    await assert.rejects(apiClient.getLibrarySong('123'), { status: 404 });
    await assert.rejects(apiClient.resolveKugouPreview(track), { status: 502, code: 50200 });
    assert.equal(await apiClient.stopScrape(), null);
    await apiClient.createKugouTransfers([{ ...track, sourceId: 'ignored', url: 'https://fixture.invalid/audio' }], target);
});

test('Kugou loopback addresses travel in existing authenticated MuseCenter requests', async () => {
    const authorized = ['127.0.0.1', 'localhost', '[::1]'].map(host => `http://${host}:13500`);
    const requests = [];
    globalThis.fetch = async (input, init) => {
        assert.equal(init.cache, 'no-store');
        assert.ok(input === '/api/external-sources/kugou/test' || input === '/api/external-sources/kugou');
        const body = JSON.parse(init.body);
        requests.push({ input, method: init.method, body });
        if (init.headers.get('Authorization') !== 'Bearer synthetic-user') return envelope(null, 403, 41003);
        if (!authorized.includes(body.baseUrl)) return envelope(null, 400, 40001);
        return envelope({ online: true, enabled: true, bound: init.method === 'PUT' });
    };
    for (const baseUrl of authorized) {
        const address = validateKugouSourceAddress(` ${baseUrl} `);
        assert.deepEqual(address, { baseUrl });
        assert.equal((await apiClient.testKugouSource(address.baseUrl)).online, true);
        assert.equal((await apiClient.saveKugouSource(address.baseUrl)).bound, true);
        assert.deepEqual(requests.splice(0), [
            { input: '/api/external-sources/kugou/test', method: 'POST', body: { baseUrl } },
            { input: '/api/external-sources/kugou', method: 'PUT', body: { baseUrl, enabled: true } },
        ]);
    }
    assert.deepEqual(validateKugouSourceAddress('https://adapter.invalid/prefix'), { baseUrl: 'https://adapter.invalid/prefix' });
    for (const input of ['', 'localhost:13500', 'ftp://localhost:13500', 'http:///localhost:13500',
        'http://localhost:0', 'http://localhost:65536', 'http://user@localhost:13500',
        'http://::1:13500', 'http://localhost:13500/?q=1', 'http://localhost:13500/#x']) {
        assert.ok(validateKugouSourceAddress(input).error, input);
    }
    const alternatePort = 'http://localhost:13501';
    assert.deepEqual(validateKugouSourceAddress(alternatePort), { baseUrl: alternatePort });
    await assert.rejects(apiClient.testKugouSource(alternatePort), { status: 400 });
    await assert.rejects(apiClient.saveKugouSource(alternatePort), { status: 400 });

    const respond = globalThis.fetch;
    const late = deferred();
    globalThis.fetch = () => late.promise;
    const previousBinding = apiClient.saveKugouSource(authorized[0]);
    setAuthToken('other-synthetic-user');
    late.resolve(envelope({ baseUrl: authorized[0], bound: true }));
    await assert.rejects(previousBinding, { reason: 'stale' });
    globalThis.fetch = respond;
    try {
        await assert.rejects(apiClient.testKugouSource(authorized[0]), { status: 403 });
        await assert.rejects(apiClient.saveKugouSource(authorized[0]), { status: 403 });
    } finally {
        setAuthToken('synthetic-user');
    }
});

test('account changes and request cancellation discard obsolete API results', async () => {
    const late = deferred();
    globalThis.fetch = () => late.promise;
    const pending = apiClient.getKugouStatus();
    setAuthToken('different');
    setAuthToken('synthetic-user');
    late.resolve(envelope(null, 401, 41001));
    await assert.rejects(pending, { reason: 'stale' });
    assert.ok([...tokenStorage.values()].includes('synthetic-user'));

    const response = deferred(), cancel = new AbortController();
    globalThis.fetch = () => response.promise;
    const aborted = apiClient.searchKugou('fixture', 1, 20, cancel.signal);
    cancel.abort();
    response.resolve(envelope({ list: [] }));
    await assert.rejects(aborted, { name: 'AbortError' });
});

test('dry-run never writes and apply requires the reviewed match; WebDAV browse uses only a saved source', async () => {
    globalThis.fetch = async (url, init) => {
        const body = JSON.parse(init.body);
        if (url === '/api/storage/browse') {
            assert.deepEqual(body, { sourceId: target.sourceId, targetPath: '/folder with spaces' });
            return envelope([{ name: 'child', path: '/folder with spaces/child', type: 'dir' }]);
        }
        assert.equal(url, '/api/library/songs/123/scrape');
        if (body.dryRun) return envelope({ status: 'preview', songId: '123', matched: track });
        assert.deepEqual(body.candidate, track);
        return envelope({ status: 'skipped', songId: '123' });
    };
    const options = { mode: 'fill_missing', includeLyrics: true };
    const preview = await apiClient.previewSongScrape('123', options);
    assert.throws(() => confirmedScrapeCandidate(preview, '124'), { status: 400 });
    assert.throws(() => confirmedScrapeCandidate({ ...preview, matched: null }, '123'), { status: 400 });
    assert.equal((await apiClient.applySongScrape('123', options, confirmedScrapeCandidate(preview, '123'))).status, 'skipped');
    assert.equal((await apiClient.browseBoundWebDav(target.sourceId, '/folder with spaces'))[0].type, 'dir');
});

test('avatar validates file permissions and uses a multipart boundary from the browser', async () => {
    assert.throws(() => apiClient.uploadUserAvatar(new File(['x'], 'x.svg', { type: 'image/svg+xml' })));
    const file = new File(['fixture'], 'x.png', { type: 'image/png' });
    globalThis.fetch = async (url, init) => {
        assert.equal(url, '/api/user/avatar');
        assert.equal(init.method, 'POST');
        assert.equal(init.headers.get('Content-Type'), null);
        assert.equal(init.body.get('file').name, file.name);
        return envelope({ user: { id: 'id', avatarUrl: '/api/user/avatars/fixture' } });
    };
    assert.equal((await apiClient.uploadUserAvatar(file)).user.id, 'id');
});

test('only explicitly authorized full tracks are submitted, with resolved quality and per-track results', async () => {
    const items = ['allowed', 'trial', 'wrong-type', 'unknown-length', 'network']
        .map(hash => ({ ...track, hash }));
    const api = {
        getKugouStatus: async () => status,
        resolveKugouPreview: async ({ hash }) => {
            switch (hash) {
                case 'trial': return { ...grant, isTrial: true };
                case 'wrong-type': return { ...grant, downloadAllowed: 'true' };
                case 'unknown-length': return { ...grant, duration: 0 };
                case 'network': throw Error('provider temporarily unavailable');
                default: return grant;
            }
        },
        createKugouTransfers: async (approved, destination) => {
            assert.deepEqual(approved, [{ ...items[0], quality: '128' }]);
            assert.deepEqual(destination, target);
            return { tasks: [{ id: 'job', status: 'queued' }], errors: [] };
        },
    };
    const result = await submitAuthorizedTransfers(api, items, target, new AbortController().signal, () => true);
    assert.equal(result.tasks.length, 1);
    assert.equal(result.errors.length, 4);
    assert.equal(result.errors[0].error, 'TRACK_DOWNLOAD_NOT_AUTHORIZED');
});

test('role denial, missing storage, cancellation and account change never enqueue a transfer', async () => {
    const unexpected = () => assert.fail('should not enqueue');
    const api = {
        getKugouStatus: async () => status,
        resolveKugouPreview: async () => grant,
        createKugouTransfers: unexpected,
    };
    await assert.rejects(transfer({ ...api, getKugouStatus: async () =>
        ({ ...status, capabilities: { canTransfer: false, transferReason: 'ADMIN_REQUIRED' } }) }), { status: 403 });
    await assert.rejects(transfer({ ...api, getKugouStatus: async () => ({ ...status, writableSources: [] }) }), { status: 400 });
    const controller = new AbortController();
    await assert.rejects(transfer({ ...api, resolveKugouPreview: async () => {
        controller.abort();
        return grant;
    } }, controller.signal), { name: 'AbortError' });
    let current = true;
    await assert.rejects(transfer({ ...api, resolveKugouPreview: async () => {
        current = false;
        return grant;
    } }, undefined, () => current), { reason: 'stale' });
});

test('an uncertain transfer response is surfaced without automatic re-submission', async () => {
    let calls = 0;
    await assert.rejects(transfer({
        getKugouStatus: async () => status,
        resolveKugouPreview: async () => grant,
        createKugouTransfers: async () => { calls++; throw Error('connection lost after POST'); },
    }), /connection lost/);
    assert.equal(calls, 1);
});

test('superseded search and cancelled comment reads do not show a late result', async () => {
    const requests = [];
    let current = true;
    const reader = createLatestRequest(signal => {
        const request = { ...deferred(), signal };
        requests.push(request);
        return request.promise;
    }, () => current);
    const old = reader.refresh(), next = reader.refresh();
    assert.equal(requests[0].signal.aborted, true);
    requests[1].resolve(['latest']);
    await next;
    requests[0].resolve(['old']);
    await old;
    assert.deepEqual(reader.getSnapshot().data, ['latest']);
    const cancelled = reader.refresh();
    reader.cancel();
    requests[2].resolve(['aborted']);
    await cancelled;
    assert.equal(reader.getSnapshot().loading, false);
    const switched = reader.refresh();
    current = false;
    requests[3].resolve(['other account']);
    await switched;
    assert.deepEqual(reader.getSnapshot().data, ['latest']);
});

test('preview queue stores only lookup information and rejects unsafe media addresses', () => {
    const song = kugouPreviewSong({ ...track, url: 'https://fixture.invalid/audio' }, '128');
    assert.equal(song.source, 'kugou-preview');
    assert.equal(song.url, undefined);
    assert.equal(song.song_id, undefined);
    assert.equal(song.kugouTrack.hash, track.hash);
    const a = '/api/kugou/media/fixture_a=';
    const b = '/api/kugou/media/fixture_b=';
    assert.deepEqual(providerMediaUrls(a, ['https://fixture.invalid/a', a, b]), [a, b]);
    assert.throws(() => providerMediaUrls('https://fixture.invalid' + a), { reason: 'contract' });
});

test('private media uses Bearer on the MuseCenter endpoint and discards old account bytes', async () => {
    const path = '/api/kugou/media/fixture=';
    const signal = new AbortController().signal;
    setAuthToken('synthetic-owner');
    const pending = deferred();
    let calls = 0;
    globalThis.fetch = async (url, init) => {
        calls++;
        assert.equal(url, path);
        assert.deepEqual(init.headers, { Authorization: 'Bearer synthetic-owner' });
        assert.equal(init.redirect, 'error');
        assert.equal(init.credentials, 'omit');
        assert.equal(init.cache, 'no-store');
        return calls === 1 ? new Response('media-fixture', { headers: { 'Content-Type': 'image/png' } }) : pending.promise;
    };
    for (const address of ['//fixture.invalid' + path, path + '?x=1', path + '\n', '/api/kugou/media/../fixture']) {
        await assert.rejects(fetchKugouMedia(address, 'image', signal), { reason: 'contract' });
    }
    assert.equal(calls, 0);
    assert.equal(await (await fetchKugouMedia(path, 'image', signal)).text(), 'media-fixture');
    const stale = fetchKugouMedia(path, 'audio', signal);
    setAuthToken('synthetic-other');
    pending.resolve(new Response('other-fixture', { headers: { 'Content-Type': 'audio/mpeg' } }));
    await assert.rejects(stale, { reason: 'stale' });
    setAuthToken('synthetic-user');
});

test('track selector waits for metadata, refuses an unsupported browser and handles cancellation', async () => {
    const audio = Object.assign(new EventTarget(), { src: 'https://fixture.invalid/track', currentSrc: '', readyState: 0,
        audioTracks: [{ enabled: true }, { enabled: false }], load() {} });
    const ready = prepareAudioTrack(audio, 1, new AbortController().signal);
    audio.currentSrc = audio.src;
    audio.readyState = 1;
    audio.dispatchEvent(new Event('loadedmetadata'));
    await ready;
    assert.deepEqual(audio.audioTracks.map(track => track.enabled), [false, true]);
    delete audio.audioTracks;
    await assert.rejects(prepareAudioTrack(audio, 1, new AbortController().signal), { name: 'NotSupportedError' });
    audio.readyState = 0;
    const abort = new AbortController();
    const pending = prepareAudioTrack(audio, 1, abort.signal);
    abort.abort();
    await assert.rejects(pending, { name: 'AbortError' });
});

test('timed lyric offsets, plain text, backward seek and late refresh preserve shared timing', async () => {
    const rows = parseLrc('\uFEFF[offset:+200]\n[00:01.20][00:09.2] One\n[00:02:00] Two');
    assert.deepEqual(rows.map(row => row.time), [1, 1.8, 9]);
    assert.equal(activeLyricIndex(rows, 9, 0), 2);
    assert.equal(activeLyricIndex(rows, 1, 0), 0);
    assert.equal(activeLyricIndex(rows, 0, 0), -1);
    const first = deferred();
    let calls = 0;
    const reader = createSongLyricsReader('1', () => ++calls === 1 ? first.promise :
        Promise.resolve({ format: 'text', status: 'found', lrcContent: '[00:10.00] plain text' }));
    const pending = reader.refresh();
    reader.cancel();
    await reader.refresh();
    first.resolve({ format: 'lrc', lrcContent: '[00:00.0] stale' });
    await pending;
    assert.deepEqual(reader.getSnapshot().lines, []);
    assert.equal(reader.getSnapshot().plainText, '[00:10.00] plain text');
});

test('versions with the same hash remain distinct and exact lyric candidates rank first', () => {
    const original = { ...track, title: 'Night Signal', artist: 'Fixture', duration: 180 };
    const remaster = { ...original, albumAudioId: '90', duration: 192 };
    const song = { title: 'Night Signal', artist: 'Fixture', durationSec: 180 };
    const sameTitle = { ...original, artist: 'Other', albumAudioId: '91' };
    assert.deepEqual(rankLyricsCandidates(song, [sameTitle, remaster, original]), [original, remaster, sameTitle]);
    assert.equal(defaultLyricsQuery({ ...song, artist: ' 未知歌手 ' }), 'Night Signal');
    const current = kugouPreviewSong(remaster, 'flac').id;
    assert.equal(isKugouTrackPlaying(current, original), false);
    assert.equal(isKugouTrackPlaying(current, remaster), true);
    const playback = kugouPreviewQueue({ ...remaster }, 'flac', [original, remaster, remaster, sameTitle]);
    assert.equal(playback.queue.length, 3);
    assert.equal(playback.queue[1], playback.song);
    assert.equal(playback.song.id, current);
});

test('lyrics selection cancels stale reads and writes at most once for the original song', async () => {
    const previous = { ...apiClient };
    const A = deferred(), B = deferred(), write = deferred();
    const writes = [];
    try {
        setAuthToken('synthetic-lyrics-session');
        apiClient.getMe = async () => ({ user: { id: 'fixture' } });
        const session = await accountSession.ensure();
        apiClient.getKugouLyrics = candidate => candidate.albumAudioId === '88' ? A.promise : B.promise;
        apiClient.uploadSongLyrics = (id, text) => { writes.push([id, text]); return write.promise; };
        const song = { id: '41', source: 'backend', title: 'Fixture', artist: 'Synth' };
        const editor = createLyricsSearch(song, true, session);
        const close = editor.activate();
        const first = editor.select(track);
        const second = editor.select({ ...track, albumAudioId: '89' });
        B.resolve({ format: 'text', lrcContent: '[00:12.00] synthetic literal' });
        await second;
        A.resolve({ format: 'lrc', lrcContent: '[00:07.00] old synthetic line' });
        await first;
        assert.deepEqual(editor.getSnapshot().preview.lines, []);
        assert.equal(editor.getSnapshot().preview.track.albumAudioId, '89');
        const saving = editor.save();
        assert.equal(await editor.save(), false);
        close();
        write.resolve({});
        assert.equal(await saving, false);
        assert.deepEqual(writes, [['41', '[00:12.00] synthetic literal']]);
    } finally { Object.assign(apiClient, previous); }
});

test('comment append retains matches and first-page count through errors and retries', async () => {
    const requests = [];
    let attempts = 0;
    const pages = createCommentPagination(async page => {
        requests.push(page);
        if (page === 1) return { page, list: [{ id: 'a' }], count: 12, matched: { albumAudioId: '88' }, hasMore: true };
        if (++attempts === 1) throw Error('synthetic timeout');
        return { page, list: [{ id: 'a' }, { id: 'b' }, { id: 'b' }], count: 0, matched: null, hasMore: false };
    }, () => true);
    await pages.refresh();
    const adding = pages.loadMore();
    assert.equal(pages.loadMore(), undefined);
    await adding;
    assert.match(pages.getSnapshot().error.message, /timeout/);
    assert.equal(pages.getSnapshot().data.list.length, 1);
    await pages.refresh();
    assert.deepEqual(requests, [1, 2, 2]);
    assert.deepEqual(pages.getSnapshot().data.list.map(item => item.id), ['a', 'b']);
    assert.equal(pages.getSnapshot().data.count, 12);
    assert.equal(pages.getSnapshot().data.matched.albumAudioId, '88');
});

test('appearance validates old modes and reads captured PCM without redirecting native output', async () => {
    const origin = 'https://fixture.invalid';
    assert.equal(normalizePlayerBackground('unknown'), 'square');
    assert.equal(normalizePlayerBackground('ai_art'), 'ai_art');
    assert.equal(normalizePlayerBackground('color_vinyl'), 'color_vinyl');
    assert.equal(isSpectrumSource(origin + '/api/player/stream?mode=redirect', origin), false);
    assert.equal(isSpectrumSource(origin + '/api/player/stream?mode=proxy', origin), true);
    assert.equal(isSpectrumSource('blob:https://outside.invalid/a', origin), false);
    const initial = globalThis.AudioContext;
    const calls = [];
    const track = { readyState: 'live', stop: () => calls.push('stop copy') };
    const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
    globalThis.AudioContext = class {
        state = 'running';
        createMediaStreamSource(input) {
            assert.equal(input, stream);
            return { connect: () => calls.push('analyse copy'), disconnect: () => calls.push('disconnect copy') };
        }
        createAnalyser() { return {}; }
        async resume() {}
        async close() { calls.push('close context'); }
    };
    const audio = { currentSrc: 'blob:' + origin + '/a', captureStream: () => stream };
    try {
        const graph = openPlaybackSpectrum(audio, origin);
        assert.ok(graph);
        await graph.resume();
        graph.close();
        assert.deepEqual(calls, ['analyse copy', 'disconnect copy', 'stop copy', 'close context']);
        assert.equal(audio.currentSrc, 'blob:' + origin + '/a');
    } finally { globalThis.AudioContext = initial; }
});
