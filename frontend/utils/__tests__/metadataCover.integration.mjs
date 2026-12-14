import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { Server } from 'node:net';
import { createServer } from 'vite';

// Source audited: stdio WSGI, synthetic PNG and temporary SQLite only; no browser.
assert.ok(process.env.METADATA_PYTHON && process.env.METADATA_PY_ENV && process.env.METADATA_BACKEND_SOURCE);
const child = spawn(process.env.METADATA_PYTHON, [fileURLToPath(new URL('./metadataApiBridge.py', import.meta.url))], {
    env: { ...process.env, ...JSON.parse(process.env.METADATA_PY_ENV) }, stdio: ['pipe', 'pipe', 'pipe'],
});
let stderr = ''; child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-12000); });
const lines = createInterface({ input: child.stdout });
const queue = []; let readyResolve, readyReject;
const ready = new Promise((a, b) => { readyResolve = a; readyReject = b; });
lines.on('line', line => { try { const value = JSON.parse(line); if (value.ready) readyResolve(value); else queue.shift()?.resolve(value); } catch (error) { readyReject(error); } });
const exited = new Promise(resolve => child.once('exit', code => {
    const error = new Error(`Fixture exit ${code}: ${stderr}`); readyReject(error); queue.splice(0).forEach(item => item.reject(error)); resolve(code);
}));
const exchange = value => new Promise((resolve, reject) => { queue.push({ resolve, reject }); child.stdin.write(JSON.stringify(value) + '\n'); });
const originalListen = Server.prototype.listen; Server.prototype.listen = () => { throw Error('Listener forbidden'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const watchdog = setTimeout(() => child.kill(), 45000);
const checks = [], requests = [];
const check = async (name, run) => { await run(); checks.push({ name, status: 'passed' }); };
try {
    const fixture = await ready;
    const { apiClient, TOKEN_KEY, setBackendBaseUrl, mapApiSongToSong, resolveFileUrl } = await loader.ssrLoadModule('/utils/apiClient.ts');
    const { createSongMetadataEditor } = await loader.ssrLoadModule('/utils/songMetadataEditor.ts');
    const { songMetadataUpdates } = await loader.ssrLoadModule('/utils/songMetadataUpdates.ts');
    let login = fixture.tokens.admin;
    globalThis.localStorage = { getItem: key => key === TOKEN_KEY ? login : null, removeItem: () => { login = null; } };
    globalThis.window = new EventTarget();
    globalThis.createImageBitmap = async () => ({ width: 4, height: 4, close() {} }); // Server does the actual Pillow decode.
    setBackendBaseUrl('/prefix/api');
    let lastMetadataReply;
    globalThis.fetch = async (input, options = {}) => {
        assert.ok(input.startsWith('/prefix/api/library/')); assert.equal(/scan|storage|download|player/.test(input), false);
        const command = { path: input.slice('/prefix'.length), method: options.method || 'GET', headers: Object.fromEntries(new Headers(options.headers)) };
        if (options.body instanceof FormData) {
            command.multipart = [];
            for (const [name, value] of options.body) command.multipart.push(typeof value === 'string' ? { name, value } : { name, filename: value.name, type: value.type, base64: Buffer.from(await value.arrayBuffer()).toString('base64') });
        } else command.body = options.body;
        const reply = await exchange(command);
        if (command.path.endsWith('/metadata-editor')) lastMetadataReply = JSON.parse(Buffer.from(reply.body, 'base64').toString());
        requests.push({ method: command.method, status: reply.status, route: command.path.includes('metadata-editor') ? 'metadata-editor' : 'song-detail' });
        return new Response(Buffer.from(reply.body, 'base64'), { status: reply.status, headers: reply.headers });
    };
    const files = Object.fromEntries(Object.entries(fixture.images).map(([name, value]) => [name, new File([Buffer.from(value, 'base64')], name + '.png', { type: 'image/png' })]));
    const makeEditor = async id => {
        const editor = createSongMetadataEditor({ id, title: 'Initial', artist: 'Artist', source: 'backend' }); await editor.load();
        assert.equal(editor.getSnapshot().phase, 'ready', JSON.stringify({ error: editor.getSnapshot().error, reply: lastMetadataReply })); return editor;
    };
    const snapshot = id => exchange({ control: 'snapshot', id });
    let firstId, originalId;
    await check('actual_GET_has_server_restore_availability_and_open_cancel_make_no_baseline', async () => {
        const original = await makeEditor(fixture.ids.original), blank = await makeEditor(fixture.ids.blank);
        assert.equal(original.getSnapshot().saved.cover.restoreSource, 'embedded'); assert.equal(blank.getSnapshot().saved.cover.canRestore, false);
        await blank.upload(files.first); const before = await snapshot(fixture.ids.blank); blank.cancel();
        assert.equal((await snapshot(fixture.ids.blank)).first, null); assert.equal((await snapshot(fixture.ids.blank)).version, before.version); original.cancel();
        assert.equal(requests.filter(item => item.method === 'PUT').length, 0);
    });
    await check('actual_commit_failure_rolls_back_text_assets_version_and_first_reference', async () => {
        const editor = await makeEditor(fixture.ids.blank), before = await snapshot(fixture.ids.blank);
        editor.setField('title', 'Must rollback'); await editor.upload(files.first);
        await exchange({ control: 'fail_next_commit' }); assert.equal(await editor.save(), null);
        assert.equal(editor.getSnapshot().error.kind, 'server'); assert.equal(editor.getSnapshot().form.title, 'Must rollback');
        assert.equal(editor.getSnapshot().cover.action, 'upload'); assert.deepEqual(await snapshot(fixture.ids.blank), before);
        editor.cancel();
    });
    await check('actual_first_successful_upload_atomically_saves_text_and_establishes_first_once', async () => {
        const editor = await makeEditor(fixture.ids.blank); editor.setField('title', 'Saved together'); await editor.upload(files.first);
        const result = await editor.save(); assert.ok(result); assert.equal(result.song.title, 'Saved together');
        assert.equal(result.cover.canRestore, true); assert.equal(result.cover.restoreSource, 'first_upload');
        const row = await snapshot(fixture.ids.blank); firstId = row.first; assert.ok(firstId); assert.equal(row.version, result.cover.version); editor.cancel();
    });
    await check('actual_later_upload_never_replaces_first_and_clear_suppresses_all_read_fallback', async () => {
        const editor = await makeEditor(fixture.ids.blank); await editor.upload(files.later); await editor.save();
        assert.equal((await snapshot(fixture.ids.blank)).first, firstId); editor.clear(); const cleared = await editor.save();
        assert.ok(cleared); assert.equal(cleared.song.coverUrl, null); assert.equal(cleared.cover.state, 'cleared'); assert.equal(cleared.cover.canRestore, true);
        const detail = await apiClient.getLibrarySongDetail(fixture.ids.blank); assert.equal(detail.coverUrl, null); assert.equal(detail.coverState, 'cleared');
        assert.equal(mapApiSongToSong(detail).coverUrl, ''); assert.equal((await snapshot(fixture.ids.blank)).first, firstId); editor.cancel();
    });
    await check('actual_original_beats_uploads_and_clear_without_mutating_original_reference', async () => {
        const editor = await makeEditor(fixture.ids.original); originalId = (await snapshot(fixture.ids.original)).original;
        await editor.upload(files.first); await editor.save(); await editor.upload(files.later); await editor.save();
        editor.clear(); await editor.save(); editor.restore(); assert.ok(editor.getSnapshot().coverUrl.endsWith('/' + originalId));
        const result = await editor.save(); assert.equal(result.cover.restoreSource, 'embedded');
        assert.ok(result.cover.url.endsWith('/' + originalId)); assert.equal((await snapshot(fixture.ids.original)).original, originalId); editor.cancel();
    });
    await check('actual_new_app_engine_after_restart_keeps_explicit_clear_and_both_restore_bases', async () => {
        await exchange({ control: 'restart' });
        const blank = await makeEditor(fixture.ids.blank), original = await makeEditor(fixture.ids.original);
        assert.equal(blank.getSnapshot().coverUrl, null); assert.equal(blank.getSnapshot().saved.cover.restoreSource, 'first_upload');
        assert.equal((await snapshot(fixture.ids.blank)).first, firstId); assert.equal((await snapshot(fixture.ids.original)).original, originalId);
        blank.restore(); const result = await blank.save(); assert.ok(result.cover.url.endsWith('/' + firstId));
        const image = await exchange({ path: '/api/library/covers/' + firstId, method: 'GET' });
        assert.equal(image.status, 200); assert.equal(image.body, fixture.images.first); blank.cancel(); original.cancel();
    });
    await check('actual_stale_editor_409_retains_draft_until_explicit_reload_and_latest_version', async () => {
        const a = await makeEditor(fixture.ids.blank), b = await makeEditor(fixture.ids.blank);
        a.setField('artist', 'Concurrent artist'); assert.ok(await a.save()); b.setField('genre', 'Draft genre'); b.clear();
        assert.equal(await b.save(), null); assert.equal(b.getSnapshot().error.kind, 'conflict'); assert.equal(b.getSnapshot().cover.action, 'clear');
        await b.load(true); assert.equal(b.getSnapshot().form.genre, 'Draft genre'); assert.equal(b.getSnapshot().form.artist, 'Concurrent artist');
        assert.ok(await b.save()); assert.equal(b.getSnapshot().coverUrl, null); a.cancel(); b.cancel();
    });
    await check('actual_success_publication_keeps_old_list_player_detail_projections_consistent', async () => {
        const id = fixture.ids.blank, old = { id, title: 'Old', artist: 'Old', album: '', duration: 120, coverUrl: '/api/library/covers/old', coverVersion: 1, coverState: 'legacy' };
        assert.equal(mapApiSongToSong(old).coverUrl, ''); assert.equal(songMetadataUpdates.reconcileApi(old).coverUrl, null);
        assert.equal(resolveFileUrl('/api/library/covers/' + originalId), '/prefix/api/library/covers/' + originalId);
    });
    await check('actual_ordinary_and_anonymous_editor_permissions_are_not_faked_by_client', async () => {
        login = fixture.tokens.ordinary;
        await assert.rejects(apiClient.getSongMetadataEditor(fixture.ids.blank), error => error.status === 403 && error.code === 41003);
        login = null;
        await assert.rejects(apiClient.getSongMetadataEditor(fixture.ids.blank), error => error.status === 401 && error.code === 41001);
    });
    const result = { suite: 'metadata_cover_actual_client', backend_revision: 'aa9870a51c769d3241fe79881a8386368ceba784', passed: checks.length,
        transport: 'JS client -> stdio adapter -> Flask WSGI test_client; no HTTP listener',
        browser_started: false, listen_forbidden: true, socket_and_DNS_forbidden: true, real_audio_read_or_written: false,
        fixtures: 'temporary SQLite and generated PNG only; fresh app/engine restart of same synthetic DB', checks, requests };
    if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result));
} finally {
    clearTimeout(watchdog); child.stdin.end(JSON.stringify({ control: 'close' }) + '\n'); await exited; await loader.close(); Server.prototype.listen = originalListen;
}
