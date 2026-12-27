// Non-browser tests: fake geometry and clock; no service or UI automation.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
const out = join(process.env.TEMP, 'lyrics-reentry.cjs');
await build({ entryPoints: ['components/lyrics/follow.ts'], outfile: out, bundle: true, platform: 'node', format: 'cjs' });
const { positionLyric, createLyricFollower } = createRequire(import.meta.url)(out);
let index = 2, ready = false, calls = [], timers = new Map(), seq = 0;
const follower = createLyricFollower(instant => { calls.push([index, instant]); return ready; },
    fn => { timers.set(++seq, fn); return seq; }, id => timers.delete(id));
follower.layout(); // Loading/hidden: failed positioning must remain pending.
ready = true; follower.layout();
assert.deepEqual(calls.at(-1), [2, true]);
index = 3; follower.layout(); assert.deepEqual(calls.at(-1), [3, false]);
follower.interact(); const count = calls.length; index = 4; follower.layout(); assert.equal(calls.length, count);
follower.interact(); assert.equal(timers.size, 1);
const callback = [...timers.values()][0]; timers.clear(); callback(); assert.deepEqual(calls.at(-1), [4, false]);
follower.interact(); follower.reset(); assert.equal(timers.size, 0);
follower.layout(); assert.deepEqual(calls.at(-1), [4, true]); // Same line, paused reentry/tab return.
follower.interact(); follower.reset(); assert.equal(timers.size, 0); // Unmount cleanup.

let requested, result;
const box = { clientHeight: 200, scrollHeight: 1000, scrollTop: 100, getBoundingClientRect: () => ({ top: 10 }), scrollTo: x => result = x };
const wrapper = { querySelector: selector => { requested = selector; return { getBoundingClientRect: () => ({ top: 300, height: 60 }) }; } };
assert.ok(positionLyric(box, wrapper, 2, true));
assert.equal(requested, '[data-lyric-index="2"]'); // Source labels never count as rows.
assert.deepEqual(result, { top: 344, behavior: 'instant' }); // Multi-line height/unchanged 38% anchor.
positionLyric(box, wrapper, 0, false); assert.equal(result.behavior, 'smooth');
box.clientHeight = 0; assert.equal(positionLyric(box, wrapper, 0, true), false);
box.clientHeight = 200; assert.equal(positionLyric(box, { querySelector: () => null }, 0, true), false);
for (const [top, expected] of [[-500, 0], [5000, 800]]) {
    positionLyric(box, { querySelector: () => ({ getBoundingClientRect: () => ({ top, height: 30 }) }) }, 0, true);
    assert.equal(result.top, expected);
}
const source = readFileSync('components/NowPlaying.tsx', 'utf8');
assert.ok(source.includes('useSongLyrics(song)'));
const lyricsHook = readFileSync('hooks/useSongLyrics.ts', 'utf8');
assert.ok(lyricsHook.includes('return reader.cancel;'));
const readerOut = join(process.env.TEMP, 'lyrics-reentry-reader.cjs');
await build({ entryPoints: ['utils/songLyricsReader.ts'], outfile: readerOut, bundle: true, platform: 'node', format: 'cjs' });
const { createSongLyricsReader } = createRequire(import.meta.url)(readerOut);
let finish, signal;
const reader = createSongLyricsReader('fixture', (_id, requestSignal) => {
    signal = requestSignal;
    return new Promise(resolve => { finish = resolve; });
});
const pending = reader.refresh();
assert.equal(reader.getSnapshot().loading, true);
reader.cancel();
assert.equal(signal.aborted, true);
finish({ lrcContent: '[00:01.00] Synthetic line' });
await pending;
assert.equal(reader.getSnapshot().loading, false);
assert.deepEqual(reader.getSnapshot().lines, []);
assert.ok(!source.includes('setTimeout(') && !source.includes('children[index]'));
assert.ok(source.includes('activeLyricIndex(lyrics, currentTime)'));
console.log('PASS: initial/hidden layout retry, same-line paused/tab reentry, smooth follow, browsing/latest line, timer cleanup, tagged rows, wrapped geometry, first/last clamp, request cancellation wiring; no browser');
