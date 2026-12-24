// Pure Node tests: no browser, server or timers are launched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('./sleepTimer.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { createSleepTimer } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
function fixture() {
    let now = 1000, gain = 1, pauses = 0, state;
    const timer = createSleepTimer({ now: () => now, gain: x => gain = x,
        pause: () => pauses++, publish: x => state = x });
    return { timer, advance: ms => now += ms, get gain() { return gain; },
        get pauses() { return pauses; }, get state() { return state; } };
}
test('presets and integer limits; invalid values leave existing timer intact', () => {
    const f = fixture();
    for (const minutes of [1, 15, 30, 45, 60, 180]) {
        assert.equal(f.timer.startMinutes(minutes), true);
        assert.equal(f.state.remainingSeconds, minutes * 60);
    }
    const previous = f.state;
    for (const value of [0, 181, 1.5, NaN, Infinity, '15']) assert.equal(f.timer.startMinutes(value), false);
    assert.equal(f.state, previous);
});
test('late background callback expires from deadline exactly once, even during pause', () => {
    const f = fixture(); f.timer.startMinutes(1); f.advance(90000);
    assert.equal(f.timer.tick(), true); assert.equal(f.pauses, 1);
    assert.equal(f.gain, 1); assert.equal(f.state.mode, 'off');
    f.timer.tick(); f.timer.ended(); assert.equal(f.pauses, 1);
});
test('last five seconds fade; cancellation restores gain without pausing', () => {
    const f = fixture(); f.timer.startMinutes(1); f.advance(57500); f.timer.tick();
    assert.equal(f.gain, .5); assert.equal(f.state.remainingSeconds, 3);
    f.timer.cancel(); assert.equal(f.gain, 1); f.advance(10000); f.timer.tick(); assert.equal(f.pauses, 0);
});
test('reset during fade discards old deadline; mode switch restores gain', () => {
    const f = fixture(); f.timer.startMinutes(1); f.advance(59000); f.timer.tick();
    f.timer.startMinutes(30); assert.equal(f.gain, 1); f.advance(2000); f.timer.tick();
    assert.equal(f.pauses, 0); assert.equal(f.state.remainingSeconds, 1798);
    f.timer.stopAfterCurrentTrack(); assert.equal(f.gain, 1); assert.equal(f.state.mode, 'track-end');
});
test('track end blocks preload and follows explicit track changes; unknown duration is safe', () => {
    const f = fixture(); f.timer.stopAfterCurrentTrack(); assert.equal(f.timer.blocksPreload(), true);
    f.timer.tick(2000); assert.equal(f.gain, .4);
    f.timer.trackChanged(); assert.equal(f.gain, 1); assert.equal(f.state.mode, 'track-end');
    f.timer.tick(NaN); assert.equal(f.gain, 1);
    assert.equal(f.timer.ended(), true); assert.equal(f.pauses, 1); assert.equal(f.gain, 1);
    assert.equal(f.timer.blocksPreload(), false);
});
test('countdown across track end and deadline/ended race', () => {
    const f = fixture(); f.timer.startMinutes(1); f.advance(20000);
    assert.equal(f.timer.ended(), false); assert.equal(f.state.remainingSeconds, 40);
    f.advance(40000); assert.equal(f.timer.ended(), true); assert.equal(f.pauses, 1);
    f.timer.tick(); assert.equal(f.pauses, 1);
});
test('dispose restores gain and clears session timer without a state update or pause', () => {
    const f = fixture(); f.timer.startMinutes(1); f.advance(59000); f.timer.tick();
    f.timer.dispose(); assert.equal(f.gain, 1); assert.equal(f.timer.getSnapshot().mode, 'off');
    f.advance(50000); f.timer.tick(); assert.equal(f.pauses, 0);
});

