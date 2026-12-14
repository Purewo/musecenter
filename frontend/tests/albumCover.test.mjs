import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { Server } from 'node:net';
import { createServer } from 'vite';

// Module loading only: forbid network listeners; no browser dependencies.
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('Network listener forbidden'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [];
const check = async (name, fn) => { await fn(); checks.push(name); };
try {
    const { albumCoverCandidates: covers, createAlbumRequestGuard } = await loader.ssrLoadModule('/utils/albumCover.ts');
    const artistKey = 'v1.WyJhcnRpc3QiLCLlhrfmvKAiXQ', albumKey = 'v1.WyJhbGJ1bSIsIuWGt-a8oCJd';
    const preview = { id: '冷漠', collectionId: artistKey, collectionType: 'artist', coverUrl: 'https://images.example/collection.jpg' };
    const first = { id: '1', coverUrl: '', coverState: 'legacy' };
    const later = { id: '2', coverUrl: 'https://images.example/later.jpg', coverState: 'original' };
    await check('valid_detail_precedes_exact_featured_preview_and_tracks', () => assert.deepEqual(covers(artistKey, 'https://images.example/detail.jpg', preview, [first, later]), ['https://images.example/detail.jpg', preview.coverUrl, later.coverUrl]));
    for (const empty of [null, undefined, '', '  ']) await check(`empty_detail_${String(empty)}_preserves_exact_collection_preview`, () => assert.equal(covers(artistKey, empty, preview, [first, later])[0], preview.coverUrl));
    await check('ordinary_album_preview_uses_same_contract', () => assert.equal(covers(albumKey, null, { ...preview, collectionId: albumKey, collectionType: 'album' }, [later])[0], preview.coverUrl));
    await check('same_title_different_collection_never_uses_preview', () => assert.deepEqual(covers(albumKey, null, preview, [first, later]), [later.coverUrl]));
    await check('first_track_empty_uses_later_cover', () => assert.deepEqual(covers(artistKey, null, undefined, [first, later]), [later.coverUrl]));
    await check('all_empty_shows_placeholder_even_with_stale_preview', () => assert.deepEqual(covers(artistKey, null, preview, [first, { ...first, id: '2', coverState: 'cleared' }]), []));
    await check('explicitly_cleared_track_never_supplies_fallback', () => assert.deepEqual(covers('a', null, undefined, [{ ...later, coverState: 'cleared' }, first]), []));
    await check('all_cleared_invalidates_stale_detail_and_preview', () => assert.deepEqual(covers(artistKey, preview.coverUrl, preview, [{ ...later, coverState: 'cleared' }]), []));
    await check('no_tracks_no_cover_uses_placeholder', () => assert.deepEqual(covers('a', null, undefined, []), []));
    await check('fallback_order_is_stable_and_duplicates_removed', () => assert.deepEqual(covers(artistKey, preview.coverUrl, preview, [later, later]), [preview.coverUrl, later.coverUrl]));
    await check('metadata_recalculation_drops_cleared_previous_cover', () => {
        assert.equal(covers('a', null, undefined, [later])[0], later.coverUrl);
        assert.deepEqual(covers('a', null, undefined, [{ ...later, coverState: 'cleared', coverUrl: '' }]), []);
    });
    await check('rapid_A_B_responses_only_latest_can_commit', async () => {
        const guard = createAlbumRequestGuard(() => 'account1');
        const a = guard.begin(), b = guard.begin();
        await Promise.resolve(); assert.equal(b(), true); assert.equal(a(), false);
    });
    await check('account_change_invalidates_pending_response', () => {
        let account = 'one'; const guard = createAlbumRequestGuard(() => account), pending = guard.begin();
        account = 'two'; assert.equal(pending(), false); assert.equal(guard.begin()(), true);
    });
    await check('metadata_refresh_and_navigation_away_invalidate_pending', () => {
        const guard = createAlbumRequestGuard(() => 'one'), beforeSave = guard.begin(), refresh = guard.begin();
        assert.equal(beforeSave(), false); assert.equal(refresh(), true); guard.invalidate(); assert.equal(refresh(), false);
    });
    await check('desktop_featured_passes_id_and_preview_through_shared_callback', async () => {
        const source = await readFile('components/Home.tsx', 'utf8');
        assert.match(source, /onPlayAlbum\(collectionIdentity\(album\), album\)/); assert.doesNotMatch(source, /homeDataCache/);
        assert.match(source, /revision === songMetadataUpdates.getRevision/);
    });
    await check('desktop_and_mobile_detail_preserve_failure_fallback_candidates', async () => {
        for (const file of ['components/layout/ViewContainer.tsx', 'components/mobile/MobileLayout.tsx']) assert.match(await readFile(file, 'utf8'), /coverCandidates: .*activeAlbum.info.coverCandidates/);
        assert.match(await readFile('components/PlaylistDetail.tsx', 'utf8'), /fallback=\{urls.length > 1 \? <CollectionCover urls=\{urls.slice\(1\)\}/);
    });
    await check('collection_API_preserves_null_and_tracks_and_disables_stale_cache', async () => {
        const { apiClient } = await loader.ssrLoadModule('/utils/apiClient.ts');
        const oldFetch = globalThis.fetch, oldStorage = globalThis.localStorage;
        const calls = [];
        globalThis.localStorage = { getItem: () => 'fixture-token' };
        globalThis.fetch = async (url, options) => {
            calls.push({ url, options });
            const data = url.includes('/featured') ? { list: [preview] } : { info: { id: preview.id, coverUrl: null }, tracks: [first, later] };
            return new Response(JSON.stringify({ code: 20000, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        };
        try {
            assert.equal((await apiClient.getFeaturedAlbums()).list[0].coverUrl, preview.coverUrl);
            const result = await apiClient.getAlbumDetail(preview.id, artistKey);
            assert.equal(result.info.coverUrl, null); assert.equal(result.tracks[1].coverUrl, later.coverUrl);
            assert.ok(calls[1].url.endsWith('by-id/' + encodeURIComponent(artistKey)));
            for (const call of calls) { assert.equal(call.options.cache, 'no-store'); assert.equal(new Headers(call.options.headers).get('Authorization'), 'Bearer fixture-token'); }
        } finally { globalThis.fetch = oldFetch; globalThis.localStorage = oldStorage; }
    });
    const report = { passed: checks.length, checks, browser_started: false, listeners_started: false, limits: 'Pure cover selection/request guards plus source wiring assertions; image decode, DOM interactions and real API integration require integration/user acceptance.' };
    if (process.env.ALBUM_COVER_REPORT) await writeFile(process.env.ALBUM_COVER_REPORT, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
} finally { await loader.close(); Server.prototype.listen = listen; }
