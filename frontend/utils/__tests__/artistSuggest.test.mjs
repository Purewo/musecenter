import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { Server } from 'node:net';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFile, writeFile } from 'node:fs/promises';

// Vite is only a TS module loader. No UI or browser is started.
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('Node listener forbidden'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [], requests = [], stores = [];
const check = async (name, fn) => { await fn(); checks.push({ name, status: 'passed' }); };
const tick = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const settled = async store => {
    for (let i = 0; i < 150; i++) {
        if (['ready', 'error'].includes(store.getSnapshot().status)) return store.getSnapshot();
        await tick();
    }
    throw Error('search state did not settle');
};
let child, stopTimer;
const realFetch = globalThis.fetch;
try {
    const storage = new Map();
    globalThis.localStorage = { getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
    globalThis.window = new EventTarget();
    const { apiClient, TOKEN_KEY, setBackendBaseUrl, setAuthToken } = await loader.ssrLoadModule('/utils/apiClient.ts');
    const { parseSearchSuggestions, suggestionTarget } = await loader.ssrLoadModule('/utils/searchSuggestions.ts');
    const { searchNavigation, requestSearchNavigation, SEARCH_NAVIGATE, isSearchTarget } = await loader.ssrLoadModule('/utils/searchNavigation.ts');
    const { createRankedSearchState, searchAccountScope } = await loader.ssrLoadModule('/utils/rankedSearch.ts');
    const { createSearchState } = await loader.ssrLoadModule('/utils/searchState.ts');
    const { SearchSuggestionRows } = await loader.ssrLoadModule('/components/SearchSuggestionRows.tsx');

    child = spawn(process.env.SEARCH_PYTHON, ['utils/__tests__/artistSuggestBridge.py'], {
        env: { ...process.env, ...JSON.parse(process.env.SEARCH_PY_ENV) }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', value => { stderr += value; });
    const lines = createInterface({ input: child.stdout });
    let readyResolve, readyReject;
    const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    lines.on('line', line => { const value = JSON.parse(line); if (value.ready) readyResolve(value); });
    const exit = new Promise(resolve => child.once('exit', code => { readyReject(Error(stderr)); resolve(code); }));
    stopTimer = setTimeout(() => child?.kill(), 30000);
    const fixture = await ready;
    storage.set(TOKEN_KEY, fixture.tokens.a);
    globalThis.fetch = async (url, options = {}) => {
        assert.ok(String(url).startsWith('/api/search/') || String(url) === '/api/user/play-events');
        const response = await realFetch('http://127.0.0.1:48769' + url, options);
        requests.push({ path: url, method: options.method ?? 'GET', status: response.status,
            cacheControl: response.headers.get('cache-control'), vary: response.headers.get('vary'),
            actor: storage.get(TOKEN_KEY) === fixture.tokens.a ? 'a' : storage.has(TOKEN_KEY) ? 'b' : 'anonymous',
            body: await response.clone().json() });
        return response;
    };
    let items, artistTarget;
    await check('real_HTTP_WSGI_q_cat_typed_order_and_labels_preserved', async () => {
        const data = await apiClient.getSearchSuggestions('猫');
        const wire = requests.at(-1);
        assert.equal(wire.status, 200); assert.equal(wire.body.code, 20000);
        assert.match(wire.cacheControl, /no-store/); assert.match(wire.vary, /Authorization/);
        assert.deepEqual(data, wire.body.data);
        items = data.suggestions;
        assert.ok(items.length > 0 && items.length <= 8);
        assert.ok(items.some(item => item.type === 'song' && item.label === '学猫叫'));
        assert.ok(items.some(item => item.type === 'song' && item.label === '檐上猫'));
        assert.ok(!items.some(item => item.label === '伤不起' || item.label === '王麟、老猫'));
        assert.equal(items.filter(item => item.type === 'artist' && item.label === '老猫').length, 1);
        assert.equal(items.filter(item => item.label === '猫').length, 2); // Distinct type identities.
        assert.equal(new Set(items.map(item => item.key)).size, items.length);
    });
    await check('typed_selection_dispatches_artist_not_collaboration_or_song_title', async () => {
        const navigate = event => { if (isSearchTarget(event.detail)) searchNavigation.commit(event.detail); };
        window.addEventListener(SEARCH_NAVIGATE, navigate);
        try {
            const artist = items.find(item => item.type === 'artist' && item.label === '老猫');
            const rows = SearchSuggestionRows({ items, onSelect: item => requestSearchNavigation(suggestionTarget(item)) });
            rows.props.children[items.indexOf(artist)].props.onClick();
            artistTarget = searchNavigation.getSnapshot();
            assert.deepEqual(artistTarget, { kind: 'artist', q: '老猫', artist: '老猫' });
            requestSearchNavigation(suggestionTarget(items.find(item => item.type === 'song' && item.label === '学猫叫')));
            assert.deepEqual(searchNavigation.getSnapshot(), { kind: 'search', q: '学猫叫' });
            assert.equal(isSearchTarget({ kind: 'artist', q: '猫', artist: '' }), false);
            assert.equal(isSearchTarget({ kind: 'song', q: '伤不起' }), false);
        } finally { window.removeEventListener(SEARCH_NAVIGATE, navigate); }
    });
    await check('production_state_artist_exact_membership_all_pages_and_text_submit_clear', async () => {
        searchNavigation.commit(artistTarget);
        const state = createRankedSearchState('complete', 1, searchNavigation.getSnapshot()); stores.push(state);
        const songs = [];
        for (let page = 1; page <= 3; page++) {
            state.query('老猫', page);
            const result = await settled(state); assert.equal(result.status, 'ready');
            assert.equal(result.data.pagination.songs.total, 3);
            assert.equal(result.data.pagination.songs.page, page);
            songs.push(...result.data.songs);
            assert.equal(new URL(requests.at(-1).path, 'https://fixture.invalid').searchParams.get('artist'), '老猫');
        }
        assert.deepEqual(new Set(songs.map(song => song.title)), new Set(['伤不起', '合唱甲', '合唱乙']));
        assert.equal(songs.find(song => song.title === '伤不起').artist, '王麟、老猫');
        assert.equal(new Set(songs.map(song => song.id)).size, 3);
        searchNavigation.commit({ kind: 'search', q: '老猫' });
        const full = createRankedSearchState('complete', 20, searchNavigation.getSnapshot()); stores.push(full);
        full.query('老猫'); const result = await settled(full);
        assert.equal(result.status, 'ready'); assert.ok(result.data.songs.some(song => song.artist === '老猫咪'));
        assert.equal(new URL(requests.at(-1).path, 'https://fixture.invalid').searchParams.has('artist'), false);
        state.query('学猫叫'); await settled(state);
        assert.equal(new URL(requests.at(-1).path, 'https://fixture.invalid').searchParams.has('artist'), false);
    });
    await check('server_credit_grammar_preserves_band_names_and_existing_song_semantics', async () => {
        for (const name of ['AC/DC', 'Simon&Garfunkel', 'Singer']) {
            const data = await apiClient.getSearchSuggestions(name);
            assert.ok(data.suggestions.some(item => item.type === 'artist' && item.label === name));
        }
        const song = await apiClient.getSearchSuggestions('伤不起');
        assert.deepEqual(suggestionTarget(song.suggestions.find(item => item.label === '伤不起')),
            { kind: 'search', q: '伤不起' });
        const full = await apiClient.search('猫', 1, 20);
        assert.ok(full.songs.some(item => item.title === '伤不起')); // Explicit full text remains broad.
    });
    await check('existing_effective_play_frequency_server_order_and_account_isolation', async () => {
        await apiClient.recordPlayEvent(fixture.ids[3], 'artist-fixture-effective-0001', 30);
        const a = await apiClient.search('老猫', 1, 1, undefined, '老猫');
        assert.equal(a.songs[0].title, '合唱甲');
        const data = await apiClient.getSearchSuggestions('猫');
        assert.deepEqual(data.suggestions, requests.at(-1).body.data.suggestions);
        setAuthToken(fixture.tokens.b);
        assert.equal(searchNavigation.getSnapshot(), null);
        const b = await apiClient.search('老猫', 1, 1, undefined, '老猫');
        assert.equal(b.songs[0].title, '伤不起');
        setAuthToken(null);
        const anon = await apiClient.search('老猫', 1, 1, undefined, '老猫');
        assert.deepEqual(anon.songs, b.songs);
    });
    await check('IME_debounce_one_final_single_character_request_and_cancel_dispose', async () => {
        const s = createRankedSearchState('suggest'); stores.push(s);
        const before = requests.length;
        s.compositionStart(); s.query('m'); s.query('ma'); await tick(310);
        assert.equal(requests.length, before);
        s.compositionEnd('猫'); s.query('猫');
        assert.equal((await settled(s)).status, 'ready');
        assert.equal(requests.length, before + 1);
        s.query('取消'); s.dispose(); await tick(310); assert.equal(requests.length, before + 1);
    });
    await check('stale_response_abort_account_backend_change_and_error_distinct_from_empty', async () => {
        let resolve, signal;
        const s = createSearchState((q, p, input) => { signal = input; return new Promise(r => { resolve = r; }); }, searchAccountScope, 0);
        stores.push(s);
        s.query('旧'); await tick(); const oldResolve = resolve, oldSignal = signal;
        s.query('猫'); await tick(); resolve(['new']); await flush();
        oldResolve(['old']); await flush(); assert.equal(oldSignal.aborted, true); assert.deepEqual(s.getSnapshot().data, ['new']);
        s.query('猫'); await tick(); setAuthToken(fixture.tokens.a); resolve(['anonymous-late']); await flush();
        assert.equal(s.getSnapshot().data, null); s.reset();
        searchNavigation.commit(artistTarget);
        s.query('猫'); await tick(); setBackendBaseUrl('/changed-api'); resolve(['backend-late']); await flush();
        assert.equal(searchNavigation.getSnapshot(), null); assert.equal(s.getSnapshot().data, null);
        s.reset(); setBackendBaseUrl('/api');
        const empty = await apiClient.getSearchSuggestions('不存在'); assert.deepEqual(empty.suggestions, []);
        const failure = createSearchState(async () => { throw Error('offline'); }, searchAccountScope, 0); stores.push(failure);
        failure.query('猫'); await settled(failure); assert.equal(failure.getSnapshot().status, 'error');
        assert.equal(failure.getSnapshot().data, null);
    });
    await check('malformed_or_legacy_label_only_payload_never_silently_downgrades_target', async () => {
        for (const value of [{ keywords: ['老猫'] }, { keywords: [], suggestions: [{ type: 'artist', key: 'artist:老猫',
            label: '老猫', target: { kind: 'search', q: '伤不起' } }] },
            { keywords: [], suggestions: Array(9).fill(items[0]) }]) assert.throws(() => parseSearchSuggestions(value));
        const fetchHTTP = globalThis.fetch;
        globalThis.fetch = async () => new Response(JSON.stringify({ code: 20000, data: { keywords: ['老猫'] } }));
        try {
            await assert.rejects(apiClient.getSearchSuggestions('猫'), /搜索建议数据异常/);
            globalThis.fetch = async () => new Response(JSON.stringify({ keywords: [], suggestions: [] }));
            await assert.rejects(apiClient.getSearchSuggestions('猫'), /Invalid API response envelope/);
            globalThis.fetch = async () => new Response(JSON.stringify({ code: 50000, message: 'fixture failure', data: null }));
            await assert.rejects(apiClient.getSearchSuggestions('猫'), /fixture failure/);
        }
        finally { globalThis.fetch = fetchHTTP; }
    });
    await check('App_typed_event_and_explicit_text_entry_wiring_present', async () => {
        const app = await readFile('App.tsx', 'utf8');
        assert.match(app, /searchNavigation\.commit\(target \?\? \{ kind: 'search', q \}\)/);
        assert.match(app, /if \(isSearchTarget\(target\)\) handleSearch\(target.q, target\)/);
        assert.match(app, /removeEventListener\(SEARCH_NAVIGATE, navigate\)/);
    });
    child.stdin.end('stop\n'); assert.equal(await exit, 0); child = null;
    await writeFile(process.env.SEARCH_REPORT, JSON.stringify({ passed: checks.length, checks, requests,
        backend_revision: '15452165f40192a3dbb7f5e6d2a5f8361358026b', backend_candidate_unchanged: true,
        transport: 'real loopback HTTP to wsgiref Flask WSGI; actual response bodies through production apiClient',
        browser_started: false, synthetic_only: true, preview_started: false, fixture_clean_shutdown: true,
        service_log: stderr }, null, 2));
    console.log(JSON.stringify({ passed: checks.length, http_requests: requests.length, browser_started: false }));
} finally {
    clearTimeout(stopTimer); if (child) child.kill(); stores.forEach(store => store.dispose());
    globalThis.fetch = realFetch; await loader.close(); Server.prototype.listen = listen;
}
