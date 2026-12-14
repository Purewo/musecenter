import assert from 'node:assert/strict';
import { build, transform } from 'esbuild';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const checks = [];
async function load(path, plugins = []) {
    const result = await build({ entryPoints: [path], bundle: true, write: false, platform: 'node', format: 'esm', tsconfigRaw: { compilerOptions: { jsx: 'react' } }, plugins });
    return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
}
const { toggleFavoriteForPlayback, playbackContext, createBackgroundSubscription } = await load('utils/playbackInteractions.ts');
const { createPlayerSubscriptions } = await load('utils/playerSubscriptions.ts');
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const A = { id: 'A', title: 'old', coverUrl: '/old' }, B = { id: 'B', title: 'new', coverUrl: '/new' };
let current = A, valid = true, delayedUpdater;
const dependencies = pending => ({ toggleLike: () => pending.promise, isCurrent: () => valid, setCurrentSong: update => { current = update(current); } });
let p = deferred(); let request = toggleFavoriteForPlayback(A, dependencies(p));
current = B; p.resolve({ success: true, isFavorite: true }); await request;
assert.equal(current, B); checks.push('late favorite A leaves B and metadata intact');
p = deferred(); request = toggleFavoriteForPlayback(A, dependencies(p));
current = { ...A, title: 'edited', coverUrl: '/edited', artist: 'edited' }; const edited = current;
p.resolve({ success: true, isFavorite: false }); assert.equal(await request, false);
assert.deepEqual(current, { ...edited, isFavorite: false }); checks.push('same-song response merges only favorite field');
p = deferred(); request = toggleFavoriteForPlayback(A, dependencies(p)); valid = false; current = B;
p.resolve({ success: true, isFavorite: true }); assert.equal(await request, null); assert.equal(current, B);
checks.push('invalidated session ignores response');
valid = true; p = deferred(); request = toggleFavoriteForPlayback(A, { ...dependencies(p), setCurrentSong: update => { delayedUpdater = update; } });
p.resolve({ success: true, isFavorite: true }); await request; valid = false;
assert.equal(delayedUpdater(A), A); checks.push('session rechecked inside deferred React updater');
valid = true; p = deferred(); request = toggleFavoriteForPlayback(A, dependencies(p));
p.resolve({ success: false }); assert.equal(await request, null); checks.push('failed request does not mutate player');
const { createAccountSession } = await load('utils/accountSession.ts', [{ name: 'offline-api', setup(b) {
    b.onResolve({ filter: /\/apiClient$/ }, () => ({ path: 'api', namespace: 'offline' }));
    b.onLoad({ filter: /.*/, namespace: 'offline' }, () => ({ contents: 'export const apiClient={};export const TOKEN_KEY="unused";export const getBackendBaseUrl=()=>"/api";' }));
} }]);
for (const change of [{ backend: 'https://two.example', token: 'one' }, { backend: 'https://one.example', token: 'two' }]) {
    let context = { backend: 'https://one.example', token: 'one' };
    const session = createAccountSession(() => context, async () => ({ user: { id: context.token } }));
    const auth = await session.ensure();
    current = B; p = deferred();
    request = toggleFavoriteForPlayback(A, { ...dependencies(p), isCurrent: () => session.isCurrent(auth) });
    context = change; await session.ensure();
    p.resolve({ success: true, isFavorite: true }); assert.equal(await request, null); assert.equal(current, B);
}
checks.push('real account session rejects old backend and token responses');
for (const source of [[B, A], [A, B]]) {
    assert.equal(playbackContext(A, source, [A]), source);
    assert.equal(playbackContext(A, source, [A])[1], source[1]);
}
const fallback = [B, A]; assert.equal(playbackContext(A, undefined, fallback), fallback);
assert.equal(playbackContext(A, null, fallback), fallback);
assert.deepEqual(playbackContext(A, [], fallback), [A]); assert.deepEqual(playbackContext(A, undefined, []), [A]);
checks.push('search/playlist queue order retained; missing and explicit empty contexts defined');
const initial = { currentSong: A, currentTime: 0, duration: 180, playQueue: [A, B], bufferState: { phase: 'playing' }, analyser: null, isPlaying: true, volume: 1 };
const store = createPlayerSubscriptions(initial), background = createBackgroundSubscription(store);
let notifications = 0; const unsub = background.subscribe(() => { notifications++; }); const before = background.getSnapshot();
for (let i = 1; i <= 100; i++) store.publish({ ...initial, currentTime: i });
store.publish({ ...initial, playQueue: [B, A], volume: 0.5 });
assert.equal(background.getSnapshot(), before); assert.equal(notifications, 0);
for (const patch of [{ currentSong: B }, { analyser: {} }, { bufferState: { phase: 'loading' } }]) {
    const n = notifications; store.publish({ ...initial, ...patch }); assert.equal(notifications, n + 1);
}
unsub(); checks.push('background: 100 progress, queue and volume changes give zero notifications; required fields notify');

