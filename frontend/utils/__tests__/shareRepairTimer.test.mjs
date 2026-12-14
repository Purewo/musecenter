import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { Server } from 'node:net';
import { createServer } from 'vite';

// No browser emulation/acceptance: exercise the production default clock with
// a receiver-sensitive host-function double. Existing injected clocks hid this.
const listen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('listener forbidden'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const nativeSet = globalThis.setTimeout, nativeClear = globalThis.clearTimeout;
const timers = new Map(); let next = 0, receiverFailures = 0;
function hostSet(callback, ms) {
    if (this !== undefined && this !== globalThis) { ++receiverFailures; throw new TypeError('Illegal invocation'); }
    timers.set(++next, { callback, ms }); return next;
}
function hostClear(id) {
    if (this !== undefined && this !== globalThis) { ++receiverFailures; throw new TypeError('Illegal invocation'); }
    timers.delete(id);
}
try {
    globalThis.setTimeout = hostSet; globalThis.clearTimeout = hostClear;
    const { createSharePlayback } = await loader.ssrLoadModule('/utils/sharePlayback.ts');
    globalThis.setTimeout = nativeSet; globalThis.clearTimeout = nativeClear;
    timers.clear(); // Ignore loader timers; count only this controller's lifetime.
    const createdAt = Math.floor(Date.now() / 1000);
    const data = { shareId: 'a'.repeat(32), createdAt, expiresAt: createdAt + 86400,
        sharer: { nickname: 'fixture', avatarUrl: null }, song: { id: '1', title: 'fixture', artist: '', duration: 0, coverUrl: null } };
    class AudioDouble extends EventTarget {
        src = ''; paused = true; volume = 1;
        removeAttribute() { this.src = ''; } load() {} pause() { this.paused = true; }
        async play() { this.paused = false; }
    }
    const player = createSharePlayback(new AudioDouble(), 'fixture', { get: async () => data, streamUrl: () => 'https://fixture.example/api/shares/fixture/stream?songId=1' });
    // Defaults capture host functions at module evaluation; keep globals present
    // during use too, to support both captured and wrapper implementations.
    globalThis.setTimeout = hostSet; globalThis.clearTimeout = hostClear;
    await player.load(false);
    const result = { suite: 'share_default_clock_receiver', status: player.getSnapshot().status,
        error_kind: player.getSnapshot().error?.kind ?? null, timers: timers.size,
        browser_started: false, receiver_constraint_double: true, receiver_failures: receiverFailures };
    if (process.env.SHARE_TIMER_REPORT) await writeFile(process.env.SHARE_TIMER_REPORT, JSON.stringify(result, null, 2));
    player.dispose();
    assert.equal(result.status, 'ready', 'valid detail must survive default timer setup');
    assert.equal(result.error_kind, null); assert.equal(result.timers, 1); assert.equal(timers.size, 0);
    console.log(JSON.stringify(result));
} finally {
    globalThis.setTimeout = nativeSet; globalThis.clearTimeout = nativeClear;
    await loader.close(); Server.prototype.listen = listen;
}