// Hook wiring with fake media and dependencies: exercises event ordering without DOM/browser.
function playerFixture() {
    let now = 1000, scope = 'session', subscriber, bufferState = { phase: 'loading' }, selections = [];
    const effects = [], intervals = [], cleared = [], events = new Map();
    const media = () => ({ volume: 1, paused: false, pause() { this.paused = true; }, duration: 60, currentTime: 0 });
    const react = { useRef: value => ({ current: value }), useState: value => [value, () => {}],
        useMemo: fn => fn(), useCallback: fn => fn, useEffect: fn => effects.push(fn) };
    const mocks = {
        react: { ...react, default: react }, '../types': { PlayMode: { SEQUENCE: 'sequence' } },
        './sleepTimer': { createSleepTimer },
        '../utils/accountSession': { accountSession: { getSnapshot: () => ({}) } },
        '../utils/apiClient': { apiClient: {} },
        '../utils/audioPlayer': { cleanupAudio: () => {}, resolveAudioUrl: x => x },
        '../utils/effectivePlay': { createEffectivePlay: () => ({ begin() {}, stop() {} }) },
        '../utils/nextSongSelection': { createNextSongSelection: () => ({ clear() {}, select: () => ({ id: 'next' }) }) },
        '../utils/songMetadataUpdates': { songMetadataUpdates: { reconcile: x => x } },
        './useSongMetadataUpdates': { useSongMetadataUpdates: () => ({ reconcile: x => x }) },
        '../utils/playbackTransportPreference': { subscribePlaybackTransportMode: () => () => {} },
        '../utils/libraryPlaybackBuffer': { playbackScope: () => scope, libraryPlaybackBuffer: () => ({
            subscribe: fn => { subscriber = fn; return () => {}; }, dispose() {}, clear() {},
            getSnapshot: () => bufferState, select: id => selections.push(id),
            owns: () => true, acceptsEvents: () => true, intent() {},
        }) },
    };
    const hookSource = fs.readFileSync(new URL('./usePlayer.ts', import.meta.url), 'utf8');
    const compiled = ts.transpileModule(hookSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
    const context = { exports: {}, require: key => mocks[key] || {},
        Date: { now: () => now }, window: { addEventListener: (key, fn) => events.set(key, fn), removeEventListener() {} },
        document: { addEventListener() {}, removeEventListener() {} },
        setInterval: fn => { intervals.push(fn); return intervals.length; }, clearInterval: id => cleared.push(id), console };
    vm.runInNewContext(compiled, context);
    const player = context.exports.usePlayer();
    player.audioRefA.current = media(); player.audioRefB.current = media();
    return { player, advance: ms => now += ms, effects, intervals, cleared, events, selections, changeSession: () => scope = 'other',
        nativeEnded: () => { bufferState = { phase: 'paused' }; subscriber(); },
        end: () => player.audioEventsA.onEnded({ currentTarget: { ended: true } }) };
}
test('hook expires both media, restores user volume, and suppresses duplicate ended events', async () => {
    const f = playerFixture(); await f.player.handlePlaySong({ id: 'first' });
    f.player.startSleepTimer(1); f.advance(60000); f.end();
    for (const media of [f.player.audioRefA.current, f.player.audioRefB.current]) {
        assert.equal(media.paused, true); assert.equal(media.volume, 1);
    }
    f.end(); assert.deepEqual(f.selections, ['first']);
});
test('native paused notification on ordinary end still advances; track-end mode blocks looping', async () => {
    const f = playerFixture(); await f.player.handlePlaySong({ id: 'first' });
    f.nativeEnded(); f.end(); assert.deepEqual(f.selections, ['first', 'next']);
    f.player.stopAfterCurrentTrack(); f.end(); f.end();
    assert.deepEqual(f.selections, ['first', 'next']);
});
test('hook focus corrects deadline and cleanup removes interval', () => {
    const f = playerFixture();
    const cleanup = f.effects[0]();
    f.player.startSleepTimer(1); f.advance(61000); f.events.get('focus')();
    assert.equal(f.player.audioRefA.current.paused, true);
    cleanup(); assert.deepEqual(f.cleared, [1]);
});

test('session context reset cancels active timer', () => {
    const f = playerFixture(); f.effects[0](); f.effects[1]();
    f.player.startSleepTimer(1); f.changeSession(); f.events.get('storage')();
    f.player.audioRefA.current.paused = false;
    f.advance(61000); f.events.get('focus')();
    assert.equal(f.player.audioRefA.current.paused, false);
});
test('subscription bridge publishes timer state and forwards current actions', async () => {
    const source = fs.readFileSync(new URL('../utils/playerSubscriptions.ts', import.meta.url), 'utf8');
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
    const { createPlayerSubscriptions } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
    const initial = { sleepTimer: { mode: 'off' }, startSleepTimer: x => x, stopAfterCurrentTrack() {}, cancelSleepTimer() {} };
    const bridge = createPlayerSubscriptions(initial); let notifications = 0;
    bridge.subscribeState(() => notifications++);
    bridge.publish({ ...initial, sleepTimer: { mode: 'track-end' }, startSleepTimer: x => x * 2 });
    assert.equal(bridge.getState().sleepTimer.mode, 'track-end');
    assert.equal(notifications, 1); assert.equal(bridge.actions.startSleepTimer(15), 30);
});
test('changed TypeScript modules pass local syntax transpilation', () => {
    for (const file of ['./sleepTimer.ts', './usePlayer.ts', '../types.ts', '../contexts/PlayerContext.tsx', '../utils/playerSubscriptions.ts']) {
        const result = ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), {
            fileName: file, reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX }
        });
        assert.deepEqual(result.diagnostics?.filter(x => x.category === ts.DiagnosticCategory.Error), [], file);
    }
});
