import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { createServer } from 'vite';

// Module loading only: no HTTP listener or browser. Audit source before running.
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
globalThis.window = new EventTarget();
globalThis.location = { origin: 'https://fixture.example' };
const checks = [], requests = [];
const check = async (name, fn) => { await fn(); checks.push({ name, status: 'passed' }); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
let child, lines;
try {
    const api = await loader.ssrLoadModule('/utils/apiClient.ts');
    const { createAccountSession, normalizeBackendIdentity } = await loader.ssrLoadModule('/utils/accountSession.ts');
    const { createAccountSongCollection } = await loader.ssrLoadModule('/utils/accountSongCollection.ts');
    const { createDownloadLedger, downloadLedgerKey, saveConfirmedDownload } = await loader.ssrLoadModule('/utils/downloadLedger.ts');
    const { collectionState, profileCollectionEntry, validateCollectionSummary } = await loader.ssrLoadModule('/utils/profileCollections.ts');
    const { PROFILE_CHANGED } = await loader.ssrLoadModule('/utils/profileEvents.ts');
    const song = { id: '1', title: 'Synthetic', artist: 'Fixture', album: '', duration: 1, coverUrl: '' };
    const identity = { userId: 'A', backendIdentity: 'https://fixture.example/api', key: JSON.stringify(['https://fixture.example/api', 'A']) };
    const page = (total, number = 1, items = [song], hasNextPage = false) => ({ list: items, pagination: { total, page: number, pageSize: 50, totalPages: Math.ceil(total / 50), hasNextPage } });
    const makeSession = () => {
        const context = { backend: identity.backendIdentity, token: 'A' };
        const session = createAccountSession(() => ({ ...context }), async () => ({ user: { id: context.token } }));
        return { context, session };
    };

    await check('normalized_backend_and_no_jwt_in_identity_key', async () => {
        assert.equal(normalizeBackendIdentity('/api/', location.origin), identity.backendIdentity);
        const { session } = makeSession();
        const ready = await session.ensure();
        assert.equal(ready.status, 'ready');
        assert.equal(ready.identity.userId, 'A');
        assert.equal(ready.identity.key, identity.key);
        assert.ok(!downloadLedgerKey(ready.identity).includes('token'));
    });
    await check('unauthenticated_never_requests_legacy_playlist_fallback', async () => {
        let calls = 0;
        const session = createAccountSession(() => ({ backend: identity.backendIdentity, token: null }), async () => { calls++; return { user: { id: 'bad' } }; });
        const state = await session.ensure();
        assert.equal(state.status, 'not_authenticated'); assert.equal(calls, 0);
    });
    await check('failed_identity_is_error_not_real_zero', async () => {
        const session = createAccountSession(() => ({ backend: identity.backendIdentity, token: 'fixture' }), async () => { throw new Error('offline'); });
        assert.equal((await session.ensure()).status, 'error');
    });
    await check('late_identity_verification_cannot_restore_old_account', async () => {
        const context = { backend: identity.backendIdentity, token: 'A' }, first = deferred();
        let count = 0;
        const session = createAccountSession(() => ({ ...context }), () => ++count === 1 ? first.promise : Promise.resolve({ user: { id: 'B' } }));
        const old = session.ensure(); context.token = 'B';
        assert.equal(session.getSnapshot().identity, null);
        assert.equal((await session.ensure()).identity.userId, 'B');
        first.resolve({ user: { id: 'A' } }); await old;
        assert.equal(session.getSnapshot().identity.userId, 'B');
    });
    await check('full_total_is_not_current_page_length_and_legacy_duplicates_remain', async () => {
        const { session } = makeSession(); await session.ensure();
        const store = createAccountSongCollection('favorites', session, async number => page(125, number, [song, song], number === 1));
        await store.refresh();
        assert.equal(store.getSnapshot().total, 125); assert.equal(store.getSnapshot().songs.length, 2);
        await store.loadMore(); assert.equal(store.getSnapshot().songs.length, 4); assert.equal(store.getSnapshot().total, 125);
    });
    await check('real_empty_collection_ready_zero', async () => {
        const { session } = makeSession(); await session.ensure();
        const store = createAccountSongCollection('history', session, async () => page(0, 1, []));
        await store.refresh(); assert.equal(store.getSnapshot().status, 'ready'); assert.equal(store.getSnapshot().total, 0);
    });
    await check('list_failure_and_retry_preserve_error_vs_zero', async () => {
        const { session } = makeSession(); await session.ensure(); let fail = true;
        const store = createAccountSongCollection('history', session, async () => { if (fail) throw new Error('server failed'); return page(3); });
        await store.refresh(); assert.equal(store.getSnapshot().status, 'error'); assert.equal(store.getSnapshot().total, null);
        fail = false; await store.refresh(); assert.equal(store.getSnapshot().total, 3);
    });
    await check('reset_supersedes_inflight_page_and_drops_old_response', async () => {
        const { session } = makeSession(); await session.ensure(); const slow = deferred(); let count = 0;
        const store = createAccountSongCollection('history', session, () => ++count === 1 ? slow.promise : Promise.resolve(page(1, 1, [{ ...song, id: 'new' }])));
        const first = store.refresh(); await store.refresh(); slow.resolve(page(90)); await first;
        assert.equal(store.getSnapshot().songs[0].id, 'new'); assert.equal(store.getSnapshot().total, 1);
    });
    await check('switch_and_logout_clear_rows_and_ignore_late_list', async () => {
        const { context, session } = makeSession(); await session.ensure(); const slow = deferred();
        const store = createAccountSongCollection('favorites', session, () => slow.promise);
        const first = store.refresh(); context.token = 'B';
        assert.deepEqual(store.getSnapshot().songs, []); assert.equal(store.getSnapshot().total, null);
        await session.ensure(); slow.resolve(page(55)); await first;
        assert.deepEqual(store.getSnapshot().songs, []);
        context.token = null; assert.equal(store.getSnapshot().status, 'not_authenticated');
    });
    await check('backend_switch_invalidates_verified_identity', async () => {
        const { context, session } = makeSession(); const old = await session.ensure(); context.backend = 'https://other.example/api';
        assert.equal(session.isCurrent(old), false); assert.equal(session.getSnapshot().identity, null);
        assert.equal((await session.ensure()).identity.backendIdentity, context.backend);
    });
    await check('mutation_event_refreshes_active_collection_and_history_filter_does_not_fake_delete', async () => {
        const { session } = makeSession(); await session.ensure(); let calls = 0;
        const store = createAccountSongCollection('history', session, async () => { calls++; return page(3); });
        const unsubscribe = store.subscribe(() => {}); await tick();
        const before = calls;
        window.dispatchEvent(new CustomEvent(PROFILE_CHANGED, { detail: { keys: ['history'] } })); await tick();
        assert.ok(calls > before);
        await store.removeSong('1'); assert.equal(store.getSnapshot().total, 3); assert.equal(store.getSnapshot().songs.length, 1); unsubscribe();
    });
    await check('nonready_counts_are_null_and_navigation_scope_is_explicit', () => {
        for (const status of ['loading', 'error', 'unavailable', 'not_authenticated']) assert.equal(collectionState(status, 0).count, null);
        assert.equal(collectionState('ready', 0).count, 0);
        assert.equal(collectionState('ready', -1).status, 'error');
        assert.equal(profileCollectionEntry('downloads').initialTab, 'downloaded');
        assert.equal(profileCollectionEntry('cloud').scope, 'unattributed_shared_library');
    });
    const ledgerStorage = new Map();
    const port = { getItem: key => ledgerStorage.get(key) ?? null, setItem: (key, value) => ledgerStorage.set(key, value) };
    const ledger = createDownloadLedger(() => port, () => true);
    const blob = new Blob(['synthetic audio']);
    await check('readable_supported_empty_ledger_is_true_zero_unsupported_is_unavailable', () => {
        assert.equal(ledger.read(identity).count, 0);
        const unsupported = createDownloadLedger(() => port, () => false);
        assert.equal(unsupported.read(identity).status, 'unavailable'); assert.equal(unsupported.read(identity).count, null);
    });
    let record;
    await check('only_successful_writable_close_then_durable_commit_counts', async () => {
        const close = deferred(); const steps = [];
        const pending = saveConfirmedDownload(identity, song, 'fixture.mp3', blob, { createWritable: async () => ({ write: async () => steps.push('write'), close: () => { steps.push('close'); return close.promise; } }) }, () => true, ledger);
        await tick(); assert.equal(ledger.read(identity).count, 0);
        close.resolve(); record = await pending;
        assert.deepEqual(steps, ['write', 'close']); assert.equal(ledger.read(identity).count, 1);
        assert.equal(ledger.read(identity).records[0].recordId, record.recordId);
        assert.equal(record.songSnapshot.url, undefined);
    });
    await check('write_close_or_account_change_failure_never_records_completion', async () => {
        for (const failAt of ['write', 'close', 'switch']) {
            let current = true;
            await assert.rejects(saveConfirmedDownload(identity, song, 'bad.mp3', blob, { createWritable: async () => ({ write: async () => { if (failAt === 'write') throw new Error('disk failure'); if (failAt === 'switch') current = false; }, close: async () => { if (failAt === 'close') throw new Error('close failure'); }, abort: async () => {} }) }, () => current, ledger));
            assert.equal(ledger.read(identity).count, 1);
        }
    });
    await check('quota_failure_does_not_publish_counted_success', async () => {
        const quota = createDownloadLedger(() => ({ getItem: () => null, setItem: () => { throw new Error('quota'); } }), () => true);
        await assert.rejects(saveConfirmedDownload(identity, song, 'quota.mp3', blob, { createWritable: async () => ({ write: async () => {}, close: async () => {} }) }, () => true, quota), /quota/);
    });
    await check('ledger_is_account_backend_local_and_corruption_is_error_not_zero', () => {
        const other = { userId: 'B', backendIdentity: identity.backendIdentity, key: JSON.stringify([identity.backendIdentity, 'B']) };
        assert.equal(ledger.read(other).count, 0);
        ledgerStorage.set(downloadLedgerKey(other), '{corrupt'); assert.equal(ledger.read(other).status, 'error'); assert.equal(ledger.read(other).count, null);
        const blocked = createDownloadLedger(() => { throw new Error('denied'); }, () => true);
        assert.equal(blocked.read(identity).status, 'error');
        const otherBackend = { ...identity, backendIdentity: 'https://other.example/api', key: JSON.stringify(['https://other.example/api', 'A']) };
        assert.equal(ledger.read(otherBackend).count, 0);
    });
    await check('remove_clear_count_and_list_are_same_records_not_os_deletions', () => {
        ledger.remove(identity, record.recordId); assert.equal(ledger.read(identity).count, 0); assert.deepEqual(ledger.read(identity).records, []);
        ledger.commit(identity, record); ledger.clear(identity); assert.equal(ledger.read(identity).count, 0);
    });
    await check('legacy_queue_flags_are_not_migrated_and_private_urls_are_not_persisted', async () => {
        port.setItem('legacy-download-queue', JSON.stringify([{ status: 'completed' }]));
        assert.equal(ledger.read(identity).count, 0);
        const saved = await saveConfirmedDownload(identity, { ...song, url: 'https://private.invalid/audio?token=example', coverUrl: 'https://user:password@private.invalid/cover.png' }, 'safe.mp3', blob, { createWritable: async () => ({ write: async () => {}, close: async () => {} }) }, () => true, ledger);
        assert.equal(saved.songSnapshot.coverUrl, undefined); assert.equal(saved.songSnapshot.url, undefined);
        ledger.clear(identity);
    });
    await check('stale_401_cannot_log_out_new_token_and_failure_emits_no_success_event', async () => {
        localStorage.setItem(api.TOKEN_KEY, 'old-token'); const slow = deferred();
        globalThis.fetch = () => slow.promise;
        const old = api.apiClient.getCollectionSummary(); localStorage.setItem(api.TOKEN_KEY, 'new-token');
        slow.resolve(new Response(JSON.stringify({ code: 41001, data: null, message: 'expired' }), { status: 401 }));
        await assert.rejects(old, /stale response/); assert.equal(localStorage.getItem(api.TOKEN_KEY), 'new-token');
        let changes = 0; const listen = () => changes++;
        window.addEventListener(PROFILE_CHANGED, listen);
        globalThis.fetch = async () => new Response(JSON.stringify({ code: 50000, data: null, message: 'fail' }), { status: 500 });
        await assert.rejects(api.apiClient.toggleFavorite('1')); assert.equal(changes, 0); window.removeEventListener(PROFILE_CHANGED, listen);
        localStorage.removeItem(api.TOKEN_KEY);
    });

    assert.ok(process.env.PROFILE_TEST_PYTHON && process.env.PROFILE_TEST_SOURCE, 'Exact registered Python and isolated candidate source required');
    child = spawn(process.env.PROFILE_TEST_PYTHON, ['utils/__tests__/profileApiBridge.py'], { env: { ...process.env, ...JSON.parse(process.env.PROFILE_TEST_PYTHON_ENV) }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = ''; child.stderr.on('data', data => { stderr = (stderr + data).slice(-4000); });
    const exited = once(child, 'close');
    lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const read = async () => {
        let timer;
        const result = await Promise.race([lines.next(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Isolated WSGI timeout')), 20000); })]).finally(() => clearTimeout(timer));
        assert.equal(result.done, false, stderr); return JSON.parse(result.value);
    };
    const bootstrap = await read(); assert.equal(bootstrap.ready, true);
    globalThis.fetch = async (path, options = {}) => {
        assert.match(path, /^\/api\//);
        child.stdin.write(JSON.stringify({ path, method: options.method || 'GET', headers: Object.fromEntries(new Headers(options.headers)), body: options.body }) + '\n');
        const response = await read(); const body = JSON.parse(response.body);
        const observed = body.data?.collections ? { userId: body.data.userId, collections: body.data.collections } :
            body.data?.pagination ? { pageLength: body.data.list.length, pagination: body.data.pagination } :
            Array.isArray(body.data) ? { length: body.data.length, playlists: body.data.map(item => ({ id: item.id, name: item.name, coverSource: item.coverSource, coverUrl: item.coverUrl })) } :
            body.data?.user ? { userId: body.data.user.id } : null;
        requests.push({ path, method: options.method || 'GET', http_status: response.status, code: body.code, no_store: response.headers['Cache-Control']?.includes('no-store') ?? false, observed });
        return new Response(response.body, { status: response.status, headers: response.headers });
    };
    await check('actual_wsgi_client_me_summary_pagination_full_total_and_cover_compatibility', async () => {
        localStorage.setItem(api.TOKEN_KEY, bootstrap.tokens['account-a']);
        assert.equal((await api.apiClient.getMe()).user.id, 'account-a');
        const summary = validateCollectionSummary(await api.apiClient.getCollectionSummary(), 'account-a');
        assert.equal(summary.collections.favorites.count, 55);
        assert.equal(summary.collections.history.count, 3);
        assert.equal(summary.collections.cloud.count, null);
        assert.equal(summary.collections.cloud.reason, 'NO_ACCOUNT_CLOUD_OWNERSHIP');
        assert.equal(summary.collections.downloads.reason, 'CLIENT_CONFIRMED_SAVE_RECORDS_REQUIRED');
        const first = await api.apiClient.getFavorites(1, 50), second = await api.apiClient.getFavorites(2, 50);
        assert.equal(first.list.length, 50); assert.equal(second.list.length, 5); assert.equal(second.pagination.total, 55);
        assert.equal((await api.apiClient.getPlayHistory(1, 1)).pagination.total, 3);
        const playlists = await api.apiClient.getPlaylists(); assert.equal(playlists.length, summary.collections.playlists.count);
        assert.equal(playlists[0].coverSource, 'upload'); assert.equal(playlists[0].coverUrl, '/api/library/covers/fixture');
        assert.throws(() => validateCollectionSummary(summary, 'account-b'), /账号不匹配/);
    });
    await check('actual_success_mutations_emit_invalidation_and_refresh_server_totals', async () => {
        const changed = []; const listen = event => changed.push(...event.detail.keys);
        window.addEventListener(PROFILE_CHANGED, listen);
        await api.apiClient.toggleFavorite(bootstrap.songId); assert.equal((await api.apiClient.getCollectionSummary()).collections.favorites.count, 54);
        await api.apiClient.recordPlayback(bootstrap.songId, 30); assert.equal((await api.apiClient.getCollectionSummary()).collections.history.count, 3);
        await api.apiClient.updatePlaylist('a-only', 'Updated', '');
        assert.deepEqual(changed, ['favorites', 'history', 'playlists']); window.removeEventListener(PROFILE_CHANGED, listen);
    });
    await check('actual_account_b_empty_account_and_auth_failure_remain_distinct', async () => {
        localStorage.setItem(api.TOKEN_KEY, bootstrap.tokens['account-b']);
        assert.equal((await api.apiClient.getCollectionSummary()).collections.favorites.count, 1);
        assert.equal((await api.apiClient.getPlaylists())[0].id, 'b-only');
        localStorage.setItem(api.TOKEN_KEY, bootstrap.tokens['empty-account']);
        assert.equal((await api.apiClient.getCollectionSummary()).collections.favorites.count, 0);
        assert.equal((await api.apiClient.getFavorites()).pagination.total, 0);
        await assert.rejects(api.apiClient.getFavorites(1, 0), error => error.status === 400 && error.code === 40000);
        localStorage.removeItem(api.TOKEN_KEY);
        await assert.rejects(api.apiClient.getCollectionSummary(), error => error.status === 401 && error.code === 41001);
    });
    child.stdin.end(); const [exitCode] = await exited; assert.equal(exitCode, 0, stderr); child = null;
    const evidence = { passed: checks.length, checks, api_requests: requests, backend_candidate: process.env.PROFILE_TEST_REVISION || 'f7e05e7acb9f5c6407c63b5b30ad56f48a55bbb9', isolation: 'Synthetic memory SQLite, stdio Flask WSGI, fake writable/storage for unit checks, socket/DNS prohibited; no browser/listener/runtime DB/private storage', browser_started: false };
    if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(evidence, null, 2) + '\n');
    console.log(JSON.stringify({ passed: checks.length, actual_wsgi_requests: requests.length, browser_started: false }));
} finally {
    if (child) { child.stdin.end(); child.kill(); }
    await loader.close();
}
