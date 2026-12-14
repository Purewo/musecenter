// Execute the real provider/store/keyboard boundary with deterministic React
// lifecycle fixtures. No DOM, browser scheduling or native audio claims.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
const saved = { window: globalThis.window, provider: globalThis.__providerFixture };
let refs = [], cursor = 0, effects = [], cleanups = [], keyListener;
const jsx = (type, props, ...children) => ({ type, props: { ...props, children } });
globalThis.window = { addEventListener(type, fn) { assert.equal(type, 'keydown'); keyListener = fn; }, removeEventListener(type, fn) { assert.equal(keyListener, fn); keyListener = null; } };
const calls = [], actionNames = ['setCurrentSong','setIsPlaying','setPlayQueue','handlePlaySong','handlePlayNext','handlePlayNextBatch','handleAddToQueue','handleNext','handlePrev','togglePlayMode','handleSeek','handleVolumeChange','handleRemoveFromQueue','handleClearQueue'];
const make = version => Object.fromEntries(actionNames.map(name => [name, (...args) => { calls.push({ version, name, args }); return version; }]));
const audioRefA = { current: {} }, audioRefB = { current: {} }, audioEventsA = { onEnded() {} }, audioEventsB = { onEnded() {} };
const engine = { ...make('first'), currentSong: { id: 'A' }, isPlaying: true, volume: 1, playMode: 'sequence', currentTime: 1, duration: 100, playQueue: [{ id: 'A' }], audioRefA, audioRefB, audioEventsA, audioEventsB };
globalThis.__providerFixture = {
    value: engine,
    react: { createElement: jsx, createContext: () => ({ Provider: 'Provider' }), useContext() {},
        useRef(value) { return refs[cursor++] ||= { current: value }; },
        useLayoutEffect(fn) { effects.push(fn); }, useEffect(fn) { effects.push(fn); } },
};
async function load(entry) {
    const result = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node', format: 'esm', tsconfigRaw: { compilerOptions: { jsx: 'react' } }, plugins: [{ name: 'provider-boundary', setup(b) {
        b.onResolve({ filter: /^react$|\/hooks\/usePlayer$|\/hooks\/usePlayerSubscriptions$/ }, a => ({ path: a.path, namespace: 'fixture' }));
        b.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ loader: 'js', contents: path === 'react'
            ? 'const R=globalThis.__providerFixture.react;export default R;export const {createContext,useContext,useRef,useLayoutEffect,useEffect}=R;'
            : path.endsWith('/usePlayer') ? 'export const usePlayer=()=>globalThis.__providerFixture.value;'
            : 'export const usePlayerShell=()=>({}),usePlayerProgress=()=>({}),usePlayerQueue=()=>({}),usePlayerReader=()=>({});' }));
    } }] });
    return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
}
const checks = [];
try {
    const { PlayerProvider } = await load('contexts/PlayerContext.tsx');
    const child = {}; const render = () => { cursor = 0; return PlayerProvider({ children: child }); };
    const commit = () => { const jobs = effects; effects = []; jobs.forEach(fn => { const cleanup = fn(); if (cleanup) cleanups.push(cleanup); }); };
    let tree = render(); commit(); const store = tree.props.value;
    assert.equal(tree.props.children[0], child);
    assert.deepEqual(tree.props.children.slice(1).map(x => x.props.ref), [audioRefA, audioRefB]);
    assert.equal(tree.props.children[1].props.onEnded, audioEventsA.onEnded);
    checks.push('provider retains stable child identity and both original audio refs/events');
    let stateNotices = 0, queueNotices = 0;
    const stopState = store.subscribeState(() => stateNotices++), stopQueue = store.subscribeQueue(() => queueNotices++);
    globalThis.__providerFixture.value = { ...engine, ...make('discarded'), currentTime: 40 };
    render(); effects = []; // discarded render must not publish
    assert.equal(store.reader.currentTime, 1); assert.equal(store.actions.handleSeek(4), 'first');
    checks.push('discarded provider render cannot publish actions or progress');
    globalThis.__providerFixture.value = { ...engine, ...make('committed'), currentTime: 40 };
    tree = render(); commit(); assert.equal(tree.props.value, store);
    assert.equal(stateNotices, 0); assert.equal(queueNotices, 0);
    for (const name of actionNames) { const arg = {}; assert.equal(store.actions[name](arg), 'committed'); assert.equal(calls.at(-1).args[0], arg); }
    checks.push('all fourteen stable actions forward latest committed implementation and argument');
    refs = []; cursor = 0;
    const { useKeyboardShortcuts } = await load('hooks/useKeyboardShortcuts.ts');
    useKeyboardShortcuts(store.reader, { showToast() {}, togglePlayPause() {}, closeOverlays() {} }); commit();
    const key = code => keyListener({ code, target: { tagName: 'DIV' }, preventDefault() {} });
    key('ArrowRight'); assert.equal(calls.at(-1).args[0], 45);
    globalThis.__providerFixture.value = { ...globalThis.__providerFixture.value, currentTime: 80, playQueue: [{ id: 'B' }] };
    // Keep provider's own ref while the keyboard fixture owns separate refs.
    refs = [{ current: store }]; render(); commit(); key('ArrowLeft'); assert.equal(calls.at(-1).args[0], 75);
    assert.equal(store.reader.playQueue[0].id, 'B'); assert.equal(queueNotices, 1);
    checks.push('keyboard relative seek and imperative queue read see latest commit without shell progress subscription');
    let atomic;
    const removeAtomic = store.subscribeState(() => { atomic = [store.getQueue().playQueue, store.getProgress().currentTime]; });
    globalThis.__providerFixture.value = { ...engine, currentSong: null, isPlaying: false, playQueue: [], currentTime: 0 };
    render(); commit(); assert.deepEqual(atomic, [[], 0]);
    removeAtomic(); stopState(); stopQueue(); const notices = [stateNotices, queueNotices];
    store.publish(engine); assert.deepEqual([stateNotices, queueNotices], notices);
    checks.push('provider account reset publishes atomic queue/progress and unsubscribe removes listeners');
    const app = await readFile('App.tsx', 'utf8');
    assert.match(app, /useKeyboardShortcuts\(playerReader, shortcutActions\)/);
    assert.equal((app.match(/\{sharedOverlays\}/g) || []).length, 2);
    checks.push('actual desktop/mobile App wiring uses imperative keyboard reader and shared overlay renderer');
    console.log(JSON.stringify({ passed: checks.length, checks, browser_started: false, scope: 'Production provider/store/keyboard with lifecycle fixtures; no React DOM scheduling/native audio acceptance' }));
} finally {
    cleanups.forEach(fn => fn()); assert.equal(keyListener, null);
    globalThis.window = saved.window; globalThis.__providerFixture = saved.provider;
}
