import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { Server } from 'node:net';

// TypeScript loader only: no listener, browser, runtime database or storage I/O.
const originalListen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('listener forbidden in module test'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [];
const check = async (name, run) => { await run(); checks.push({ name, status: 'passed' }); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const forbiddenStorage = { getItem() { throw Error('anonymous storage read'); }, setItem() { throw Error('anonymous storage write'); }, removeItem() { throw Error('anonymous auth mutation'); } };
globalThis.localStorage = forbiddenStorage;
globalThis.window = { dispatchEvent() { throw Error('anonymous auth event'); } };
class AudioStub extends EventTarget {
    src = ''; paused = true; currentTime = 0; duration = 100; volume = 1; preload = ''; crossOrigin = null;
    playCalls = 0; loadCalls = 0; nextPlay;
    async play() {
        this.playCalls++;
        if (this.nextPlay) { const next = this.nextPlay; this.nextPlay = undefined; await next(); }
        this.paused = false; this.dispatchEvent(new Event('play'));
    }
    pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    removeAttribute(name) { if (name === 'src') this.src = ''; }
    load() { this.loadCalls++; this.currentTime = 0; }
}
try {
    const urls = await loader.ssrLoadModule('/utils/shareUrls.ts');
    const { createSongShareClient, SongShareError, shareErrorForStatus } = await loader.ssrLoadModule('/utils/shareClient.ts');
    const { createSharePlayback } = await loader.ssrLoadModule('/utils/sharePlayback.ts');
    const { createShareCreation } = await loader.ssrLoadModule('/utils/shareCreation.ts');
    const { TOKEN_KEY } = await loader.ssrLoadModule('/utils/apiClient.ts');
    const token = '.signed_share-token.credential';
    const config = urls.getShareLocation({ origin: 'https://music.example:8443', basePath: '/muse/' });
    const info = (patch = {}) => ({ shareId: 'a'.repeat(32), createdAt: 1000, expiresAt: 87400, sharer: { nickname: '真实昵称', avatarUrl: null }, song: { id: '277', title: 'Test', artist: 'Artist', duration: 100, coverUrl: `/api/shares/${token}/cover` }, ...patch });
    const ok = data => new Response(JSON.stringify({ code: 20000, data }), { status: 200 });
    const client = createSongShareClient(config);
    const playerFixture = (overrides = {}) => {
        const audio = new AudioStub();
        const timers = new Map(); let currentTime = 2000 * 1000, sequence = 0, gets = 0, probes = 0;
        const clock = { now: () => currentTime, setTimer(callback, ms) { timers.set(++sequence, { callback, ms }); return sequence; }, clearTimer(id) { timers.delete(id); } };
        const mock = { ...client, get: async () => { gets++; return info(); }, probe: async () => { probes++; }, ...overrides };
        const player = createSharePlayback(audio, token, mock, clock);
        return { audio, player, timers, setTime: value => { currentTime = value; }, get gets() { return gets; }, get probes() { return probes; } };
    };
    await check('full_URL_uses_current_origin_port_and_deployment_prefix', () => {
        assert.equal(urls.buildSharePageUrl(`share/${token}`, token, config), `https://music.example:8443/muse/share/${token}`);
        assert.equal(config.apiBase, 'https://music.example:8443/muse/api');
        assert.equal(urls.shareApiUrl(token, config, 'stream', '277'), `https://music.example:8443/muse/api/shares/${token}/stream?songId=277`);
    });
    await check('explicit_public_site_configuration_retains_its_scheme_host_port_prefix', () => {
        const location = urls.getShareLocation({ origin: 'http://127.0.0.1:4300', basePath: '/app', publicSiteUrl: 'https://songs.example:9443/listen' });
        assert.equal(urls.buildSharePageUrl(`share/${token}`, token, location), `https://songs.example:9443/listen/share/${token}`);
        assert.equal(location.apiBase, 'http://127.0.0.1:4300/app/api');
        assert.deepEqual(urls.parseShareRoute(`/listen/share/${token}`, location), { kind: 'share', token });
    });
    await check('relative_base_deep_link_and_asset_CDN_stay_on_actual_access_origin', () => {
        assert.equal(urls.getShareLocation({ origin: 'https://host.example', basePath: './', pathname: `/prefix/share/${token}` }).appBase, 'https://host.example/prefix/');
        assert.equal(urls.getShareLocation({ origin: 'https://host.example', basePath: 'https://cdn.example/app/' }).appBase, 'https://host.example/app/');
    });
    await check('configuration_credentials_queries_and_non_HTTP_schemes_are_rejected', () => {
        for (const publicSiteUrl of ['https://a:b@host.example/', 'javascript:alert(1)', 'https://host.example/?token=secret', 'https://host.example/#secret', '/relative']) {
            assert.throws(() => urls.getShareLocation({ origin: 'https://host.example', publicSiteUrl }));
        }
    });
    await check('only_exact_public_page_path_can_be_copied_never_relative_stream_or_login_token', () => {
        for (const path of ['/api/player/stream?id=277', '/share/' + token, 'https://other.example/share/' + token, 'share/' + token + '?token=login', '../share/' + token]) assert.throws(() => urls.buildSharePageUrl(path, token, config));
        for (const bad of [null, undefined, '', '.', '..', 'a/b', '%2f', 'x?token=login', 'a'.repeat(1025)]) assert.equal(urls.validShareToken(bad), false);
        assert.throws(() => urls.shareApiUrl('..', config));
    });
    await check('route_parser_classifies_deep_link_without_loading_private_app', () => {
        assert.deepEqual(urls.parseShareRoute(`/muse/share/${token}`, config), { kind: 'share', token });
        for (const path of ['/muse/share', '/muse/share/', '/muse/share/a/b', '/muse/share/%2F']) assert.deepEqual(urls.parseShareRoute(path, config), { kind: 'invalid_share' });
        for (const path of ['/muse/', '/muse/share-song/a', '/other/share/a']) assert.equal(urls.parseShareRoute(path, config), null);
    });
    await check('anonymous_metadata_omits_auth_cookies_storage_mutations_and_private_extra_fields', async () => {
        globalThis.fetch = async (url, options) => {
            assert.equal(url, `https://music.example:8443/muse/api/shares/${token}`);
            assert.equal(options.method, 'GET'); assert.equal(options.credentials, 'omit');
            assert.equal(options.cache, 'no-store'); assert.equal(options.referrerPolicy, 'no-referrer');
            assert.equal(options.redirect, 'error'); assert.equal(options.headers, undefined);
            return ok({ ...info(), loginToken: 'must-not-propagate', storage: 'private', song: { ...info().song, file_path: 'private' } });
        };
        const result = await client.get(token);
        assert.equal(result.sharer.nickname, '真实昵称'); assert.equal(result.song.coverUrl, `https://music.example:8443/muse/api/shares/${token}/cover`);
        assert.equal(result.loginToken, undefined); assert.equal(result.song.file_path, undefined);
    });
    await check('null_public_identity_and_artwork_are_not_fabricated', async () => {
        globalThis.fetch = async () => ok(info({ sharer: { nickname: null, avatarUrl: null }, song: { ...info().song, coverUrl: null } }));
        const result = await client.get(token);
        assert.equal(result.sharer.nickname, null); assert.equal(result.sharer.avatarUrl, null); assert.equal(result.song.coverUrl, null);
        assert.equal(urls.resolveShareArtwork('https://avatar.example/user.jpg', token, 'avatar', config), 'https://avatar.example/user.jpg');
        assert.throws(() => urls.resolveShareArtwork('https://avatar.example/u.jpg?secret=x', token, 'avatar', config));
        assert.throws(() => urls.resolveShareArtwork('/api/library/covers/x', token, 'cover', config));
    });
    await check('anonymous_errors_do_not_redirect_logout_or_create_replacement_grants', async () => {
        for (const [status, code, kind] of [[410, 41000, 'expired'], [403, 41003, 'invalid'], [404, 40400, 'not_found'], [404, 40401, 'unavailable'], [503, 50300, 'unavailable'], [401, 41001, 'unavailable']]) {
            globalThis.fetch = async () => new Response(JSON.stringify({ code, data: null }), { status });
            await assert.rejects(client.get(token), error => error.kind === kind && error.status === status);
        }
        globalThis.fetch = async () => { throw Error('synthetic network failure'); };
        await assert.rejects(client.get(token), error => error.kind === 'network');
        assert.equal(shareErrorForStatus(401, 41001).kind, 'authentication');
    });
    await check('malformed_metadata_fixed_duration_and_song_mismatch_rejected', async () => {
        for (const value of [null, {}, info({ expiresAt: 87401 }), info({ song: { ...info().song, duration: -1 } }), info({ song: { ...info().song, id: 277 } })]) {
            globalThis.fetch = async () => ok(value);
            await assert.rejects(client.get(token), error => error.kind === 'contract');
        }
        globalThis.fetch = async () => ok(info());
        await assert.rejects(client.get(token, undefined, '278'), error => error.kind === 'invalid');
        globalThis.fetch = async () => new Response('null', { status: 200 });
        await assert.rejects(client.get(token), error => error.kind === 'contract');
        globalThis.fetch = async () => ok(info({ song: { ...info().song, coverUrl: '/api/player/stream?id=277' } }));
        await assert.rejects(client.get(token), error => error.kind === 'contract');
    });
    await check('scoped_HEAD_probes_use_same_credential_song_assertion_and_no_authorization', async () => {
        globalThis.fetch = async (url, options) => {
            assert.equal(url, client.streamUrl(token, '277')); assert.equal(options.method, 'HEAD');
            assert.equal(options.credentials, 'omit'); assert.equal(options.headers, undefined);
            return new Response(null, { status: 410 });
        };
        await assert.rejects(client.probe(token, '277'), error => error.kind === 'expired');
    });
    await check('authenticated_create_posts_existing_bearer_but_URL_contains_only_share_credential', async () => {
        globalThis.localStorage = { ...forbiddenStorage, getItem: key => key === TOKEN_KEY ? 'synthetic-login-jwt' : null };
        globalThis.fetch = async (url, options) => {
            assert.equal(url, 'https://music.example:8443/muse/api/shares');
            assert.equal(options.method, 'POST'); assert.equal(options.headers.get('Authorization'), 'Bearer synthetic-login-jwt');
            assert.deepEqual(JSON.parse(options.body), { songId: '277' });
            return ok({ ...info(), shareToken: token, pagePath: `share/${token}` });
        };
        const result = await client.create('277');
        assert.equal(result.url, `https://music.example:8443/muse/share/${token}`); assert.equal(result.url.includes('jwt'), false);
        for (const bad of ['0', '-1', '1.5', 'x', '9223372036854775808']) await assert.rejects(client.create(bad));
        globalThis.localStorage = forbiddenStorage;
    });
    await check('playback_loads_one_scoped_song_and_reuses_progress_seek_volume_primitives', async () => {
        const f = playerFixture(); await f.player.load();
        assert.equal(f.gets, 1); assert.equal(f.audio.src, client.streamUrl(token, '277'));
        assert.equal(f.audio.crossOrigin, 'anonymous'); assert.equal(f.audio.playCalls, 1); assert.equal(f.player.getSnapshot().isPlaying, true);
        f.player.seek(35); assert.equal(f.player.getSnapshot().progress, 35);
        f.player.seek(Infinity); assert.equal(f.audio.currentTime, 35);
        f.player.seek(101); assert.equal(f.audio.currentTime, 100);
        f.player.setVolume(5); assert.equal(f.player.getSnapshot().volume, 1);
        f.player.setVolume(-1); assert.equal(f.player.getSnapshot().volume, 0);
        f.audio.dispatchEvent(new Event('waiting')); assert.equal(f.player.getSnapshot().isBuffering, true);
        f.audio.dispatchEvent(new Event('ended')); assert.equal(f.player.getSnapshot().ended, true); assert.equal(f.gets, 1);
        f.player.dispose(); assert.equal(f.audio.src, ''); assert.equal(f.timers.size, 0);
    });
    await check('autoplay_policy_rejection_remains_ready_and_normal_button_can_resume', async () => {
        const f = playerFixture();
        f.audio.nextPlay = async () => { throw new DOMException('gesture required', 'NotAllowedError'); };
        await f.player.load();
        assert.equal(f.player.getSnapshot().status, 'ready'); assert.equal(f.player.getSnapshot().autoplayBlocked, true);
        assert.equal(f.player.getSnapshot().error, null);
        await f.player.play(); assert.equal(f.player.getSnapshot().autoplayBlocked, false); assert.equal(f.player.getSnapshot().isPlaying, true);
        assert.equal(f.gets, 1); f.player.dispose();
    });
    await check('fixed_expiry_stops_audio_clears_public_data_and_blocks_play_seek_retry_requests', async () => {
        const f = playerFixture(); await f.player.load();
        assert.equal([...f.timers.values()][0].ms, (87400 - 2000) * 1000);
        f.setTime(87400 * 1000); [...f.timers.values()][0].callback();
        assert.equal(f.audio.src, ''); assert.equal(f.audio.paused, true); assert.equal(f.player.getSnapshot().error.kind, 'expired');
        assert.equal(f.player.getSnapshot().data, null);
        await f.player.play(); await f.player.load(); f.player.seek(50); f.audio.dispatchEvent(new Event('error')); await flush();
        assert.equal(f.gets, 1); assert.equal(f.probes, 0); assert.equal(f.audio.playCalls, 1); f.player.dispose();
    });
    await check('already_expired_metadata_never_assigns_or_plays_a_stream', async () => {
        const f = playerFixture(); f.setTime(87400 * 1000); await f.player.load();
        assert.equal(f.player.getSnapshot().error.kind, 'expired'); assert.equal(f.audio.src, ''); assert.equal(f.audio.playCalls, 0); f.player.dispose();
    });
    await check('server_terminal_error_blocks_further_requests_without_frontend_renewal', async () => {
        let calls = 0;
        const f = playerFixture({ get: async () => { calls++; throw new SongShareError('invalid', '分享无效', 403, 41003); } });
        await f.player.load(); await f.player.load(); await f.player.play();
        assert.equal(calls, 1); assert.equal(f.audio.src, ''); assert.equal(f.player.getSnapshot().error.kind, 'invalid'); f.player.dispose();
    });
    await check('native_media_failure_rechecks_server_and_stops_after_revoked_grant', async () => {
        let gets = 0;
        const f = playerFixture({ get: async () => { if (++gets === 1) return info(); throw new SongShareError('expired', '分享已失效', 410, 41000); } });
        await f.player.load(); f.audio.dispatchEvent(new Event('error')); await flush();
        [...f.timers.values()].find(t => t.ms === 1000).callback(); await flush();
        assert.equal(gets, 2); assert.equal(f.player.getSnapshot().error.kind, 'expired'); assert.equal(f.audio.src, '');
        await f.player.load(); assert.equal(gets, 2); f.player.dispose();
    });
    await check('transient_media_error_can_retry_same_grant_without_POST_or_private_fallback', async () => {
        const f = playerFixture(); await f.player.load(); f.audio.dispatchEvent(new Event('error')); await flush();
        assert.equal(f.player.getSnapshot().recovery, 'backoff'); assert.equal(f.audio.src, '');
        await f.player.load(false); assert.equal(f.player.getSnapshot().status, 'ready'); assert.equal(f.gets, 2); assert.equal(f.audio.playCalls, 1); f.player.dispose();
    });
    await check('late_metadata_cannot_overwrite_new_load_or_disposed_route', async () => {
        const first = deferred(), second = deferred(); let count = 0; const signals = [];
        const f = playerFixture({ get: (_token, signal) => { signals.push(signal); return ++count === 1 ? first.promise : second.promise; } });
        const a = f.player.load(), b = f.player.load(false);
        assert.equal(signals[0].aborted, true);
        second.resolve(info({ song: { ...info().song, title: 'Latest' } })); await b;
        first.resolve(info({ song: { ...info().song, title: 'Stale' } })); await a;
        assert.equal(f.player.getSnapshot().data.song.title, 'Latest');
        const late = deferred(); const g = playerFixture({ get: () => late.promise }); const loading = g.player.load();
        g.player.dispose(); late.resolve(info()); await loading;
        assert.equal(g.audio.src, ''); assert.equal(g.audio.playCalls, 0); assert.equal(g.timers.size, 0); f.player.dispose();
    });
    await check('dispose_aborts_recovery_GET_detaches_events_and_clears_media', async () => {
        const pending = deferred(); let signal;
        let gets = 0;
        const f = playerFixture({ get: (_token, s) => { if (++gets === 1) return Promise.resolve(info()); signal = s; return pending.promise; } });
        await f.player.load(); f.audio.dispatchEvent(new Event('error'));
        [...f.timers.values()].find(t => t.ms === 1000).callback(); await flush(); f.player.dispose();
        assert.equal(signal.aborted, true); pending.reject(new SongShareError('expired', '分享已失效')); await flush();
        const before = f.player.getSnapshot(); f.audio.dispatchEvent(new Event('playing')); assert.equal(f.player.getSnapshot(), before); assert.equal(f.audio.src, '');
    });
    await check('creation_only_on_action_deduplicates_double_click_and_reuses_original_expiry', async () => {
        const wait = deferred(); let calls = 0;
        const creator = createShareCreation('277', { ...client, create: () => { calls++; return wait.promise; } }, () => 2000000);
        assert.equal(calls, 0); const a = creator.create(), b = creator.create(); assert.equal(a, b); await flush(); assert.equal(calls, 1);
        const result = { data: { ...info(), shareToken: token, pagePath: `share/${token}` }, url: urls.buildSharePageUrl(`share/${token}`, token, config) };
        wait.resolve(result); assert.equal(await a, result); assert.equal(await creator.create(), result); assert.equal(calls, 1);
        assert.equal(creator.getSnapshot().result.data.expiresAt, 87400);
    });
    await check('expired_cached_creation_is_visible_and_never_automatically_renewed', async () => {
        let calls = 0, now = 2000000;
        const result = { data: { ...info(), shareToken: token, pagePath: `share/${token}` }, url: urls.buildSharePageUrl(`share/${token}`, token, config) };
        const creator = createShareCreation('277', { ...client, create: async () => { calls++; return result; } }, () => now);
        assert.equal(await creator.create(), result); now = 87400 * 1000;
        assert.equal(await creator.create(), null); assert.equal(creator.getSnapshot().error.kind, 'expired');
        assert.equal(await creator.create(), null); assert.equal(calls, 1);
    });
    await check('cancelled_creation_does_not_repopulate_closed_or_changed_song_dialog', async () => {
        const wait = deferred(); let signal;
        const creator = createShareCreation('277', { ...client, create: (_id, s) => { signal = s; return wait.promise; } });
        const pending = creator.create(); await flush(); creator.cancel(); assert.equal(signal.aborted, true);
        wait.resolve({ data: info(), url: 'ignored' }); assert.equal(await pending, null);
        assert.equal(creator.getSnapshot().status, 'idle'); assert.equal(creator.getSnapshot().result, null);
    });
    await check('creation_failure_is_visible_and_explicit_retry_can_create_again', async () => {
        let calls = 0;
        const creator = createShareCreation('277', { ...client, create: async () => { calls++; throw new SongShareError('network', '暂时无法连接'); } });
        assert.equal(await creator.create(), null); assert.equal(creator.getSnapshot().status, 'error'); assert.equal(creator.getSnapshot().error.kind, 'network');
        await creator.create(); assert.equal(calls, 1);
        await creator.retry(); assert.equal(calls, 2);
    });
    const result = { suite: 'song_share_core', browser_started: false, listener_started: false, socket_listen_forbidden: true, passed: checks.length, checks };
    if (process.env.SHARE_TEST_REPORT) await writeFile(process.env.SHARE_TEST_REPORT, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
} finally { await loader.close(); Server.prototype.listen = originalListen; }