// Real React SSR exercises production JSX and callbacks. Leaf modules and the
// provider boundary are fixtures; this does not establish effects/DOM timing.
globalThis.__qualityReact = React; globalThis.__qualityPlayer = { ...initial, handlePlayNext() {} };
globalThis.__qualityLeaves = {};
const plugin = { name: 'quality-leaves', setup(b) {
    b.onResolve({ filter: /^(react|framer-motion)$|\/(usePlayerSubscriptions|ToastContext|Home|RecentlyPlayed|PlaylistDetail|CloudDisk|LocalDownloads|SearchResults|AccountCollectionStatus|ProfileSongCollection|MobileLibrary|SongContextMenu|SongInfoModal|ShareModal|MetadataEditModal|ConfirmModal|albumCover)$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ loader: 'js', contents: {
        react: 'export default globalThis.__qualityReact;',
        'framer-motion': 'const R=globalThis.__qualityReact; export const motion={div:p=>R.createElement("div",null,p.children)};export const AnimatePresence=p=>p.children;',
        usePlayerSubscriptions: 'export const usePlayerShell=()=>globalThis.__qualityPlayer;',
        ToastContext: 'export const useToast=()=>({showToast(){}});',
        albumCover: 'export const collectionIdentity=x=>x.collectionId||x.id;',
    }[path] || `export const ${path}=p=>{globalThis.__qualityLeaves['${path}']=p;return globalThis.__qualityReact.createElement('span',null,'${path}');};` }));
} };
try {
    const { ViewContainer } = await load('components/layout/ViewContainer.tsx', [plugin]);
    for (const playing of [true, false]) for (const [view, leaf] of [['PLAYLIST_DETAIL','PlaylistDetail'],['FRESH_ARRIVALS','PlaylistDetail'],['CLOUD_DISK','CloudDisk'],['SEARCH_RESULT','SearchResults']]) {
        globalThis.__qualityPlayer = { ...initial, isPlaying: playing };
        let menuArgs;
        const props = { currentView: view, sortedSongs: [B,A], freshSongs: [], playlists: { getPlaylist: () => ({ id: 'p' }) }, webDavLibrary: {}, uploads: {}, handleContextMenu(...args) { menuArgs = args; }, handlePlaySong() {} };
        renderToStaticMarkup(React.createElement(ViewContainer, props));
        assert.equal(globalThis.__qualityLeaves[leaf].currentSongId, 'A'); assert.equal(globalThis.__qualityLeaves[leaf].isPlaying, playing);
        const source = [A,B], event = {};
        globalThis.__qualityLeaves[leaf].onContextMenu(event, A, source);
        assert.deepEqual(menuArgs, [event, A, view === 'SEARCH_RESULT' || view === 'CLOUD_DISK' ? source : props.sortedSongs]);
    }
    checks.push('real React SSR: four desktop list entries receive live track and playing/paused props');
    const { AppOverlays } = await load('components/app/AppOverlays.tsx', [plugin]);
    for (const mobile of [false,true]) for (const context of [[B,A], [], null]) {
        let args;
        renderToStaticMarkup(React.createElement(AppOverlays, { overlays: { contextMenu: { isOpen: true, song: A, context }, infoModalState: {}, shareModalState: {}, metadataModalState: {} }, generation: 1, isMobile: mobile, playlists: { playlists: [] }, deletePlaylistState: {}, handlePlaySong: (...values) => { args = values; } }));
        globalThis.__qualityLeaves.SongContextMenu.onPlay();
        assert.deepEqual(args, [A, false, context ?? undefined]);
        assert.deepEqual(playbackContext(A, args[2], [A,B]), context === null ? [A,B] : context.length ? context : [A]);
    }
    checks.push('real React SSR: desktop/mobile menu callback preserves supplied, empty and absent queues');
} finally { for (const name of ['__qualityReact','__qualityPlayer','__qualityLeaves']) delete globalThis[name]; }
// Syntax/import bundling limited to changed production entry points; no build.
for (const path of ['App.tsx','components/NowPlayingBackgrounds.tsx','components/SearchResults.tsx','components/app/AppOverlays.tsx','components/layout/ViewContainer.tsx','components/layout/MainLayout.tsx','components/mobile/MobileLayout.tsx','components/mobile/MobileSearchResults.tsx','hooks/usePlayerSubscriptions.ts','utils/playbackInteractions.ts','types.ts']) {
    await transform(readFileSync(path, 'utf8'), { loader: path.endsWith('tsx') ? 'tsx' : 'ts', sourcefile: path });
}
checks.push('syntax transform of eleven changed production files');
console.log(JSON.stringify({ passed: checks.length, checks, browser_started: false, limitations: 'Pure production helpers/store plus actual React static SSR with leaf/provider fixtures; no mounted React effect lifecycle, DOM, media or live API verification.' }));
