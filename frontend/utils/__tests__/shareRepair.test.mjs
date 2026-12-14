import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { Server } from 'node:net';
import { createServer } from 'vite';
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('listener forbidden'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [], check = async (name, run) => { await run(); checks.push({ name, status: 'passed' }); };
const defer = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const flush = async () => { for (let n = 0; n < 12; n++) await Promise.resolve(); };
globalThis.localStorage = { getItem() { throw Error('no account storage allowed in public client'); } };
globalThis.window = { dispatchEvent() { throw Error('no anonymous auth event'); } };
try {
    const { createShareCreation } = await loader.ssrLoadModule('/utils/shareCreation.ts');
    const { createSongShareClient, SongShareError, toSongShareError } = await loader.ssrLoadModule('/utils/shareClient.ts');
    const { ApiError } = await loader.ssrLoadModule('/utils/apiErrors.ts');
    const { getShareLocation } = await loader.ssrLoadModule('/utils/shareUrls.ts');
    const { createSharePlayback } = await loader.ssrLoadModule('/utils/sharePlayback.ts');
    const config = getShareLocation({ origin: 'https://fixture.example:9443', basePath: '/music/' });
    const client = createSongShareClient(config);
    const token = 'fixture.signed';
    const info = { shareId: 'a'.repeat(32), createdAt: 100, expiresAt: 86500, song: { id: '1', title: 'Fixture', artist: '', duration: 0, coverUrl: null }, sharer: { nickname: 'Creator', avatarUrl: null } };
    const result = { data: { ...info, shareToken: token, pagePath: `share/${token}` }, url: `https://fixture.example:9443/music/share/${token}` };
    await check('open_immediately_exposes_creating_and_deduplicates_concurrent_ensure', async () => {
        let calls = 0; const wait = defer();
        const controller = createShareCreation('1', { ...client, create: async () => { ++calls; return wait.promise; } }, () => 200000);
        const close = controller.activate(); assert.equal(controller.getSnapshot().status, 'creating');
        const a = controller.create(); assert.equal(a, controller.create());
        await flush(); assert.equal(calls, 1); wait.resolve(result); await a;
        assert.equal(controller.getSnapshot().status, 'ready'); close(); await flush();
    });
    await check('StrictMode_setup_cleanup_setup_issues_one_POST_and_reuses_result', async () => {
        let calls = 0;
        const controller = createShareCreation('1', { ...client, create: async () => { ++calls; return result; } }, () => 200000);
        const firstClose = controller.activate(); firstClose();
        const close = controller.activate(); await controller.create();
        assert.equal(calls, 1); assert.equal(controller.getReadyResult(), result);
        close(); await flush(); assert.equal(controller.getSnapshot().result, null);
    });
    await check('copy_does_not_create_in_idle_loading_or_error_and_reuses_ready_URL', async () => {
        let calls = 0, writes = 0; const wait = defer();
        const controller = createShareCreation('1', { ...client, create: () => { ++calls; return wait.promise; } }, () => 200000);
        const write = async url => { assert.equal(url, result.url); ++writes; };
        assert.equal(await controller.copy(write), 'unchanged'); assert.equal(calls, 0);
        const loading = controller.create(); assert.equal(await controller.copy(write), 'unchanged');
        wait.resolve(result); await loading;
        for (let n = 0; n < 4; n++) assert.equal(await controller.copy(write), 'copied');
        assert.equal(calls, 1); assert.equal(writes, 4);
        assert.equal(await controller.copy(async () => { throw Error('clipboard denied'); }), 'copy_failed');
        assert.equal(controller.getSnapshot().status, 'ready'); assert.equal(calls, 1);
    });
    await check('failure_stays_visible_effect_and_copy_never_retry_explicit_retry_deduplicates', async () => {
        let calls = 0;
        const controller = createShareCreation('1', { ...client, create: async () => { if (++calls === 1) throw new SongShareError('network', '暂时无法连接'); return result; } }, () => 200000);
        const close = controller.activate(); await controller.create();
        assert.equal(controller.getSnapshot().error.kind, 'network');
        const secondClose = controller.activate();
        await controller.copy(async () => assert.fail('not ready')); await controller.create(); assert.equal(calls, 1);
        const retry = controller.retry(); await controller.retry(); await retry;
        assert.equal(calls, 2); assert.equal(controller.getSnapshot().status, 'ready');
        secondClose(); close(); await flush();
    });
    await check('close_before_scheduled_creation_does_not_POST', async () => {
        let calls = 0;
        const controller = createShareCreation('1', { ...client, create: async () => { ++calls; return result; } });
        controller.activate()(); await flush(); assert.equal(calls, 0); assert.equal(controller.getSnapshot().result, null);
    });
    await check('close_aborts_pending_request_and_ignores_late_server_commit_response', async () => {
        const wait = defer(); let signal;
        const controller = createShareCreation('1', { ...client, create: (_id, s) => { signal = s; return wait.promise; } }, () => 200000);
        const close = controller.activate(); const pending = controller.create(); await flush();
        close(); await flush(); assert.equal(signal.aborted, true);
        wait.resolve(result); await pending; assert.equal(controller.getSnapshot().result, null);
    });
    await check('account_or_backend_change_suppresses_response_copy_and_retry', async () => {
        let current = true, calls = 0; const wait = defer();
        const controller = createShareCreation('1', { ...client, create: () => { ++calls; return wait.promise; } }, () => 200000, () => current);
        const pending = controller.create(); await flush(); current = false;
        wait.resolve(result); assert.equal(await pending, null);
        assert.equal(await controller.copy(async () => assert.fail()), 'unchanged');
        assert.equal(await controller.retry(), null); assert.equal(await controller.create(), null); assert.equal(calls, 1);
    });
    await check('switch_song_discards_old_result_and_only_new_controller_can_copy', async () => {
        const oldWait = defer();
        const old = createShareCreation('1', { ...client, create: () => oldWait.promise }, () => 200000);
        const pending = old.create(); await flush(); old.cancel();
        const nextResult = { ...result, data: { ...result.data, song: { ...info.song, id: '2' } }, url: result.url + '2' };
        const next = createShareCreation('2', { ...client, create: async () => nextResult }, () => 200000);
        await next.create(); oldWait.resolve(result); await pending;
        assert.equal(old.getSnapshot().result, null); assert.equal(next.getReadyResult(), nextResult);
    });
    await check('expiry_is_terminal_copy_and_retry_never_create_replacement', async () => {
        let now = 200000, calls = 0;
        const controller = createShareCreation('1', { ...client, create: async () => { ++calls; return result; } }, () => now);
        await controller.create(); now = info.expiresAt * 1000;
        assert.equal(await controller.copy(async () => assert.fail()), 'unchanged');
        assert.equal(controller.getSnapshot().error.kind, 'expired');
        await controller.retry(); await controller.create(); assert.equal(calls, 1);
    });
    await check('transport_contract_configuration_and_initialization_errors_are_distinct', async () => {
        assert.equal(toSongShareError(new TypeError('Illegal invocation')).kind, 'initialization');
        assert.equal(toSongShareError(new ApiError('offline', 0, undefined, 'transport')).kind, 'network');
        assert.equal(toSongShareError(new ApiError('HTML', 200, undefined, 'contract')).kind, 'contract');
        globalThis.fetch = async () => { throw TypeError('offline'); };
        await assert.rejects(client.get(token), error => error.kind === 'network');
        const invalidConfig = createSongShareClient({ ...config, apiBase: 'invalid://[' });
        await assert.rejects(invalidConfig.get(token), error => error.kind === 'configuration');
        for (const body of ['<html>fallback</html>', 'null', JSON.stringify({ code: 20000, data: null }), JSON.stringify({ code: 20000, data: { ...info, expiresAt: 999 } })]) {
            globalThis.fetch = async () => new Response(body, { status: 200 });
            await assert.rejects(client.get(token), error => error.kind === 'contract');
        }
    });
    await check('actual_recorded_200_wire_bodies_replay_through_production_parser', async () => {
        assert.ok(process.env.SHARE_REPAIR_INPUT);
        const handoff = JSON.parse(await readFile(process.env.SHARE_REPAIR_INPUT, 'utf8'));
        const records = handoff.actual_wsgi_evidence.records.filter(row => row.label.startsWith('anonymous_read_') && row.status === 200);
        assert.ok(records.length >= 2);
        for (const record of records) {
            const credential = record.request.path.split('/api/shares/')[1].split('?')[0];
            globalThis.fetch = async () => new Response(record.wire_json_text, { status: 200 });
            const data = await client.get(credential);
            assert.equal(data.sharer.nickname, record.response.data.sharer.nickname);
            assert.equal(data.song.id, record.response.data.song.id);
            assert.equal(data.expiresAt, record.response.data.expiresAt);
        }
    });
    await check('creation_requires_real_envelope_and_transport_is_classified_at_fetch_boundary', async () => {
        globalThis.localStorage = { getItem: () => 'synthetic-test-login' };
        try {
            for (const body of [result.data, { code: '20000', data: result.data }, { code: 200, data: result.data }]) {
                globalThis.fetch = async () => new Response(JSON.stringify(body), { status: 200 });
                await assert.rejects(client.create('1'), error => error.kind === 'contract');
            }
            globalThis.fetch = async () => { throw TypeError('fetch failed'); };
            await assert.rejects(client.create('1'), error => error.kind === 'network');
            globalThis.fetch = async () => new Response(JSON.stringify({ code: 20000, data: result.data }), { status: 200 });
            assert.equal((await client.create('1')).url, result.url);
        } finally { globalThis.localStorage = { getItem() { throw Error('public must not read storage'); } }; }
    });
    await check('audio_src_setup_exception_is_initialization_not_network', async () => {
        const audio = new EventTarget(); Object.assign(audio, { volume: 1, paused: true, load() {}, removeAttribute() {}, pause() {} });
        Object.defineProperty(audio, 'src', { set() { throw TypeError('host src setup'); } });
        const timers = new Map(), clock = { now: () => 200000, setTimer(cb) { timers.set(1, cb); return 1; }, clearTimer(id) { timers.delete(id); } };
        const player = createSharePlayback(audio, token, { ...client, get: async () => info }, clock);
        await player.load(false); assert.equal(player.getSnapshot().error.kind, 'initialization');
        player.dispose(); assert.equal(timers.size, 0);
    });
    const resultReport = { suite: 'share_repair_lifecycle_and_parser', passed: checks.length, checks, browser_started: false, listener_started: false };
    if (process.env.SHARE_REPAIR_REPORT) await writeFile(process.env.SHARE_REPAIR_REPORT, JSON.stringify(resultReport, null, 2));
    console.log(JSON.stringify(resultReport));
} finally { await loader.close(); Server.prototype.listen = listen; }
