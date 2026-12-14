// Node-only fake media events and animation frames, no browser.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { join } from 'node:path';
const out = join(process.env.TEMP, 'vinyl-reveal.cjs');
await build({ entryPoints: ['components/common/vinylRevealState.ts'], outfile: out, bundle: true, platform: 'node', format: 'cjs' });
const { watchVinylReadiness } = createRequire(import.meta.url)(out);
class Media extends EventTarget { currentSrc = ''; readyState = 0; paused = true; ended = false; error = null; }
const a = new Media(), b = new Media();
let frames = new Map(), serial = 0, values = [];
const raf = fn => { frames.set(++serial, fn); return serial; };
const cancel = id => frames.delete(id);
const tick = () => { const work = [...frames.values()]; frames.clear(); work.forEach(fn => fn()); };
const start = enabled => watchVinylReadiness([a, b], enabled, value => values.push(value), raf, cancel);
let dispose = start(true);
assert.equal(values.at(-1), false); assert.equal(frames.size, 0);
a.currentSrc = 'blob:current'; a.readyState = 2; a.paused = false; a.dispatchEvent(new Event('playing'));
assert.equal(frames.size, 0); // Slow load never reveals on elapsed time alone.
b.currentSrc = 'blob:preload'; b.readyState = 4; b.dispatchEvent(new Event('canplay'));
assert.equal(frames.size, 0); // Inactive preloaded media is paused.
a.readyState = 3; a.dispatchEvent(new Event('canplay')); tick();
assert.equal(values.at(-1), false); tick(); assert.equal(values.at(-1), true);
a.paused = true; a.dispatchEvent(new Event('pause')); assert.equal(values.at(-1), false);
a.paused = false; a.dispatchEvent(new Event('playing')); tick(); tick(); assert.equal(values.at(-1), true);
dispose(); values = []; dispose = start(true); tick(); tick(); assert.equal(values.at(-1), true); // Ready reentry.
a.error = {}; a.dispatchEvent(new Event('error')); assert.equal(values.at(-1), false);
a.error = null; a.dispatchEvent(new Event('playing')); tick();
dispose(); const count = values.length; tick(); a.dispatchEvent(new Event('canplay')); assert.equal(values.length, count);
dispose = start(false); tick(); tick(); assert.equal(values.at(-1), false); dispose(); // Track mismatch/loading/failed/intent gate.
values = []; dispose = start(true); tick(); a.readyState = 0; tick(); assert.equal(values.at(-1), false); dispose(); // Recheck before reveal.
assert.equal(frames.size, 0);
console.log('PASS: slow load, paused preload, readiness, frame staging, pause/resume, ready reentry, error, stale frame/listener cleanup, disabled gate, late invalidation; no browser');
