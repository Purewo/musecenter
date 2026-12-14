import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { Server } from 'node:net';
import { createServer } from 'vite';

// Inspected: module loading and doubles only. No browser or network listener.
const originalListen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('Listener forbidden in metadata module checks'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
globalThis.window = new EventTarget();
const checks = [];
const check = async (name, run) => { await run(); checks.push({ name, status: 'passed' }); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
try {
    const { apiClient, mapApiSongToSong, resolveFileUrl, setBackendBaseUrl, TOKEN_KEY } = await loader.ssrLoadModule('/utils/apiClient.ts');
    const { createSongMetadataEditor } = await loader.ssrLoadModule('/utils/songMetadataEditor.ts');
    const { metadataForm, metadataDirtyPatch, metadataEditorBody, validateMetadataImage, validateMetadataEditorData, toMetadataEditorError } = await loader.ssrLoadModule('/utils/metadataEditor.ts');
    const { createSongMetadataUpdates, songMetadataUpdates } = await loader.ssrLoadModule('/utils/songMetadataUpdates.ts');
    const { ApiError } = await loader.ssrLoadModule('/utils/apiErrors.ts');
    const data = (version = 1, state = 'legacy', url = '/api/library/covers/original', canRestore = true, restoreUrl = '/api/library/covers/original') => ({
        song: { id: '277', title: 'Saved', artist: 'Artist', album: 'Album', genre: null, year: null, trackNumber: 0, duration: 120,
            coverUrl: url, coverState: state, coverVersion: version, coverSource: state === 'cleared' ? 'none' : 'embedded' },
        cover: { url, state, version, source: state === 'cleared' ? 'none' : 'embedded', canRestore,
            restoreSource: canRestore ? 'embedded' : null, restoreUrl: canRestore ? restoreUrl : null },
    });
    const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0])], 'test.png', { type: 'image/png' });
    const ok = value => new Response(JSON.stringify({ code: 20000, data: value }), { status: 200 });
    const fixture = (overrides = {}, initial = data()) => {
        const revoked = [], published = [], writes = [], reads = [], validations = [];
        let scope = 'A', urls = 0;
        const editor = createSongMetadataEditor({ id: '277', source: 'backend', title: 'Saved', artist: 'Artist', coverUrl: '/existing' }, {
            getContext: () => scope,
            read: async (id, signal) => { reads.push({ id, signal }); return initial; },
            save: async (id, save, signal) => { writes.push({ id, save, signal }); return data(2); },
            validateFile: async file => { validations.push(file); }, createObjectURL: () => 'blob:isolated-' + ++urls,
            revokeObjectURL: url => revoked.push(url), resolveUrl: url => url || '', publish: value => published.push(value), ...overrides,
        });
        return { editor, revoked, published, writes, reads, validations, setScope: value => { scope = value; }, get urls() { return urls; } };
    };
    await check('GET_reads_authoritative_editor_with_existing_bearer_no_store_and_prefix', async () => {
        storage.set(TOKEN_KEY, 'synthetic-A'); setBackendBaseUrl('/muse/api');
        globalThis.fetch = async (url, options) => {
            assert.equal(url, '/muse/api/library/songs/277/metadata-editor'); assert.equal(options.cache, 'no-store');
            assert.equal(options.headers.get('Authorization'), 'Bearer synthetic-A'); assert.equal(options.method, undefined); return ok(data());
        };
        assert.deepEqual(await apiClient.getSongMetadataEditor('277'), data());
        assert.equal(resolveFileUrl('/api/library/covers/hash'), '/muse/api/library/covers/hash');
        setBackendBaseUrl('https://api.example:8443/muse/api');
        assert.equal(resolveFileUrl('/api/library/covers/hash'), 'https://api.example:8443/muse/api/library/covers/hash');
        setBackendBaseUrl('/api');
    });
    await check('PUT_clear_restore_keep_are_one_JSON_transaction_not_legacy_delete_or_upload', async () => {
        for (const action of ['keep', 'clear', 'restore']) {
            globalThis.fetch = async (url, options) => {
                assert.equal(url, '/api/library/songs/277/metadata-editor'); assert.equal(options.method, 'PUT');
                assert.deepEqual(JSON.parse(options.body), { expectedVersion: 3, mode: 'db_only', patch: { title: 'New' }, coverAction: action }); return ok(data(4));
            };
            await apiClient.saveSongMetadataEditor('277', { expectedVersion: 3, patch: { title: 'New' }, cover: { action } });
        }
    });
    await check('upload_and_text_use_exactly_one_payload_plus_cover_and_native_boundary', async () => {
        globalThis.fetch = async (_url, options) => {
            assert.equal(options.method, 'PUT'); assert.ok(options.body instanceof FormData);
            assert.deepEqual([...options.body.keys()], ['payload', 'cover']); assert.equal(options.headers.has('Content-Type'), false);
            assert.deepEqual(JSON.parse(options.body.get('payload')), { mode: 'db_only', expectedVersion: 1, patch: { year: '', trackNumber: '0' }, coverAction: 'upload' });
            assert.equal(options.body.get('cover').name, 'test.png'); return ok(data(2));
        };
        await apiClient.saveSongMetadataEditor('277', { expectedVersion: 1, patch: { year: '', trackNumber: '0' }, cover: { action: 'upload', file: png } });
    });
    await check('dirty_patch_retains_empty_clear_and_zero_without_sending_untouched_null_fields', () => {
        const form = metadataForm(data().song); assert.equal(form.trackNumber, '0');
        assert.deepEqual(metadataDirtyPatch(form, data().song), {});
        form.title = ''; form.year = '2024'; form.trackNumber = '';
        assert.deepEqual(metadataDirtyPatch(form, data().song), { title: '', year: '2024', trackNumber: '' });
    });
    await check('invalid_id_fields_unicode_lengths_versions_and_numbers_rejected_before_network', async () => {
        for (const id of ['0', '../1', '9223372036854775808', 'x']) assert.throws(() => apiClient.getSongMetadataEditor(id));
        const save = { expectedVersion: 1, patch: {}, cover: { action: 'keep' } };
        for (const patch of [{ arbitrary: true }, { year: '1x34' }, { trackNumber: -1 }, { genre: 'x'.repeat(65) }, { title: '🎵'.repeat(257) }, []]) assert.throws(() => metadataEditorBody({ ...save, patch }));
        assert.throws(() => metadataEditorBody({ ...save, expectedVersion: 0 }));
        assert.throws(() => metadataEditorBody({ ...save, cover: { action: 'upload', file: new File([], 'empty.png') } }));
        assert.equal(JSON.parse(metadataEditorBody({ ...save, patch: { title: '🎵'.repeat(256) } })).patch.title, '🎵'.repeat(256));
    });
    await check('shared_image_validation_rejects_forged_content_and_excess_pixels', async () => {
        globalThis.createImageBitmap = async () => ({ width: 4, height: 4, close() {} });
        await validateMetadataImage(png);
        await assert.rejects(validateMetadataImage(new File(['fake'], 'fake.png', { type: 'image/png' })), error => error.kind === 'validation');
        globalThis.createImageBitmap = async () => ({ width: 6000, height: 6000, close() {} });
        await assert.rejects(validateMetadataImage(png), error => error.kind === 'validation');
        await assert.rejects(validateMetadataImage(png, { allowedExtensions: ['.png'], allowedMimeTypes: ['image/png'], maxBytes: 1, maxPixels: 1 }), error => error.kind === 'too_large');
    });
    await check('permission_conflict_size_server_and_network_errors_remain_distinct', async () => {
        for (const [status, code, kind] of [[401, 41001, 'auth'], [403, 41003, 'forbidden'], [409, 40901, 'conflict'], [413, 40001, 'too_large'], [500, 50000, 'server'], [404, 40002, 'not_found']]) assert.equal(toMetadataEditorError(new ApiError('private exception detail', status, code)).kind, kind);
        assert.equal(toMetadataEditorError(Error('private URL')).message.includes('private'), false);
        globalThis.fetch = async () => new Response(JSON.stringify({ code: 40901, data: null }), { status: 409 });
        await assert.rejects(apiClient.saveSongMetadataEditor('277', { expectedVersion: 1, patch: {}, cover: { action: 'clear' } }), error => error.status === 409 && error.code === 40901);
    });
    await check('editor_does_not_guess_first_or_original_baseline_from_initial_URL', async () => {
        const f = fixture({}, data(1, 'legacy', null, false));
        assert.equal(f.editor.getSnapshot().coverUrl, '/existing'); assert.equal(f.reads.length, 0);
        await f.editor.load(); assert.equal(f.editor.getSnapshot().saved.cover.canRestore, false);
        await f.editor.upload(png); f.editor.restore();
        assert.equal(f.editor.getSnapshot().cover.action, 'upload'); assert.equal(f.editor.getSnapshot().saved.cover.canRestore, false);
        assert.equal(f.writes.length, 0); assert.equal(f.published.length, 0); f.editor.cancel();
    });
    await check('selection_clear_restore_and_cancel_are_only_local_drafts', async () => {
        const f = fixture(); await f.editor.load(); const persisted = f.editor.getSnapshot().saved;
        f.editor.setField('title', 'Draft'); await f.editor.upload(png); assert.equal(f.editor.getSnapshot().coverUrl, 'blob:isolated-1');
        f.editor.restore(); assert.equal(f.editor.getSnapshot().coverUrl, '/api/library/covers/original');
        f.editor.clear(); assert.equal(f.editor.getSnapshot().coverUrl, null);
        assert.equal(f.editor.getSnapshot().saved, persisted); assert.equal(f.writes.length, 0); assert.equal(f.published.length, 0);
        assert.equal(f.editor.cancel(), true); assert.deepEqual(f.revoked, ['blob:isolated-1']); assert.equal(f.editor.getSnapshot().phase, 'closed');
    });
    await check('save_publishes_server_normalized_song_once_after_atomic_success', async () => {
        const f = fixture(); await f.editor.load(); f.editor.setField('title', 'Draft'); await f.editor.upload(png);
        const result = await f.editor.save();
        assert.equal(f.writes.length, 1); assert.equal(f.writes[0].save.cover.file, png); assert.deepEqual(f.writes[0].save.patch, { title: 'Draft' });
        assert.equal(result.song.title, 'Saved'); assert.equal(f.editor.getSnapshot().form.title, 'Saved');
        assert.equal(f.published.length, 1); assert.deepEqual(f.revoked, ['blob:isolated-1']); assert.equal(f.editor.getSnapshot().cover.action, 'keep'); f.editor.dispose();
    });
    await check('explicit_clear_stays_null_while_restore_uses_server_target_not_current_upload', async () => {
        const cleared = data(2, 'cleared', null);
        const f = fixture({ save: async () => cleared }); await f.editor.load(); f.editor.clear(); await f.editor.save();
        assert.equal(f.editor.getSnapshot().coverUrl, null); assert.equal(f.editor.getSnapshot().saved.cover.canRestore, true);
        f.editor.restore(); assert.equal(f.editor.getSnapshot().coverUrl, '/api/library/covers/original'); f.editor.dispose();
    });
    await check('failed_save_preserves_persisted_object_file_preview_text_and_emits_no_update', async () => {
        const f = fixture({ save: async () => { throw new ApiError('rollback', 400, 40001); } }); await f.editor.load();
        const persisted = f.editor.getSnapshot().saved; await f.editor.upload(png); f.editor.setField('genre', 'Draft');
        assert.equal(await f.editor.save(), null); const state = f.editor.getSnapshot();
        assert.equal(state.saved, persisted); assert.equal(state.cover.file, png); assert.equal(state.coverUrl, 'blob:isolated-1');
        assert.equal(state.form.genre, 'Draft'); assert.equal(state.error.kind, 'validation'); assert.equal(f.revoked.length, 0); assert.equal(f.published.length, 0); f.editor.cancel();
    });
    await check('duplicate_submit_and_cancel_during_save_cannot_create_a_second_write', async () => {
        const pending = deferred(); let writes = 0;
        const f = fixture({ save: () => { writes++; return pending.promise; } }); await f.editor.load();
        const first = f.editor.save(), second = f.editor.save(); assert.equal(first, second); assert.equal(f.editor.cancel(), false);
        await tick(); assert.equal(writes, 1); pending.resolve(data(2)); await first; assert.equal(f.published.length, 1); f.editor.cancel();
    });
    await check('409_reload_retains_only_dirty_form_and_upload_then_saves_latest_version', async () => {
        let reads = 0, writes = 0, payload;
        const fresh = data(4); fresh.song.artist = 'Server artist';
        const f = fixture({ read: async () => ++reads === 1 ? data() : fresh, save: async (_id, value) => { payload = value; if (++writes === 1) throw new ApiError('stale', 409, 40901); return data(5); } });
        await f.editor.load(); f.editor.setField('title', 'My draft'); await f.editor.upload(png); await f.editor.save();
        assert.equal(f.editor.getSnapshot().needsReload, true); assert.equal(await f.editor.save(), null); assert.equal(writes, 1);
        await f.editor.load(true); assert.equal(f.editor.getSnapshot().form.title, 'My draft'); assert.equal(f.editor.getSnapshot().form.artist, 'Server artist');
        assert.equal(f.editor.getSnapshot().cover.file, png); assert.equal(f.editor.getSnapshot().coverUrl, 'blob:isolated-1');
        await f.editor.save(); assert.equal(payload.expectedVersion, 4); assert.deepEqual(payload.patch, { title: 'My draft' }); f.editor.cancel();
    });
    await check('ambiguous_network_failure_requires_read_before_another_save', async () => {
        let writes = 0; const f = fixture({ save: async () => { writes++; throw Error('disconnected'); } }); await f.editor.load();
        await f.editor.save(); assert.equal(f.editor.getSnapshot().error.kind, 'network'); assert.equal(f.editor.getSnapshot().needsReload, true);
        await f.editor.save(); assert.equal(writes, 1); assert.equal(f.published.length, 0); f.editor.cancel();
    });
    await check('reselect_releases_old_URL_but_failed_validation_retains_previous_valid_draft', async () => {
        let fail = false; const f = fixture({ validateFile: async () => { if (fail) throw new ApiError('bad', 400); } }); await f.editor.load();
        await f.editor.upload(png); fail = true; await f.editor.upload(png); assert.equal(f.editor.getSnapshot().coverUrl, 'blob:isolated-1'); assert.equal(f.revoked.length, 0);
        fail = false; await f.editor.upload(png); assert.deepEqual(f.revoked, ['blob:isolated-1']); f.editor.cancel(); assert.deepEqual(f.revoked, ['blob:isolated-1', 'blob:isolated-2']);
    });
    await check('racing_decode_and_cancel_cannot_allocate_or_apply_stale_object_URL', async () => {
        const a = deferred(), b = deferred(); let count = 0;
        const f = fixture({ validateFile: () => ++count === 1 ? a.promise : b.promise }); await f.editor.load();
        const first = f.editor.upload(png), second = f.editor.upload(png); b.resolve(); await second; a.resolve(); await first;
        assert.equal(f.urls, 1); f.editor.cancel();
        const late = deferred(); const g = fixture({ validateFile: () => late.promise }); await g.editor.load();
        const selecting = g.editor.upload(png); g.editor.cancel(); late.resolve(); assert.equal(await selecting, false); assert.equal(g.urls, 0);
    });
    await check('late_GET_after_close_or_reopen_cannot_overwrite_current_editor', async () => {
        const old = deferred(); let count = 0;
        const f = fixture({ read: async () => ++count === 1 ? old.promise : data(4) });
        const loading = f.editor.load(); f.editor.dispose(); await f.editor.load(); old.resolve(data()); await loading;
        assert.equal(f.editor.getSnapshot().saved.cover.version, 4); f.editor.dispose();
    });
    await check('account_or_song_unmount_aborts_save_and_suppresses_late_publication', async () => {
        const pending = deferred(); let signal;
        const f = fixture({ save: (_id, _data, s) => { signal = s; return pending.promise; } }); await f.editor.load();
        const saving = f.editor.save(); await tick(); f.editor.dispose(); pending.resolve(data(2)); assert.equal(await saving, null);
        assert.equal(signal.aborted, true); assert.equal(f.published.length, 0);
        const g = fixture({ read: () => pending.promise }); const load = g.editor.load(); g.setScope('B'); await load;
        assert.equal(g.editor.getSnapshot().saved, null); g.editor.dispose();
    });
    await check('contract_mismatch_and_nonadvancing_success_are_not_reported_as_saved', async () => {
        const invalid = data(); invalid.cover.url = null; assert.throws(() => validateMetadataEditorData(invalid, '277'), error => error.kind === 'contract');
        const f = fixture({ save: async () => data() }); await f.editor.load(); assert.equal(await f.editor.save(), null);
        assert.equal(f.editor.getSnapshot().error.kind, 'contract'); assert.equal(f.published.length, 0); f.editor.cancel();
    });
    await check('metadata_projection_updates_existing_queue_list_and_detail_without_playback_flag_loss', () => {
        const hub = createSongMetadataUpdates(() => 'A'); const saved = data(2, 'cleared', null);
        assert.equal(hub.publish(saved.song, '', 'A'), true);
        const existing = { id: '277', source: 'backend', title: 'Old', artist: 'Old', coverUrl: 'old-fallback', url: 'audio', isFavorite: true, playlistTrackId: 'member', durationSec: 120 };
        const song = hub.reconcile(existing);
        assert.equal(song.coverUrl, ''); assert.equal(song.coverState, 'cleared'); assert.equal(song.url, 'audio'); assert.equal(song.isFavorite, true); assert.equal(song.playlistTrackId, 'member');
        assert.equal(hub.reconcile({ ...existing, source: 'webdav' }).coverUrl, 'old-fallback');
        assert.equal(hub.reconcileApi(data().song).coverUrl, null); assert.equal(hub.reconcile({ ...existing, coverVersion: 3 }).coverUrl, 'old-fallback');
    });
    await check('account_scope_reset_stale_publish_and_subscriber_failures_are_isolated', () => {
        let context = 'A-secret-context'; const hub = createSongMetadataUpdates(() => context), events = [];
        hub.subscribe(() => { throw Error('bad view'); }); hub.subscribe(event => events.push(event));
        hub.publish(data(2).song, '/new', context); assert.equal(events.length, 1); assert.equal(JSON.stringify(events).includes('secret'), false);
        context = 'B'; assert.equal(hub.publish(data(3).song, '/old-account', 'A-secret-context'), false);
        assert.equal(hub.reconcile({ id: '277', source: 'backend', title: 'B', artist: '', coverUrl: '/B' }).coverUrl, '/B');
        hub.reset(); assert.equal(events.at(-1).kind, 'reset');
    });
    await check('actual_mapper_overlays_late_old_GET_and_explicit_clear_until_fresh_server_version', () => {
        storage.set(TOKEN_KEY, 'synthetic-A'); songMetadataUpdates.reset();
        const context = songMetadataUpdates.getContext(); songMetadataUpdates.publish(data(2, 'cleared', null).song, '', context);
        assert.equal(mapApiSongToSong(data().song).coverUrl, ''); assert.equal(mapApiSongToSong(data().song).coverVersion, 2);
        storage.set(TOKEN_KEY, 'synthetic-B'); assert.equal(mapApiSongToSong(data().song).coverUrl, '/api/library/covers/original');
    });
    await check('old_account_HTTP_success_is_rejected_before_editor_or_global_updates', async () => {
        storage.set(TOKEN_KEY, 'synthetic-A'); const pending = deferred(); globalThis.fetch = () => pending.promise;
        const request = apiClient.getSongMetadataEditor('277'); storage.set(TOKEN_KEY, 'synthetic-B'); pending.resolve(ok(data()));
        await assert.rejects(request, /stale response ignored/);
    });
    await check('explicit_non_backend_song_never_edits_a_colliding_backend_numeric_id', async () => {
        let calls = 0;
        const editor = createSongMetadataEditor({ id: '277', source: 'webdav', title: 'Private', artist: '' }, { getContext: () => 'A', read: async () => { calls++; return data(); } });
        await editor.load(); assert.equal(calls, 0); assert.equal(editor.getSnapshot().error.kind, 'validation'); editor.dispose();
    });
    const result = { suite: 'metadata_cover_core', browser_started: false, listener_started: false, listen_forbidden: true, passed: checks.length, checks };
    if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(result, null, 2) + '\n');
    console.log(JSON.stringify(result));
} finally { await loader.close(); Server.prototype.listen = originalListen; }
