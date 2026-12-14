import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Module loader only. No browser, HTTP listener, real account, or storage request.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = new EventTarget();
globalThis.location = { origin: 'https://fixture.example' };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [];
const check = (name, fn) => { fn(); checks.push({ name, status: 'passed' }); };
try {
    const { ProfileCollectionGrid, collectionCaption } = await loader.ssrLoadModule('/components/profile/ProfileCollectionGrid.tsx');
    const { AccountCollectionStatus } = await loader.ssrLoadModule('/components/profile/AccountCollectionStatus.tsx');
    const { ProfileSongCollection } = await loader.ssrLoadModule('/components/profile/ProfileSongCollection.tsx');
    const { LocalDownloads } = await loader.ssrLoadModule('/components/LocalDownloads.tsx');
    const keys = ['favorites', 'playlists', 'history', 'downloads', 'cloud'];
    const state = (status, count = null) => ({ status, count, error: status === 'error' ? 'Fixture request failed' : null, reason: null });
    const callbacks = [], props = { collections: Object.fromEntries(keys.map(k => [k, state('ready', 0)])), onNavigate: k => callbacks.push(k), onRetry: () => callbacks.push('retry'), onRetryIdentity: () => callbacks.push('identity') };
    const markup = p => renderToStaticMarkup(React.createElement(ProfileCollectionGrid, p));
    const buttons = p => ProfileCollectionGrid(p).props.children[0].props.children[0];
    check('real_zero_full_totals_and_sixth_purchase_preserved', () => {
        props.collections.favorites = state('ready', 125);
        const html = markup(props);
        assert.match(html, /我喜欢的音乐，125/);
        assert.match(html, /我的歌单，0/);
        assert.match(html, /已购/);
        assert.equal(buttons(props).length, 5);
        assert.ok(!/>(492|1000|292)</.test(html));
    });
    check('first_five_ready_buttons_dispatch_the_matching_key', () => {
        callbacks.length = 0;
        buttons(props).forEach(button => { assert.equal(button.props.type, 'button'); button.props.onClick(); });
        assert.deepEqual(callbacks, keys);
    });
    check('loading_error_unauthenticated_and_unavailable_are_never_zero', () => {
        for (const status of ['loading', 'error', 'not_authenticated', 'unavailable']) {
            assert.notEqual(collectionCaption(state(status)), '0');
            const p = { ...props, collections: Object.fromEntries(keys.map(k => [k, state(status)])) };
            const html = markup(p);
            assert.ok(!html.includes('我喜欢的音乐，0'));
            assert.equal(buttons(p)[0].props.disabled, status === 'loading');
        }
    });
    check('failure_retries_identity_and_unavailable_opens_explained_list', () => {
        callbacks.length = 0;
        const p = { ...props, collections: { ...props.collections, favorites: state('error'), history: state('not_authenticated'), cloud: state('unavailable') } };
        const tiles = buttons(p); tiles[0].props.onClick(); tiles[2].props.onClick(); tiles[4].props.onClick();
        assert.deepEqual(callbacks, ['retry', 'identity', 'cloud']);
        assert.match(markup(p), /云盘为共享视图/);
        assert.match(markup(p), /无法确认的浏览器交接不计入/);
    });
    check('mobile_uses_same_five_tiles_without_adding_purchase_entry', () => {
        const html = markup({ ...props, includePurchased: false });
        assert.ok(!html.includes('已购'));
        assert.equal((html.match(/type="button"/g) || []).length, 5);
    });
    check('failure_and_unsupported_save_explanations_are_distinct_from_empty', () => {
        const html = renderToStaticMarkup(React.createElement(AccountCollectionStatus, { state: state('error'), onRetry() {} }));
        assert.match(html, /role="alert"/); assert.match(html, /Fixture request failed/);
        assert.equal(AccountCollectionStatus({ state: state('ready', 0), onRetry() {} }), null);
        const unsupported = renderToStaticMarkup(React.createElement(AccountCollectionStatus, { state: { ...state('unavailable'), reason: 'SAVE_CONFIRMATION_UNSUPPORTED' }, onRetry() {} }));
        assert.match(unsupported, /浏览器无法确认文件保存/);
    });
    check('existing_favorite_and_history_lists_receive_total_pagination_and_playback', () => {
        const more = () => {}, retry = () => {}, manager = { songs: [{ id: 'fixture' }], total: 125, hasMore: true, isLoading: false, isLoadingMore: false, error: null, refresh() {}, loadMore: more };
        const p = { kind: 'favorites', state: state('ready', 125), manager, onRetry: retry, currentSongId: 'fixture', isPlaying: true, onPlay() {}, onContextMenu() {}, onToggleLike() {}, onBack() {} };
        const favorite = ProfileSongCollection(p).props.children[1].props.children;
        assert.equal(favorite.props.playlist.trackCount, 125);
        assert.equal(favorite.props.onLoadMore, more); assert.equal(favorite.props.hasMore, true);
        assert.equal(favorite.props.currentSongId, 'fixture'); assert.equal(favorite.props.isPlaying, true);
        const history = ProfileSongCollection({ ...p, kind: 'history' });
        assert.equal(history.props.total, 125); assert.equal(history.props.onLoadMore, more);
        const failure = ProfileSongCollection({ ...p, state: state('error') });
        assert.equal(failure.props.onRetry, retry);
    });
    check('download_view_only_lists_confirmed_records_and_labels_unverified_handoffs', () => {
        const song = title => ({ id: title, title, artist: 'Fixture', album: '', duration: 0, coverUrl: '' });
        const p = { downloads: [
            { id: 'saved', song: song('Confirmed fixture'), status: 'completed', confirmation: 'file_system_access_close' },
            { id: 'legacy', song: song('Legacy flag fixture'), status: 'completed' },
            { id: 'handoff', song: song('Unverified fixture'), status: 'unverified', progress: 0 },
        ], uploads: [], initialTab: 'downloaded', confirmedState: state('ready', 1), onRetryDownloads() {}, onPause() {}, onResume() {}, onRemoveDownload() {}, onPlay() {}, onClearCompletedDownloads() {}, onStartUpload() {}, onRemoveUpload() {}, onClearCompletedUploads() {} };
        const html = renderToStaticMarkup(React.createElement(LocalDownloads, p));
        assert.match(html, /Confirmed fixture/); assert.ok(!html.includes('Legacy flag fixture')); assert.ok(!html.includes('Unverified fixture'));
        assert.ok(!html.includes('播放全部')); assert.match(html, /已确认保存的记录/);
        const active = renderToStaticMarkup(React.createElement(LocalDownloads, { ...p, initialTab: 'downloading' }));
        assert.match(active, /保存未确认/); assert.match(active, /Unverified fixture/);
        const unavailable = renderToStaticMarkup(React.createElement(LocalDownloads, { ...p, confirmedState: { ...state('unavailable'), reason: 'SAVE_CONFIRMATION_UNSUPPORTED' } }));
        assert.match(unavailable, /浏览器无法确认文件保存/); assert.ok(!unavailable.includes('暂无已确认保存记录')); assert.ok(!unavailable.includes('Confirmed fixture'));
    });
    const evidence = { passed: checks.length, checks, scope: 'React static markup and direct pure component callback/prop checks; synthetic values, no DOM/browser/HTTP listener', browser_started: false };
    if (process.env.PROFILE_UI_TEST_OUTPUT) await writeFile(process.env.PROFILE_UI_TEST_OUTPUT, JSON.stringify(evidence, null, 2));
    console.log(JSON.stringify({ passed: checks.length, browser_started: false }));
} finally { await loader.close(); }
