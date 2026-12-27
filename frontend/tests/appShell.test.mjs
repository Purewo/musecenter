import assert from 'node:assert/strict';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Server } from 'node:net';
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('Listeners forbidden'); };
const savedWindow = globalThis.window, savedStorage = globalThis.localStorage;
globalThis.localStorage = { getItem: () => 'fixture' };
globalThis.window = new EventTarget();
const checks = [];
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
async function load(path, overlays = false) {
    const output = await build({ entryPoints: [path], bundle: true, write: false, platform: 'node', format: 'esm', loader: { '.css': 'empty' }, tsconfigRaw: { compilerOptions: { jsx: 'react' } }, plugins: [{ name: 'shell-fixtures', setup(b) {
        b.onResolve({ filter: /^react$|\/(apiClient|songMetadataUpdates|useSongMetadataUpdates|SongContextMenu|SongInfoModal|ShareModal|MetadataEditModal|ConfirmModal|SettingsModal|SettingsNavigationContext)$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'fixture' }));
        b.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ loader: 'js', contents: {
            react: overlays ? 'export default globalThis.__shellReact;' : 'export const useState=(...a)=>globalThis.__shellHooks.state(...a),useRef=(...a)=>globalThis.__shellHooks.ref(...a),useEffect=(...a)=>globalThis.__shellHooks.effect(...a);',
            apiClient: 'export const TOKEN_KEY="fixture";export const getBackendBaseUrl=()=>"/api";export const apiClient={getAlbumDetail:(...a)=>globalThis.__shellAPI(...a)};export const mapApiSongToSong=x=>x;export const resolveFileUrl=x=>x||"";',
            SettingsNavigationContext: 'export const useSettingsNavigation=()=>globalThis.__shellSettings;',
            songMetadataUpdates: 'export const songMetadataUpdates={getContext:()=>globalThis.__shellContext,reconcile:x=>globalThis.__shellReconcile(x)};',
            useSongMetadataUpdates: 'export const useSongMetadataUpdates=fn=>{globalThis.__shellMetadata=fn;};',
        }[path] || `export const ${path}=props=>{globalThis.__shellRendered['${path}']=props;return globalThis.__shellReact.createElement('span',null,'${path}');};` }));
    } }] });
    return import('data:text/javascript;base64,' + Buffer.from(output.outputFiles[0].text).toString('base64'));
}
function harness(hook, args) {
    const cells = []; let at = 0, jobs = [];
    globalThis.__shellHooks = {
        state(value) { const i = at++; if (!(i in cells)) cells[i] = typeof value === 'function' ? value() : value; return [cells[i], v => { cells[i] = typeof v === 'function' ? v(cells[i]) : v; }]; },
        ref(value) { const i = at++; return cells[i] ||= { current: value }; },
        effect(fn, deps) { const i = at++, prev = cells[i]; if (!prev || deps.some((d, n) => !Object.is(d, prev.deps[n]))) jobs.push(() => { prev?.cleanup?.(); cells[i] = { deps, cleanup: fn() }; }); },
    };
    return { render() { at = 0; const result = hook(args); const run = jobs; jobs = []; run.forEach(fn => fn()); return result; }, dispose() { cells.forEach(c => c?.cleanup?.()); } };
}
try {
    globalThis.__shellContext = 'account-one'; globalThis.__shellReconcile = x => x;
    const { useCollectionDetail } = await load('hooks/useCollectionDetail.ts');
    const pending = []; let loaded = 0;
    globalThis.__shellAPI = (id, key) => { const p = deferred(); pending.push({ id, key, ...p }); return p.promise; };
    const a = { id: 'same', collectionId: 'v1.WyJhcnRpc3QiLCLlhrfmvKAiXQ', coverUrl: '/a.jpg' }, b = { id: 'same', collectionId: 'v1.WyJhbGJ1bSIsIuWGt-a8oCJd', coverUrl: '/b.jpg' };
    const h = harness(useCollectionDetail, { albums: { albums: [a, b], refresh: async () => {} }, onStart() {}, onLoaded() { loaded++; }, showToast() {} });
    let detail = h.render(); const pa = detail.handleAlbumNavigate(a.collectionId, a), pb = detail.handleAlbumNavigate(b.collectionId, b);
    pending[1].resolve({ info: b, tracks: [] }); await pb; pending[0].resolve({ info: a, tracks: [] }); await pa;
    detail = h.render(); assert.equal(detail.activeAlbum.info.collectionId, b.collectionId); assert.equal(detail.activeAlbum.info.coverUrl, b.coverUrl); assert.equal(loaded, 1); checks.push('actual collection hook rejects late A after B and preserves preview');
    const accountRequest = detail.handleAlbumNavigate(a.collectionId, a); globalThis.__shellContext = 'account-two'; pending[2].resolve({ info: a, tracks: [] }); await accountRequest; assert.equal(loaded, 1); checks.push('account context invalidates late detail');
    detail = h.render(); const leave = detail.handleAlbumNavigate(a.collectionId, a); detail.invalidate(); pending[3].resolve({ info: a, tracks: [] }); await leave; assert.equal(loaded, 1); checks.push('navigation invalidates late detail');
    detail = h.render(); const valid = detail.handleAlbumNavigate(b.collectionId, b); pending[4].resolve({ info: b, tracks: [{ id: '1', coverUrl: '/original', coverState: 'original' }] }); await valid;
    detail = h.render(); globalThis.__shellReconcile = x => ({ ...x, coverUrl: '', coverState: 'cleared' }); globalThis.__shellMetadata({ kind: 'saved' }); detail = h.render(); assert.equal(detail.activeAlbum.info.coverUrl, '');
    pending[5].resolve({ info: { ...b, coverUrl: null }, tracks: [{ id: '1', coverUrl: '', coverState: 'cleared' }] }); await Promise.resolve(); await Promise.resolve(); detail = h.render(); assert.deepEqual(detail.activeAlbum.info.coverCandidates, []); checks.push('metadata reconciliation and cleared cover survive refresh');
    const dispose = detail.handleAlbumNavigate(a.collectionId, a); h.dispose(); pending[6].resolve({ info: a, tracks: [] }); await dispose; assert.equal(loaded, 3); checks.push('unmount invalidates pending request');
    const { useAppNavigation } = await load('hooks/useAppNavigation.ts');
    const nav = harness(useAppNavigation); let n = nav.render(), invalidations = 0, playlist;
    const services = { invalidateCollection() { invalidations++; }, setActiveAlbum() {}, history: { refresh() {} }, playlists: { fetchPlaylistDetails(id) { playlist = id; } } };
    n.bind(services).handlePlaylistNavigate('playlist-1'); n = nav.render(); assert.equal(n.activePlaylistId, 'playlist-1'); assert.equal(playlist, 'playlist-1');
    n.bind(services).handleSearch('artist query', { kind: 'search', q: 'artist query' }); n = nav.render(); assert.equal(n.committedSearchQuery, 'artist query'); assert.equal(invalidations, 2); nav.dispose(); checks.push('actual navigation hook preserves playlist and search routing');
    const { useAppOverlays } = await load('hooks/useAppOverlays.ts');
    const ov = harness(useAppOverlays, 1); let o = ov.render(); o.setInfoModalState({ isOpen: true, song: { id: '1' } }); globalThis.__shellMetadata({ kind: 'saved' }); o = ov.render(); assert.equal(o.infoModalState.song.coverState, 'cleared'); globalThis.__shellMetadata({ kind: 'reset' }); o = ov.render(); assert.equal(o.infoModalState.isOpen, false); ov.dispose(); checks.push('actual overlay owner reconciles metadata and resets account data');
    globalThis.__shellReact = React;
    const { AppOverlays } = await load('components/app/AppOverlays.tsx', true);
    for (const mobile of [false, true]) {
        globalThis.__shellRendered = {}; let closed = false, settingsClosed = false;
        globalThis.__shellSettings = { isSettingsOpen: true, onCloseSettings() { settingsClosed = true; } };
        const props = { overlays: { ...o, contextMenu: { isOpen: true, song: { id: '1' }, x: 2, y: 3 }, setContextMenu() { closed = true; } }, generation: 1, isMobile: mobile, player: {}, syncWithFavorites: x => x, showToast() {}, downloads: {}, playlists: { playlists: [] }, openCreateModal() {}, currentView: 'HOME', activePlaylistId: null, webDavLibrary: {}, handleToggleLike() {}, handlePlaySong() {}, deletePlaylistState: { isOpen: false }, closeModals() {}, executeDeletePlaylist() {} };
        const markup = renderToStaticMarkup(React.createElement(AppOverlays, props)); assert.match(markup, /SongContextMenu/); assert.equal(globalThis.__shellRendered.SongContextMenu.isMobile, mobile); globalThis.__shellRendered.SongContextMenu.onClose(); assert.equal(closed, true);
        assert.match(markup, /SettingsModal/); globalThis.__shellRendered.SettingsModal.onClose(); assert.equal(settingsClosed, true);
    }
    checks.push('one real overlay renderer preserves desktop and mobile callbacks under static SSR');
    console.log(JSON.stringify({ passed: checks.length, checks, browser_started: false, listeners_started: false, scope: 'Production hooks with deterministic React-hook/API fixtures and production overlay JSX with static SSR leaf fixtures; no DOM or live API' }));
} finally {
    Server.prototype.listen = listen; globalThis.window = savedWindow; globalThis.localStorage = savedStorage;
    for (const key of ['__shellHooks','__shellAPI','__shellContext','__shellReconcile','__shellMetadata','__shellSettings','__shellReact','__shellRendered']) delete globalThis[key];
}
