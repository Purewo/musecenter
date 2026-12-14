import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { Server } from 'node:net';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Inspected non-browser integration: Python Flask test_client over stdio only.
// Use a registered Python environment and a git-exported backend candidate.
assert.ok(process.env.SHARE_PYTHON && process.env.SHARE_PY_ENV && process.env.SHARE_BACKEND_SOURCE);
const child = spawn(process.env.SHARE_PYTHON, [fileURLToPath(new URL('./share_api_fixture.py', import.meta.url))], {
    env: { ...process.env, ...JSON.parse(process.env.SHARE_PY_ENV) }, stdio: ['pipe', 'pipe', 'pipe'],
});
let stderr = '';
child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-12000); });
const lines = createInterface({ input: child.stdout });
const pending = [];
let readyResolve, readyReject;
const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
lines.on('line', line => {
    try { const value = JSON.parse(line); if (value.ready) readyResolve(value); else pending.shift()?.resolve(value); }
    catch (error) { readyReject(error); }
});
const exited = new Promise(resolve => child.once('exit', code => {
    const error = new Error(`isolated fixture exit ${code}: ${stderr}`);
    readyReject(error); pending.splice(0).forEach(item => item.reject(error)); resolve(code);
}));
const exchange = item => new Promise((resolve, reject) => { pending.push({ resolve, reject }); child.stdin.write(JSON.stringify(item) + '\n'); });
const originalListen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('listener forbidden in client integration'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [];
const check = async (name, run) => { await run(); checks.push({ name, status: 'passed' }); };
const watchdog = setTimeout(() => { child.kill(); }, 45000);
try {
    const fixture = await ready;
    const { createSongShareClient } = await loader.ssrLoadModule('/utils/shareClient.ts');
    const { createShareCreation } = await loader.ssrLoadModule('/utils/shareCreation.ts');
    const { createSharePlayback } = await loader.ssrLoadModule('/utils/sharePlayback.ts');
    const { PublicShareView } = await loader.ssrLoadModule('/components/share/PublicShareView.tsx');
    const renderState = state => renderToStaticMarkup(React.createElement(PublicShareView, {
        state, audioRef: { current: null }, onPlay() {}, onPause() {}, onSeek() {}, onVolume() {}, onRetry() {},
    }));
    const { getShareLocation, parseShareRoute } = await loader.ssrLoadModule('/utils/shareUrls.ts');
    const { TOKEN_KEY } = await loader.ssrLoadModule('/utils/apiClient.ts');
    let authenticated = true;
    globalThis.localStorage = { getItem(key) { assert.ok(authenticated, 'anonymous must not read storage'); assert.equal(key, TOKEN_KEY); return fixture.login; } };
    globalThis.window = { dispatchEvent() { assert.fail('anonymous share must not dispatch auth events'); } };
    const requests = [];
    globalThis.fetch = async (input, options = {}) => {
        const url = new URL(input);
        assert.equal(url.origin, 'https://frontend.example:9443');
        assert.ok(url.pathname.startsWith('/prefix/api/shares'));
        const headers = Object.fromEntries(new Headers(options.headers));
        if (!authenticated) { assert.equal(headers.authorization, undefined); assert.equal(options.credentials, 'omit'); }
        const reply = await exchange({ path: url.pathname.slice('/prefix'.length) + url.search, method: options.method ?? 'GET', headers, body: options.body });
        const bytes = Buffer.from(reply.body, 'base64');
        let json; try { json = JSON.parse(bytes); } catch { /* HEAD/media are binary */ }
        requests.push({ method: options.method ?? 'GET', status: reply.status,
            ...(json ? { business_code: json.code, public_data: json.code === 20000 ? {
                shareId: json.data.shareId, createdAt: json.data.createdAt, expiresAt: json.data.expiresAt,
                song: json.data.song, sharer: json.data.sharer,
            } : null } : {}) });
        return new Response((options.method === 'HEAD' || [204, 304].includes(reply.status)) ? null : Buffer.from(reply.body, 'base64'), { status: reply.status, headers: reply.headers });
    };
    const config = getShareLocation({ origin: 'https://frontend.example:9443', basePath: '/prefix/' });
    const client = createSongShareClient(config);
    let created, token;
    const creator = createShareCreation(fixture.songId, client, () => fixture.epoch * 1000);
    let release;
    await check('real_authenticated_POST_and_full_page_URL_match_backend_pagePath', async () => {
        release = creator.activate(); // Same open lifecycle used by the production hook.
        const pending = creator.create(); assert.equal(pending, creator.create());
        created = await pending;
        token = created.data.shareToken;
        assert.equal(created.url, `https://frontend.example:9443/prefix/share/${token}`);
        assert.equal(created.data.expiresAt - created.data.createdAt, 86400);
        assert.deepEqual(parseShareRoute(new URL(created.url).pathname, config), { kind: 'share', token });
    });
    await check('real_open_creates_once_and_repeated_copy_keeps_same_URL_expiry_and_grant', async () => {
        const copied = [];
        for (let n = 0; n < 4; n++) assert.equal(await creator.copy(async url => copied.push(url)), 'copied');
        assert.deepEqual(copied, Array(4).fill(created.url));
        assert.equal(requests.filter(item => item.method === 'POST').length, 1);
        assert.equal(creator.getSnapshot().result.data.expiresAt, created.data.expiresAt);
    });
    authenticated = false;
    await check('real_anonymous_metadata_and_refresh_keep_identity_song_and_expiry', async () => {
        const first = await client.get(token), second = await client.get(token);
        assert.equal(first.sharer.nickname, '真实测试昵称'); assert.equal(first.song.title, '春日来信');
        assert.equal(first.song.artist, '测试歌手'); assert.equal(first.song.id, fixture.songId);
        assert.equal(second.expiresAt, created.data.expiresAt); assert.equal(second.createdAt, created.data.createdAt);
        assert.equal(first.song.coverUrl, `https://frontend.example:9443/prefix/api/shares/${token}/cover`);
        assert.equal(first.sharer.avatarUrl, `https://frontend.example:9443/prefix/api/shares/${token}/avatar`);
    });
    await check('real_scoped_HEAD_media_and_byte_range_remain_anonymous', async () => {
        await client.probe(token, fixture.songId);
        const reply = await exchange({ path: `/api/shares/${token}/stream?songId=${fixture.songId}`, method: 'GET', headers: { Range: 'bytes=0-3' } });
        assert.equal(reply.status, 206); assert.equal(Buffer.from(reply.body, 'base64').toString(), 'RIFF');
        const headers = new Headers(reply.headers);
        assert.equal(headers.get('Cache-Control'), 'no-store'); assert.equal(headers.get('Referrer-Policy'), 'no-referrer');
        assert.equal(headers.get('Location'), null); assert.equal(headers.get('Set-Cookie'), null);
    });
    await check('real_scoped_cover_and_avatar_are_actual_image_bytes', async () => {
        for (const kind of ['cover', 'avatar']) {
            const reply = await exchange({ path: `/api/shares/${token}/${kind}`, method: 'GET' });
            assert.equal(reply.status, 200); assert.deepEqual([...Buffer.from(reply.body, 'base64').subarray(0, 4)], [137, 80, 78, 71]);
        }
    });
    await check('real_200_detail_initializes_production_player_and_policy_rejection_stays_ready', async () => {
        class NativeAudioDouble extends EventTarget {
            src = ''; paused = true; currentTime = 0; duration = NaN; volume = 1; blocked = true;
            load() {} removeAttribute() { this.src = ''; }
            pause() { this.paused = true; }
            async play() {
                if (this.blocked) throw new DOMException('fixture normal policy', 'NotAllowedError');
                const response = await fetch(this.src, { method: 'GET', credentials: 'omit', headers: { Range: 'bytes=0-3' } });
                assert.equal(response.status, 206); assert.equal(Buffer.from(await response.arrayBuffer()).toString(), 'RIFF');
                this.paused = false; this.dispatchEvent(new Event('playing'));
            }
        }
        const audio = new NativeAudioDouble(), player = createSharePlayback(audio, token, client);
        try {
            await player.load();
            assert.equal(player.getSnapshot().status, 'ready'); assert.equal(player.getSnapshot().error, null);
            assert.equal(player.getSnapshot().autoplayBlocked, true);
            assert.equal(player.getSnapshot().data.sharer.nickname, '真实测试昵称');
            const html = renderState(player.getSnapshot());
            for (const text of ['真实测试昵称', '春日来信', '测试歌手', 'aria-label="播放"']) assert.ok(html.includes(text));
            assert.ok(!/暂时无法连接|role="alert"|无需登录|24\s*小时/.test(html));
            assert.equal(audio.src, client.streamUrl(token, fixture.songId));
            audio.blocked = false; await player.play();
            assert.equal(player.getSnapshot().isPlaying, true); assert.equal(player.getSnapshot().autoplayBlocked, false);
            assert.equal(requests.filter(item => item.method === 'POST').length, 1);
        } finally { player.dispose(); }
        assert.equal(audio.src, '');
    });
    await check('real_null_artwork_zero_duration_and_missing_optional_assets_do_not_fail_page', async () => {
        await exchange({ control: 'no_art_zero_duration' });
        const audio = new EventTarget();
        Object.assign(audio, { src: '', volume: 1, paused: true, load() {}, removeAttribute() { this.src = ''; }, pause() {} });
        const player = createSharePlayback(audio, token, client);
        try {
            await player.load(false);
            const state = player.getSnapshot();
            assert.equal(state.status, 'ready'); assert.equal(state.error, null);
            assert.equal(state.data.song.duration, 0); assert.equal(state.data.song.coverUrl, null);
            assert.equal(state.data.sharer.avatarUrl, null);
            const html = renderState(state);
            assert.ok(html.includes('春日来信')); assert.ok(html.includes('aria-label="播放"'));
            assert.ok(!/暂时无法连接|role="alert"/.test(html));
            for (const kind of ['cover', 'avatar']) {
                const image = await exchange({ path: `/api/shares/${token}/${kind}`, method: 'GET' });
                assert.equal(image.status, 404); assert.equal(player.getSnapshot().status, 'ready');
            }
        } finally { player.dispose(); }
    });
    await check('real_tampered_credential_and_cross_song_assertion_rejected', async () => {
        await assert.rejects(client.get(token + 'tampered'), error => error.kind === 'invalid' && error.status === 403);
        await assert.rejects(client.probe(token, String(BigInt(fixture.songId) + 1n)), error => error.kind === 'invalid' && error.status === 403);
    });
    await check('real_exact_server_expiry_rejects_metadata_HEAD_and_new_ranges', async () => {
        await exchange({ control: 'epoch', value: created.data.expiresAt });
        await assert.rejects(client.get(token), error => error.kind === 'expired' && error.status === 410);
        await assert.rejects(client.probe(token, fixture.songId), error => error.kind === 'expired' && error.status === 410);
        const range = await exchange({ path: `/api/shares/${token}/stream`, method: 'GET', headers: { Range: 'bytes=4-' } }); assert.equal(range.status, 410);
    });
    await check('real_GET_HEAD_and_failed_seek_never_renew_or_create_another_grant', async () => {
        const rows = await exchange({ control: 'rows' });
        assert.equal(rows.count, 1); assert.deepEqual(rows.times, [[created.data.createdAt, created.data.expiresAt]]);
        assert.equal(requests.filter(item => item.method === 'POST').length, 1);
    });
    release(); await Promise.resolve();
    const result = { suite: 'song_share_actual_backend_client', backend_revision: process.env.SHARE_BACKEND_REVISION ?? '7393e7f81ef994d577d7d378b7e9b43259b584d8',
        transport: 'Node client -> stdio adapter -> Flask WSGI test_client; no network listener', synthetic_only: true,
        browser_started: false, native_audio_double: true, default_production_clock: true,
        sockets_and_DNS_forbidden: true, socket_listen_forbidden: true, passed: checks.length, requests, checks };
    if (process.env.SHARE_INTEGRATION_REPORT) await writeFile(process.env.SHARE_INTEGRATION_REPORT, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
} finally {
    clearTimeout(watchdog); child.stdin.end(JSON.stringify({ control: 'close' }) + '\n'); await exited; await loader.close(); Server.prototype.listen = originalListen;
}
