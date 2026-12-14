import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({ entryPoints: ['utils/playerSubscriptions.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { createPlayerSubscriptions } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const calls = [];
const initial = { currentTime: 0, duration: 200, currentSong: { id: 'A' }, playQueue: [{ id: 'A' }], isPlaying: true, volume: 1, playMode: 'sequence', isBuffering: false, bufferState: { phase: 'playing' }, analyser: null, handleSeek: t => calls.push(['old', t]) };
const store = createPlayerSubscriptions(initial), actions = store.actions;
const notices = { progress: 0, state: 0, queue: 0 };
const unsub = [store.subscribeProgress(() => notices.progress++), store.subscribeState(() => notices.state++), store.subscribeQueue(() => notices.queue++)];
const state = store.getState(), queue = store.getQueue();
for (let t = 1; t <= 100; t++) store.publish({ ...initial, currentTime: t, handleSeek: time => calls.push(['latest-' + t, time]) });
assert.deepEqual(notices, { progress: 100, state: 0, queue: 0 });
assert.equal(store.actions, actions); assert.equal(store.getState(), state); assert.equal(store.getQueue(), queue);
assert.equal(store.reader.currentTime, 100); store.actions.handleSeek(11); assert.deepEqual(calls, [['latest-100', 11]]);
store.publish({ ...initial, currentTime: 100, currentSong: { id: 'B' }, playQueue: [{ id: 'B' }] });
assert.deepEqual(notices, { progress: 100, state: 1, queue: 1 });
assert.equal(store.getState().currentSong.id, 'B'); assert.equal(store.getQueue().playQueue[0].id, 'B');
let atomic;
const remove = store.subscribeState(() => { atomic = store.getQueue().playQueue; });
store.publish({ ...initial, currentSong: null, playQueue: [], isPlaying: false, currentTime: 0 });
assert.deepEqual(atomic, []); assert.equal(store.getProgress().currentTime, 0);
remove(); unsub.forEach(fn => fn()); const before = { ...notices };
store.publish({ ...initial, currentTime: 55 }); assert.deepEqual(notices, before);
// Exercise the production hook routing too; React's subscription adapter is a
// deterministic fixture, not a claim about DOM rendering/scheduling.
const subscriptions = [], notifications = [];
globalThis.__subscriptionStore = createPlayerSubscriptions(initial);
globalThis.__subscriptionHook = (subscribe, get) => {
    const i = subscriptions.length; notifications[i] = 0;
    subscriptions.push(subscribe(() => { notifications[i]++; })); return get();
};
try {
    const hooksBundle = await build({ entryPoints: ['hooks/usePlayerSubscriptions.ts'], bundle: true, write: false, platform: 'node', format: 'esm', plugins: [{ name: 'hook-routing-fixtures', setup(b) {
        b.onResolve({ filter: /^react$|\/contexts\/PlayerContext$/ }, a => ({ path: a.path, namespace: 'fixture' }));
        b.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: path === 'react' ? 'export const useMemo=fn=>fn();export const useSyncExternalStore=(...a)=>globalThis.__subscriptionHook(...a);' : 'export const usePlayerStore=()=>globalThis.__subscriptionStore;', loader: 'js' }));
    } }] });
    const hooks = await import('data:text/javascript;base64,' + Buffer.from(hooksBundle.outputFiles[0].text).toString('base64'));
    const a = hooks.usePlayerActions(); assert.equal(subscriptions.length, 0);
    hooks.usePlayerShell(); hooks.usePlayerProgress(); hooks.usePlayerQueue();
    for (let t = 1; t <= 100; t++) globalThis.__subscriptionStore.publish({ ...initial, currentTime: t });
    assert.deepEqual(notifications, [0, 100, 0]); assert.equal(hooks.usePlayerActions(), a);
} finally { subscriptions.forEach(fn => fn()); delete globalThis.__subscriptionStore; delete globalThis.__subscriptionHook; }
console.log(JSON.stringify({ passed: 7, progress_updates: 100, progress_notifications: 100, state_notifications_during_progress: 0, queue_notifications_during_progress: 0, action_hook_subscriptions: 0, action_reference_changes: 0, checks: ['selective notifications', 'cached snapshots', 'stable actions invoke latest implementation', 'track and queue delivery', 'atomic reset snapshots', 'unsubscribe', 'production hook routing: actions subscribe to none; shell/state and queue receive zero progress notices'], browser_started: false, scope: 'Actual production store and hook routing with deterministic subscription adapter; notification counts, no React DOM render claim' }));
