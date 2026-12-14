import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { Server } from 'node:net';
import { createServer } from 'vite';

// Static React rendering, direct callbacks and a stubbed entry-module unit test.
// Never create a browser, DOM engine, network listener or private-data request.
const originalListen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('listener forbidden'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
globalThis.location = { origin: 'https://fixture.example:8443', pathname: '/' };
globalThis.localStorage = { getItem: () => null };
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.fetch = () => { throw Error('network forbidden in UI unit test'); };
const checks = [];
const check = async (name, run) => { await run(); checks.push({ name, status: 'passed' }); };
try {
    const { PublicShareView, shareTime } = await loader.ssrLoadModule('/components/share/PublicShareView.tsx');
    const { ShareModal } = await loader.ssrLoadModule('/components/ShareModal.tsx');
    const { copyReadyShare } = await loader.ssrLoadModule('/components/share/shareDialogActions.ts');
    const { SongShareError } = await loader.ssrLoadModule('/utils/shareClient.ts');
    const { getShareLocation, parseShareRoute } = await loader.ssrLoadModule('/utils/shareUrls.ts');
    const { initialSharePlaybackState } = await loader.ssrLoadModule('/utils/sharePlayback.ts');
    const data = { shareId: 'a'.repeat(32), createdAt: 1800000000, expiresAt: 1800086400, song: { id: '277', title: '真实曲名', artist: '真实歌手', duration: 125, coverUrl: 'https://fixture.example/api/shares/fixture/cover' }, sharer: { nickname: '真实公开昵称', avatarUrl: null } };
    const state = { ...initialSharePlaybackState('fixture'), status: 'ready', data, duration: 125, currentTime: 30 };
    const actions = [], props = { state, audioRef: { current: null }, onPlay: () => actions.push('play'), onPause: () => actions.push('pause'), onSeek: x => actions.push(['seek', x]), onVolume: x => actions.push(['volume', x]), onRetry: () => actions.push('retry') };
    const markup = p => renderToStaticMarkup(React.createElement(PublicShareView, p));
    await check('controlled_lyrics_and_vinyl_keep_playback_available_on_lyric_failure', () => {
        for (const lyric of [
            { status: 'loading', format: 'none', text: '', lines: [], activeLineIndex: -1 },
            { status: 'empty', format: 'none', text: '', lines: [], activeLineIndex: -1 },
            { status: 'error', format: 'none', text: '', lines: [], activeLineIndex: -1, error: new SongShareError('network', '失败') },
            { status: 'ready', format: 'text', text: '真实纯文本歌词', lines: [], activeLineIndex: -1 },
            { status: 'ready', format: 'lrc', text: '', lines: [{ time: 30, text: '真实同步行' }], activeLineIndex: 0 },
        ]) {
            const html = markup({ ...props, lyrics: lyric, onRetryLyrics() {} });
            assert.match(html, /aria-label="播放"/);
            assert.match(html, /aria-label="歌词滚动区域"/);
            assert.match(html, /animation-play-state:paused/);
            if (lyric.format === 'lrc') assert.match(html, /aria-current="true"/);
            if (lyric.format === 'text') assert.match(html, /真实纯文本歌词/);
        }
        // Static rendering does not run the original100ms entrance effect.
        assert.match(markup({ ...props, state: { ...state, isPlaying: true } }), /animation-play-state:paused/);
        assert.match(markup({ ...props, state: { ...state, isPlaying: true, isBuffering: true } }), /animation-play-state:paused/);
    });
    const elements = node => node && typeof node === 'object' && 'props' in node ? [node, ...React.Children.toArray(node.props.children).flatMap(elements)] : [];
    await check('real_public_fields_minimal_copy_and_neutral_missing_sharer', () => {
        const html = markup(props);
        for (const text of ['真实曲名', '真实歌手', '真实公开昵称']) assert.ok(html.includes(text));
        assert.ok(!/无需登录|24\s*小时|点击播放即可|功能介绍|下载链接/.test(html));
        assert.match(html, /referrerPolicy="no-referrer"/i);
        const missing = markup({ ...props, state: { ...state, data: { ...data, sharer: { nickname: null, avatarUrl: null }, song: { ...data.song, coverUrl: null } } } });
        assert.ok(!missing.includes('真实公开昵称')); assert.match(missing, /分享人头像/);
    });
    await check('native_audio_is_always_present_without_src_or_autoplay', () => {
        for (const value of [state, initialSharePlaybackState('fixture'), { ...state, status: 'loading' }, { ...state, status: 'error', error: new SongShareError('expired', '分享已失效') }]) {
            const audio = elements(PublicShareView({ ...props, state: value })).find(x => x.type === 'audio');
            assert.ok(audio); assert.equal(audio.props.ref, props.audioRef); assert.equal(audio.props.src, undefined); assert.equal(audio.props.autoPlay, undefined);
        }
    });
    await check('play_pause_seek_volume_callbacks_match_shared_player_units', () => {
        const nodes = elements(PublicShareView(props));
        nodes.find(x => x.props['aria-label'] === '播放').props.onClick();
        nodes.find(x => x.props['aria-label'] === '播放进度').props.onChange({ target: { value: '42.5' } });
        nodes.find(x => x.props['aria-label'] === '音量').props.onChange({ target: { value: '0.25' } });
        elements(PublicShareView({ ...props, state: { ...state, isPlaying: true } })).find(x => x.props['aria-label'] === '暂停').props.onClick();
        assert.deepEqual(actions, ['play', ['seek', 42.5], ['volume', 0.25], 'pause']);
        assert.equal(shareTime(125), '2:05'); assert.equal(shareTime(NaN), '0:00');
    });
    await check('autoplay_rejection_keeps_normal_play_button_without_explanation', () => {
        const html = markup({ ...props, state: { ...state, autoplayBlocked: true, isPlaying: false } });
        assert.match(html, /aria-label="播放"/); assert.ok(!/自动播放|浏览器限制|点击播放/.test(html));
    });
    await check('terminal_states_remove_song_controls_and_disallow_retry', () => {
        for (const kind of ['expired', 'invalid', 'not_found']) {
            const html = markup({ ...props, state: { ...state, status: 'error', error: new SongShareError(kind, '分享已失效') } });
            assert.ok(!html.includes('真实曲名')); assert.ok(!html.includes('重试')); assert.ok(!html.includes('aria-label="播放"'));
        }
        const html = markup({ ...props, state: { ...state, status: 'error', error: new SongShareError('network', '暂时无法连接') } });
        assert.match(html, /重试/); assert.ok(!html.includes('登录'));
    });
    await check('dialog_render_never_creates_and_uses_share_link_language', () => {
        const html = renderToStaticMarkup(React.createElement(ShareModal, { song: { ...data.song, song_id: '277' }, onClose() {} }));
        assert.match(html, /请先登录/); assert.match(html, /重试/); assert.match(html, /disabled/); assert.match(html, /aria-label="分享链接"/); assert.match(html, /role="dialog"/);
        assert.ok(!html.includes('复制下载链接')); assert.ok(!html.includes('/player/stream'));
    });
    await check('copy_uses_created_absolute_page_url_failure_retains_result_and_stale_response_never_copies', async () => {
        const result = { data, url: 'https://fixture.example:8443/music/share/fixture' }, copied = [];
        assert.equal(await copyReadyShare(async write => { await write(result.url); return 'copied'; }, async url => copied.push(url), () => true), 'copied');
        assert.deepEqual(copied, [result.url]);
        assert.equal(await copyReadyShare(async write => { try { await write(result.url); return 'copied'; } catch { return 'copy_failed'; } }, async () => { throw Error('denied'); }, () => true), 'copy_failed');
        assert.equal(result.url, copied[0]);
        assert.equal(await copyReadyShare(async () => assert.fail('stale controller'), async () => assert.fail('stale copy'), () => false), 'unchanged');
        assert.equal(await copyReadyShare(async () => 'unchanged', async () => assert.fail('failed creation copy'), () => true), 'unchanged');
    });
    const entry = await readFile('index.tsx', 'utf8');
    const compiled = ts.transpileModule(entry, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText;
    const runEntry = async (pathname, brokenConfig = false) => {
        const imports = [], renders = [];
        const config = getShareLocation({ origin: location.origin, basePath: '/music/', publicSiteUrl: 'https://public.example/listen/' });
        const modules = {
            react: React, 'react-dom/client': { createRoot: () => ({ render: node => renders.push(node) }) },
            './utils/shareClient': { getShareClientLocation: () => { if (brokenConfig) throw Error('bad config'); return config; } },
            './utils/shareUrls': { installShareReferrerPolicy() {}, parseShareRoute },
            './components/share/PublicShareView': { SharePageStatus: 'fixture-status' },
            './components/share/PublicSharePage': { PublicSharePage: 'fixture-public' }, './App': { default: 'fixture-private' },
        };
        vm.runInNewContext(compiled, { exports: {}, require: name => { imports.push(name); assert.ok(name in modules, name); return modules[name]; }, document: { getElementById: () => ({}) }, location: { pathname } });
        for (let n = 0; n < 8; n++) await Promise.resolve();
        return { imports, renders };
    };
    await check('direct_and_refreshed_public_routes_never_import_private_app', async () => {
        for (const path of ['/music/share/fixture', '/listen/share/fixture']) for (let n = 0; n < 2; n++) {
            const result = await runEntry(path); assert.ok(result.imports.includes('./components/share/PublicSharePage')); assert.ok(!result.imports.includes('./App')); assert.equal(result.renders.length, 1);
        }
    });
    await check('malformed_public_route_and_configuration_never_fall_into_login', async () => {
        for (const path of ['/music/share', '/music/share/a/b', '/music/share/%2F']) {
            const result = await runEntry(path); assert.ok(result.imports.includes('./components/share/PublicShareView')); assert.ok(!result.imports.includes('./App'));
        }
        assert.ok(!(await runEntry('/music/share/fixture', true)).imports.includes('./App'));
        assert.ok((await runEntry('/music/')).imports.includes('./App'));
    });
    await check('early_html_policy_and_public_module_boundary_source_audit', async () => {
        const html = await readFile('index.html', 'utf8');
        assert.ok(html.indexOf('name="referrer" content="no-referrer"') < html.indexOf('<script'));
        assert.ok(!/import App from|import.*PlayerProvider/.test(entry));
        for (const path of ['PublicSharePage.tsx', 'PublicShareView.tsx', 'ShareArtwork.tsx']) {
            const source = await readFile('components/share/' + path, 'utf8');
            assert.ok(!/accountSession|usePlayerContext|useLibrary|useDownloads|apiClient|无需登录|24小时有效|点击播放即可/.test(source));
        }
    });
    await check('recovery_spinner_keeps_pause_action_and_exhaustion_has_retry_without_spinner', () => {
        const recovering = { ...state, isPlaying: false, playIntent: true, isBuffering: true, recovery: 'backoff', recoveryAttempt: 1 };
        const nodes = elements(PublicShareView({ ...props, state: recovering }));
        const before = actions.length;
        nodes.find(x => x.props['aria-label'] === '暂停').props.onClick();
        assert.deepEqual(actions.slice(before), ['pause']); assert.ok(markup({ ...props, state: recovering }).includes('正在重试'));
        const failed = markup({ ...props, state: { ...recovering, status: 'error', isBuffering: false, recovery: 'failed', error: new SongShareError('playback', '播放中断') } });
        assert.ok(failed.includes('播放中断')); assert.ok(failed.includes('重试')); assert.ok(!failed.includes('animate-spin'));
        const terminal = markup({ ...props, state: { ...recovering, status: 'error', data: null, error: new SongShareError('expired', '分享已失效') } });
        assert.ok(!terminal.includes('>重试'));
    });
    await check('public_accents_match_main_blue_and_hidden_scrollbar_preserves_handlers', async () => {
        const view = await readFile('components/share/PublicShareView.tsx','utf8');
        const panel = await readFile('components/share/ShareLyricsPanel.tsx','utf8');
        const lyrics = await readFile('components/share/ShareLyrics.tsx','utf8');
        const artwork = await readFile('components/share/ShareArtwork.tsx','utf8');
        const mobile = await readFile('components/mobile/PublicShareMobile.css','utf8');
        for (const source of [view,panel,lyrics,artwork,mobile]) assert.ok(!/purple|violet|indigo|#(?:4f46e5|6366f1|7c3aed|8b5cf6)/i.test(source));
        assert.match(view, /bg-blue-600/); assert.match(view, /accent-blue-600/); assert.match(lyrics, /text-blue-600/);
        assert.match(panel, /scrollbar-width:none/); assert.match(panel, /webkit-scrollbar/);
        for (const keep of ['overflow-y-auto','tabIndex={0}','onWheel={browse}','onTouchMove={browse}','onKeyDown','onSeek={onSeek}','follow.current()']) assert.ok(panel.includes(keep), keep);
        const hook = await readFile('hooks/useSongSharePlayback.ts','utf8');
        assert.ok(hook.includes('player.load(true)')); assert.ok(hook.includes('[token, client]')); assert.ok(hook.includes('player.dispose()'));
    });
    const result = { passed: checks.length, checks, browser_started: false, listener_started: false, scope: 'Static React markup, direct callbacks, pure clipboard workflow and entry-module unit stubs; no DOM/browser acceptance, no HTTP or private data' };
    if (process.env.SHARE_UI_REPORT) await writeFile(process.env.SHARE_UI_REPORT, JSON.stringify(result, null, 2));
    console.log(JSON.stringify({ passed: checks.length, browser_started: false }));
} finally { await loader.close(); Server.prototype.listen = originalListen; }
