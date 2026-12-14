import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Server } from 'node:net';
import { createServer } from 'vite';

const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('Network listener forbidden'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [];
const check = async (name, fn) => { await fn(); checks.push(name); };
const artistKey = 'v1.WyJhcnRpc3QiLCLlhrfmvKAiXQ';
const albumKey = 'v1.WyJhbGJ1bSIsIuWGt-a8oCJd';
const artist = { id: '冷漠', collectionId: artistKey, collectionType: 'artist', coverUrl: '/artist.jpg' };
const album = { ...artist, collectionId: albumKey, collectionType: 'album', coverUrl: '/album.jpg' };
const oldFetch = globalThis.fetch, oldStorage = globalThis.localStorage;
try {
    const { collectionIdentity, albumCoverCandidates } = await loader.ssrLoadModule('/utils/albumCover.ts');
    const { apiClient } = await loader.ssrLoadModule('/utils/apiClient.ts');
    await check('homonymous_cards_have_distinct_identity_and_previews', () => {
        assert.notEqual(collectionIdentity(artist), collectionIdentity(album));
        assert.deepEqual(albumCoverCandidates(albumKey, null, artist, []), []);
        assert.deepEqual(albumCoverCandidates(albumKey, null, album, []), ['/album.jpg']);
        assert.equal(collectionIdentity({ id: 'legacy' }), 'legacy');
    });
    const calls = [];
    let status = 200, code = 20000, token = 'one';
    globalThis.localStorage = { getItem: () => token };
    globalThis.fetch = async (url, options) => {
        calls.push({ url, options });
        return new Response(JSON.stringify({ code, message: 'fixture', data: code === 20000 ? { info: artist, tracks: [], list: [artist, album] } : null }), { status });
    };
    await check('lists_preserve_producer_identity_fields', async () => {
        for (const data of [await apiClient.getAlbums(), await apiClient.getFeaturedAlbums()]) assert.deepEqual(data.list.map(collectionIdentity), [artistKey, albumKey]);
    });
    await check('typed_detail_uses_explicit_route_for_each_namespace', async () => {
        for (const key of [artistKey, albumKey]) {
            await apiClient.getAlbumDetail('冷漠', key);
            assert.ok(calls.at(-1).url.endsWith('/albums/by-id/' + key));
            assert.equal(calls.at(-1).options.cache, 'no-store');
        }
    });
    await check('legacy_names_are_encoded_and_prefix_is_not_guessed', async () => {
        for (const name of ['AC/DC ?#%', artistKey]) {
            await apiClient.getAlbumDetail(name);
            assert.ok(calls.at(-1).url.endsWith('/albums/' + encodeURIComponent(name)));
        }
    });
    await check('typed_missing_never_retries_legacy', async () => {
        code = 404; const before = calls.length;
        await assert.rejects(apiClient.getAlbumDetail('冷漠', artistKey), e => e.code === 404);
        assert.equal(calls.length, before + 1);
    });
    await check('legacy_ambiguity_retains_error_code', async () => {
        status = 409; code = 40901;
        await assert.rejects(apiClient.getAlbumDetail('冷漠'), e => e.status === 409 && e.code === 40901);
    });
    await check('account_switch_rejects_inflight_detail', async () => {
        status = 200; code = 20000;
        const request = apiClient.getAlbumDetail('冷漠', artistKey); token = 'two';
        await assert.rejects(request, e => e.reason === 'stale');
    });
    await check('shared_normalization_and_mobile_boundary_preserve_keys', async () => {
        for (const file of ['hooks/useAlbums.ts', 'components/Home.tsx']) {
            const source = await readFile(file, 'utf8');
            assert.match(source, /collectionId: \w+\.collectionId/);
            assert.match(source, /collectionType: \w+\.collectionType/);
        }
        const mobile = await readFile('components/mobile/MobileLayout.tsx', 'utf8');
        assert.match(mobile, /id: collectionIdentity\(album\)/);
        assert.match(mobile, /onPlayAlbum\(id, props.albums\?\.find/);
        const app = await readFile('hooks/useCollectionDetail.ts', 'utf8');
        assert.match(app, /getAlbumDetail\(id.id, id.collectionId\)/);
        assert.match(app, /e.code === 40901/);
        assert.match(app, /void albums.refresh\(\)/);
        assert.doesNotMatch(app, /\.\.\.data.info, id,/);
    });
    console.log(JSON.stringify({ passed: checks.length, checks, browser_started: false, listeners_started: false, scope: 'Opaque wire keys, mocked API and source wiring; no live API or UI acceptance' }));
} finally {
    globalThis.fetch = oldFetch; globalThis.localStorage = oldStorage;
    await loader.close(); Server.prototype.listen = listen;
}
