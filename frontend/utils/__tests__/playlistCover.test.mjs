import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'vite';

// TS module loader only. Never listen, contact HTTP, or open a runtime database.
const loader = await createServer({
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
    optimizeDeps: { noDiscovery: true, entries: [] },
});
const checks = [];
const storage = new Map();
const events = [];
globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    removeItem: key => storage.delete(key),
};
globalThis.window = { dispatchEvent: event => events.push(event.type) };
const check = async (name, fn) => { await fn(); checks.push({ name, status: 'passed' }); };
try {
    const { apiClient, TOKEN_KEY } = await loader.ssrLoadModule('/utils/apiClient.ts');
    const { playlistEditBody, playlistCoverChoices, validatePlaylistCoverFile } = await loader.ssrLoadModule('/utils/playlistCover.ts');
    const { mapApiPlaylist, createPlaylistRequestGuard } = await loader.ssrLoadModule('/utils/playlistState.ts');
    const { toPlaylistEditError } = await loader.ssrLoadModule('/utils/apiErrors.ts');
    const info = { id: 'p/1', name: 'Saved', description: '', coverUrl: '/api/library/covers/local', coverSource: 'upload', coverSongId: null, trackCount: 0 };
    const ok = data => new Response(JSON.stringify({ code: 20000, message: 'ok', data }), { status: 200 });
    const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0])], 'cover.png', { type: 'image/png' });
    const config = { allowedExtensions: ['.jpg', '.jpeg', '.png'], allowedMimeTypes: ['image/jpeg', 'image/png'], maxBytes: 10485760, maxPixels: 25000000 };

    await check('text_only_preserves_cover_and_empty_description', () => {
        assert.deepEqual(JSON.parse(playlistEditBody({ name: 'New', description: '' })), { name: 'New', description: '' });
        assert.deepEqual(JSON.parse(playlistEditBody({ cover: { source: 'keep' } })), {});
    });
    await check('song_ids_remain_strings_without_integer_precision_loss', () => {
        const data = JSON.parse(playlistEditBody({ cover: { source: 'song', songId: '9223372036854775807' } }));
        assert.deepEqual(data, { coverSource: 'song', coverSongId: '9223372036854775807' });
        for (const id of ['0', '-1', 'x', '1.5', '9223372036854775808']) {
            assert.throws(() => playlistEditBody({ cover: { source: 'song', songId: id } }), error => error.field === 'cover');
        }
    });
    await check('auto_source_supported_without_arbitrary_cover_url', () => {
        assert.deepEqual(JSON.parse(playlistEditBody({ cover: { source: 'auto' }, coverUrl: 'https://ignored.example' })), { coverSource: 'auto' });
        assert.throws(() => playlistEditBody({ cover: { source: 'url' } }));
    });
    await check('invalid_text_rejected_unicode_codepoint_limits_match_python', () => {
        for (const edit of [{ name: '  ' }, { name: 'x'.repeat(101) }, { description: 'x'.repeat(256) }]) assert.throws(() => playlistEditBody(edit));
        assert.equal(JSON.parse(playlistEditBody({ name: '🎵'.repeat(100) })).name, '🎵'.repeat(100));
    });
    await check('upload_and_text_share_one_form_no_mixed_source', () => {
        const data = playlistEditBody({ name: 'Upload', description: '', cover: { source: 'upload', file: png } });
        assert.ok(data instanceof FormData);
        assert.deepEqual([...data.keys()], ['name', 'description', 'cover']);
        assert.equal(data.get('cover').name, 'cover.png');
        assert.throws(() => playlistEditBody({ cover: { source: 'upload', file: new File([], 'empty.png') } }));
    });
    await check('existing_bearer_and_encoded_id_json_save', async () => {
        storage.set(TOKEN_KEY, 'synthetic-isolated-test-token');
        let calls = 0;
        globalThis.fetch = async (url, options) => {
            calls++;
            assert.equal(url, '/api/playlists/p%2F1');
            assert.equal(options.method, 'PUT');
            assert.equal(options.headers.get('Authorization'), 'Bearer synthetic-isolated-test-token');
            assert.equal(options.headers.get('Content-Type'), 'application/json');
            assert.deepEqual(JSON.parse(options.body), { name: 'New', coverSource: 'song', coverSongId: '42' });
            return ok(info);
        };
        assert.deepEqual(await apiClient.savePlaylist('p/1', { name: 'New', cover: { source: 'song', songId: '42' } }), info);
        assert.equal(calls, 1);
    });
    await check('upload_uses_playlist_put_bearer_and_browser_boundary', async () => {
        let calls = 0;
        globalThis.fetch = async (url, options) => {
            calls++;
            assert.equal(url, '/api/playlists/p%2F1');
            assert.equal(options.method, 'PUT');
            assert.ok(options.body instanceof FormData);
            assert.equal(options.headers.has('Content-Type'), false);
            assert.equal(options.headers.get('Authorization'), 'Bearer synthetic-isolated-test-token');
            assert.deepEqual([...options.body.keys()], ['name', 'description', 'cover']);
            return ok(info);
        };
        await apiClient.savePlaylist('p/1', { name: 'New', description: '', cover: { source: 'upload', file: png } });
        assert.equal(calls, 1);
    });
    await check('config_and_complete_member_detail_use_existing_authenticated_reader', async () => {
        globalThis.fetch = async (url, options) => {
            assert.equal(options.headers.get('Authorization'), 'Bearer synthetic-isolated-test-token');
            return url === '/api/playlists/cover-config' ? ok(config) : ok({ info, tracks: [{ id: '42', coverUrl: '/api/library/covers/song' }] });
        };
        assert.deepEqual(await apiClient.getPlaylistCoverConfig(), config);
        assert.equal((await apiClient.getPlaylistDetail('p/1')).tracks.length, 1);
    });
    await check('status_and_api_code_survive_upload_save_failures', async () => {
        for (const [status, code, kind] of [[400, 40000, 'validation'], [404, 40400, 'not_found'], [413, 40000, 'too_large'], [500, 50000, 'server']]) {
            globalThis.fetch = async () => new Response(JSON.stringify({ code, message: 'synthetic error', data: null }), { status });
            await assert.rejects(apiClient.savePlaylist('p', { name: 'draft' }), error => {
                const failure = toPlaylistEditError(error);
                assert.equal(failure.status, status);
                assert.equal(failure.code, code);
                assert.equal(failure.kind, kind);
                assert.equal(failure.message, 'synthetic error');
                return true;
            });
        }
    });
    await check('expired_token_cleared_and_auth_event_retained', async () => {
        globalThis.fetch = async () => new Response(JSON.stringify({ code: 41001, message: 'expired', data: null }), { status: 401 });
        await assert.rejects(apiClient.savePlaylist('p', {}), error => toPlaylistEditError(error).kind === 'auth');
        assert.equal(localStorage.getItem(TOKEN_KEY), null);
        assert.ok(events.includes('auth:expired'));
    });
    await check('network_and_non_json_proxy_errors_visible', async () => {
        globalThis.fetch = async () => { throw new TypeError('offline'); };
        await assert.rejects(apiClient.savePlaylist('p', {}), error => toPlaylistEditError(error).kind === 'network');
        globalThis.fetch = async () => new Response('<html>SPA</html>');
        await assert.rejects(apiClient.savePlaylist('p', {}), /not JSON/);
    });
    await check('empty_playlist_keeps_persisted_uploaded_cover_and_clears_description', () => {
        const previous = { ...info, description: 'old', songs: [{ id: '42' }] };
        const mapped = mapApiPlaylist(info, previous, []);
        assert.equal(mapped.coverUrl, info.coverUrl);
        assert.equal(mapped.coverSource, 'upload');
        assert.equal(mapped.description, '');
        assert.deepEqual(mapped.songs, []);
        assert.equal(mapped.trackCount, 0);
    });
    await check('save_response_replaces_metadata_preserves_loaded_tracks', () => {
        const songs = [{ id: '42', title: 'test' }];
        const mapped = mapApiPlaylist({ ...info, coverSource: 'song', coverSongId: '42', name: 'new' }, { ...info, songs });
        assert.equal(mapped.songs, songs);
        assert.equal(mapped.name, 'new');
        assert.equal(mapped.coverSongId, '42');
        assert.equal(mapApiPlaylist({ ...info, coverUrl: null, description: null }).coverUrl, '');
    });
    await check('picker_empty_no_cover_duplicate_and_long_complete_list', () => {
        assert.deepEqual(playlistCoverChoices([]), []);
        assert.deepEqual(playlistCoverChoices([{ id: '0', coverUrl: '' }, { id: '1', coverUrl: ' ' }]), []);
        const songs = Array.from({ length: 1200 }, (_, id) => ({ id: String(id), coverUrl: '/api/library/covers/x' }));
        assert.equal(playlistCoverChoices([...songs, songs[0]]).length, 1200);
    });
    await check('reads_before_or_during_save_cannot_revert_saved_state', () => {
        const guard = createPlaylistRequestGuard();
        const beforeDetail = guard.detailRead('p'), beforeList = guard.listRead();
        const finish = guard.beginWrite('p');
        const during = guard.detailRead('p');
        assert.equal(beforeDetail(), false);
        assert.equal(beforeList(), false);
        finish();
        assert.equal(beforeDetail(), false);
        assert.equal(during(), false);
        assert.equal(guard.detailRead('p')(), true);
        assert.equal(guard.listRead()(), true);
    });
    await check('duplicate_save_lock_and_newest_get_wins', () => {
        const guard = createPlaylistRequestGuard();
        const finish = guard.beginWrite('p');
        assert.throws(() => guard.beginWrite('p'), error => error.kind === 'busy');
        finish();
        guard.beginWrite('p')();
        const first = guard.detailRead('p'), second = guard.detailRead('p');
        assert.equal(first(), false);
        assert.equal(second(), true);
        const list = guard.listRead();
        guard.listRead();
        assert.equal(list(), false);
    });
    await check('image_declaration_empty_bytes_and_forged_content_rejected', async () => {
        for (const file of [new File([], 'x.png'), new File(['bad'], 'x.gif'), new File(['bad'], 'fake.png', { type: 'image/png' })]) {
            await assert.rejects(validatePlaylistCoverFile(file, config), error => error.field === 'cover');
        }
        await assert.rejects(validatePlaylistCoverFile(png, { ...config, maxBytes: 8 }), error => error.kind === 'too_large');
    });
    await check('browser_decode_failure_and_pixel_limit_are_reported', async () => {
        globalThis.createImageBitmap = async () => { throw new Error('bad decode'); };
        await assert.rejects(validatePlaylistCoverFile(png, config), /无法解码/);
        let closed = false;
        globalThis.createImageBitmap = async () => ({ width: 6000, height: 6000, close: () => { closed = true; } });
        await assert.rejects(validatePlaylistCoverFile(png, config), /像素/);
        assert.equal(closed, true);
    });
    await check('configured_limits_and_mime_or_extension_rule', async () => {
        let closed = 0;
        globalThis.createImageBitmap = async () => ({ width: 10, height: 10, close: () => closed++ });
        await validatePlaylistCoverFile(png, { ...config, maxBytes: png.size, maxPixels: 100 });
        await validatePlaylistCoverFile(new File([png], 'camera.bin', { type: 'image/png' }), config);
        await validatePlaylistCoverFile(new File([png], 'camera.PNG', { type: '' }), config);
        assert.equal(closed, 3);
    });
    const evidence = { scope: 'isolated frontend module tests; fetch/decoder doubles, no HTTP/browser/runtime DB', passed: checks.length, checks };
    if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(evidence, null, 2) + '\n');
    console.log(JSON.stringify(evidence, null, 2));
} finally { await loader.close(); }
