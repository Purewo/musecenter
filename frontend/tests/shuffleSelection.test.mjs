import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

// Production TypeScript, deterministic hook scheduling and media fixtures; no DOM/browser.
let states, cursor, effects, randomValue = 0.99, draws = 0, lyrics;
const react = {
  useState(initial) { const i = cursor++; if (!(i in states)) states[i] = initial; return [states[i], v => { states[i] = typeof v === 'function' ? v(states[i]) : v; }]; },
  useRef(initial) { const i = cursor++; return states[i] ||= { current: initial }; },
  useMemo(fn, deps) { const i = cursor++; const prev = states[i]; if (!prev || deps.some((v, n) => v !== prev.deps[n])) states[i] = { deps, value: fn() }; return states[i].value; }, useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
  useEffect(fn, deps) { const i = cursor++; const prev = states[i]; if (!prev || deps.some((v, n) => v !== prev[n])) { states[i] = deps; effects.push(fn); } }
};
const metadata = { reconcile: s => s };
const stubs = {
  react: { ...react, default: react },
  '../utils/audioPlayer': { cleanupAudio() {}, resolveAudioUrl: v => v },
  '../utils/apiClient': { apiClient: { prefetchLyrics: id => lyrics.push(id) } },
  '../utils/accountSession': { accountSession: { getSnapshot: () => ({ status: 'ready' }) } },
  '../utils/audioPlayback': { readAudioProgress: a => ({ currentTime: a.currentTime, duration: a.duration }) },
  './useSongMetadataUpdates': { useSongMetadataUpdates: () => metadata },
  '../utils/songMetadataUpdates': { songMetadataUpdates: metadata },
  '../utils/effectivePlay': { createEffectivePlay: () => ({ begin() {}, stop() {}, sample() {} }) },
  '../utils/profileEvents': {}, '../utils/libraryPlaybackBuffer': { playbackScope: () => 'test' }
};
const cache = new Map();
function load(filename) {
  filename = path.resolve(filename);
  if (cache.has(filename)) return cache.get(filename);
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } });
  assert.equal((output.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0, filename + ' syntax');
  const module = { exports: {} };
  const require = id => id in stubs ? stubs[id] : load(path.resolve(path.dirname(filename), id + '.ts'));
  const testMath = Object.create(Math); testMath.random = () => { draws++; return randomValue; };
  vm.runInNewContext(output.outputText, { require, module, exports: module.exports, Math: testMath,
    window: { addEventListener() {}, removeEventListener() {}, location: { href: 'test' } }, setInterval: () => 1, clearInterval() {}, console, Event: class {} }, { filename });
  cache.set(filename, module.exports); return module.exports;
}
const { PlayMode: M } = load('types.ts');
const { createNextSongSelection } = load('utils/nextSongSelection.ts');
const { usePlayer } = load('hooks/usePlayer.ts');
const songs = ['A', 'B', 'C', 'D'].map(id => ({ id, url: id, durationSec: 100 }));
const [A, B, C, D] = songs;
const checks = [];
function test(name, fn) { fn(); checks.push(name); }
function render() { cursor = 0; effects = []; const p = usePlayer(); effects.forEach(fn => fn()); return p; }
function setup() { states = []; lyrics = []; draws = 0; randomValue = 0.99; let p = render(); p.setPlayQueue(songs); p.handlePlaySong(A); return render(); }
const nextId = (policy, queue, mode, auto = false, pending = []) => policy.select(queue, A, 'A', mode, auto, pending)?.id;
test('uniform shuffle excludes current ID including duplicate queue entries', () => {
  const ids = [0, 0.34, 0.67, 0.999].map(r => nextId(createNextSongSelection(() => r), [A, A, B, C, D], M.SHUFFLE));
  assert.deepEqual(ids, ['B', 'C', 'D', 'D']);
});
test('empty, singleton, absent current', () => {
  const p = createNextSongSelection(() => 0.99);
  assert.equal(p.select([], null, '', M.SHUFFLE, false), null);
  assert.equal(nextId(p, [], M.SHUFFLE), 'A');
  assert.equal(nextId(p, [A], M.SHUFFLE), 'A');
  assert.equal(p.select([B, C], A, 'A', M.SEQUENCE, false).id, 'B');
});
test('sequence wraps; single loop repeats only on auto end', () => {
  const p = createNextSongSelection();
  assert.equal(nextId(p, songs, M.SEQUENCE, false), 'B');
  assert.equal(p.select(songs, D, 'D', M.SEQUENCE, true).id, 'A');
  assert.equal(nextId(p, songs, M.SINGLE_LOOP, false), 'B');
  assert.equal(nextId(p, songs, M.SINGLE_LOOP, true), 'A');
});
test('manual shuffle uses production hook and skips adjacent with controlled draw', () => {
  let p = setup(); p.togglePlayMode(); p.handleNext(); p = render(); assert.equal(p.currentSong.id, 'D');
});
test('mode toggle applies synchronously before next render', () => {
  let p = setup(); assert.equal(p.togglePlayMode(), M.SHUFFLE); assert.equal(p.togglePlayMode(), M.SINGLE_LOOP);
  p.handleNext(); p = render(); assert.equal(p.currentSong.id, 'B');
});
function preload(p) { p.audioEventsA.onTimeUpdate({ currentTarget: { currentTime: 95, duration: 100 } }); }
function ended(p) { p.audioEventsA.onEnded({ currentTarget: { ended: true } }); }
test('preload repeated ticks, manual next and natural end share cached shuffle draw', () => {
  for (const finish of [p => p.handleNext(), ended]) {
    let p = setup(); p.togglePlayMode(); p = render(); preload(p); randomValue = 0; preload(p);
    assert.equal(draws, 1); assert.equal(lyrics.at(-1), 'D'); finish(p); p = render(); assert.equal(p.currentSong.id, 'D');
  }
});
test('queue edit invalidates speculative shuffle', () => {
  let p = setup(); p.togglePlayMode(); p = render(); preload(p); p.setPlayQueue([A, C]); p = render(); p.handleNext(); p = render(); assert.equal(p.currentSong.id, 'C');
});
test('mode change invalidates speculative shuffle and auto single repeats', () => {
  let p = setup(); p.togglePlayMode(); p = render(); preload(p); p.togglePlayMode(); ended(p); p = render(); assert.equal(p.currentSong.id, 'A'); assert.equal(p.isPlaying, true);
});
test('shuffle honors FIFO single and batch Play Next across multiple advances', () => {
  let p = setup(); p.togglePlayMode(); p = render(); p.handlePlayNext(C); p.handlePlayNextBatch([B, D]); p = render();
  for (const id of ['C', 'B', 'D']) { p.handleNext(); p = render(); assert.equal(p.currentSong.id, id); }
});
test('explicit insertion after prefetch overrides cached random target', () => {
  let p = setup(); p.togglePlayMode(); p = render(); preload(p); p.handlePlayNext(B); p.handleNext(); p = render(); assert.equal(p.currentSong.id, 'B');
});
test('pending removal and clear do not leave ghost tracks', () => {
  let p = setup(); p.togglePlayMode(); p = render(); p.handlePlayNext(C); p = render(); p.handleRemoveFromQueue({ stopPropagation() {} }, 'C'); p = render(); p.handleNext(); p = render(); assert.equal(p.currentSong.id, 'D');
  p.handleClearQueue(); p = render(); p.handleNext(); p = render(); assert.equal(p.currentSong.id, 'D');
});
test('single Play Next reenqueue remains FIFO and ignores current track', () => {
  let p = setup(); p.togglePlayMode(); p = render(); p.handlePlayNext(C); p.handlePlayNext(B); p.handlePlayNext(C); p.handlePlayNext(A); p = render();
  p.handleNext(); p = render(); assert.equal(p.currentSong.id, 'B'); p.handleNext(); p = render(); assert.equal(p.currentSong.id, 'C');
});
test('sequence and single-loop explicit next compatibility', () => {
  for (const single of [false, true]) {
    let p = setup(); if (single) { p.togglePlayMode(); p.togglePlayMode(); } p = render(); p.handlePlayNext(C); p = render();
    if (single) { ended(p); p = render(); assert.equal(p.currentSong.id, 'A'); }
    p.handleNext(); p = render(); assert.equal(p.currentSong.id, 'C');
  }
});
test('inactive audio end does not advance the queue', () => {
  let p = setup(); p.togglePlayMode(); p = render(); p.audioEventsB.onEnded({ currentTarget: { ended: true } }); p = render(); assert.equal(p.currentSong.id, 'A');
});
console.log(JSON.stringify({ passed: checks.length, checks, scope: 'production selection and hook with deterministic React/media fixtures; no browser, full build or full suite', browser_started: false }, null, 2));
