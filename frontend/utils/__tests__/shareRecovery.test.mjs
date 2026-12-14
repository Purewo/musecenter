import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { Server } from 'node:net';
import { createServer } from 'vite';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import ts from 'typescript';

// Module loader only; deterministic clock/native-media doubles, no browser/listener.
const nativeListen = Server.prototype.listen;
Server.prototype.listen = () => { throw Error('unit listener forbidden'); };
const loader = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, entries: [] } });
const checks = [], check = async (name, fn) => { await fn(); checks.push({ name, status: 'passed' }); };
const flush = async () => { for (let n = 0; n < 20; ++n) await Promise.resolve(); };
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { resolve, promise }; };
class AudioDouble extends EventTarget {
    src = ''; currentTime = 0; duration = NaN; volume = 1; paused = true; readyState = 0; seeking = false;
    playCalls = 0; loads = 0; nextPlay; error = null;
    emit(name) { this.dispatchEvent(new Event(name)); }
    async play() { this.playCalls++; if (this.nextPlay) { const next = this.nextPlay; this.nextPlay = null; await next(); } this.paused = false; this.emit('play'); this.emit('playing'); }
    pause() { this.paused = true; this.emit('pause'); }
    removeAttribute() { this.src = ''; }
    load() { this.loads++; this.currentTime = 0; this.duration = NaN; this.readyState = 0; this.error = null; }
    metadata() { this.duration = 179; this.readyState = 4; this.emit('loadedmetadata'); }
}
try {
    const { createSharePlayback } = await loader.ssrLoadModule('/utils/sharePlayback.ts');
    const { SongShareError } = await loader.ssrLoadModule('/utils/shareClient.ts');
    const token = 'synthetic.signed', info = { shareId: 'a'.repeat(32), createdAt: 100, expiresAt: 86500, song: { id: '277', title: 'Synthetic', artist: 'Fixture', duration: 179, coverUrl: null }, sharer: { nickname: 'Fixture', avatarUrl: null } };
    const fixture = (get = async () => info, audio = new AudioDouble()) => {
        let now = 200000, serial = 0, gets = 0; const timers = new Map(), signals = [];
        const clock = { now: () => now, setTimer(fn, ms) { const id = ++serial; timers.set(id, { at: now + ms, fn }); return id; }, clearTimer(id) { timers.delete(id); } };
        const client = { get: (...args) => { gets++; signals.push(args[1]); assert.equal(args[0], token); return get(...args); }, streamUrl: (t, id) => { assert.equal(t, token); assert.equal(id, '277'); return '/api/shares/' + t + '/stream?songId=' + id; }, probe: () => assert.fail('HEAD is not recovery'), create: () => assert.fail('new grant forbidden') };
        const player = createSharePlayback(audio, token, client, clock);
        const advance = async ms => { const until = now + ms; for (;;) { const due = [...timers].filter(([, v]) => v.at <= until).sort((a,b) => a[1].at-b[1].at)[0]; if (!due) break; now = due[1].at; timers.delete(due[0]); due[1].fn(); await flush(); } now = until; await flush(); };
        const start = async () => { await player.load(); audio.metadata(); audio.currentTime = 61; audio.emit('timeupdate'); };
        return { player, audio, advance, start, timers, signals, get gets() { return gets; } };
    };
    await check('baseline_negative_control_remains_buffering_at_61s_without_recovery', async () => {
        const source = execFileSync('git',['show','1a2e7b03fdcf3e4edc31ce56080b67928f034701:MuseCenter/frontend/utils/sharePlayback.ts'],{encoding:'utf8'});
        const modules = { './audioPlayback': await loader.ssrLoadModule('/utils/audioPlayback.ts'), './shareClient': await loader.ssrLoadModule('/utils/shareClient.ts') };
        const context = { exports: {}, require(name) { assert.ok(modules[name]); return modules[name]; }, setTimeout, clearTimeout, AbortController, DOMException, Date };
        vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,context);
        const audio = new AudioDouble(); let gets = 0, now = 200000; const timers = new Map(); let serial = 0;
        const clock = { now: () => now, setTimer(fn,ms) { const id=++serial;timers.set(id,{fn,at:now+ms});return id; }, clearTimer(id) { timers.delete(id); } };
        const old = context.exports.createSharePlayback(audio,token,{get:async()=>{gets++;return info;},streamUrl:()=>'/same-scoped-stream'},clock);
        await old.load();audio.metadata();audio.currentTime=61;audio.emit('timeupdate');audio.emit('waiting');now+=60000;
        for (const [id,t] of timers) if(t.at<=now){timers.delete(id);t.fn();} await flush();
        assert.equal(gets,1);assert.equal(old.getSnapshot().isBuffering,true);assert.equal(old.getSnapshot().status,'ready');assert.equal(old.getSnapshot().currentTime,61);
        old.dispose();assert.equal(timers.size,0);
    });
    await check('waiting_without_error_at_61s_recovers_same_grant_and_position_volume', async () => {
        const f = fixture(); await f.start(); f.player.setVolume(.37); f.audio.emit('waiting');
        await f.advance(7999); assert.equal(f.gets, 1); await f.advance(1001); assert.equal(f.gets, 2);
        assert.equal(f.player.getSnapshot().recovery, 'reloading'); assert.equal(f.player.getSnapshot().currentTime, 61);
        f.audio.metadata(); await flush(); assert.equal(f.audio.currentTime, 61); assert.equal(f.audio.volume, .37); assert.equal(f.audio.paused, false);
        f.audio.currentTime = 62; f.audio.emit('timeupdate'); assert.equal(f.player.getSnapshot().recovery, 'idle'); assert.equal(f.player.getSnapshot().isBuffering, false);
        f.player.dispose(); assert.equal(f.timers.size, 0);
    });
    await check('frequent_waiting_canplay_cannot_postpone_watchdog_or_reset_attempts', async () => {
        const f = fixture(); await f.start();
        for (let i = 0; i < 90; i++) { f.audio.emit('waiting'); f.audio.emit('canplay'); await f.advance(100); }
        assert.equal(f.gets, 2); assert.equal(f.player.getSnapshot().recoveryAttempt, 1); f.player.dispose();
    });
    await check('genuine_progress_exits_waiting_without_reload', async () => {
        const f = fixture(); await f.start(); f.audio.emit('waiting'); await f.advance(7000);
        f.audio.currentTime = 62; f.audio.emit('timeupdate'); await f.advance(7000);
        assert.equal(f.gets, 1); assert.equal(f.player.getSnapshot().isBuffering, false); f.player.dispose();
    });
    await check('no_events_no_progress_and_stalled_are_also_bounded', async () => {
        for (const event of [null, 'stalled']) { const f = fixture(); await f.start(); if (event) f.audio.emit(event); await f.advance(9000); assert.equal(f.gets, 2); f.player.dispose(); }
    });
    await check('repeated_media_failures_exhaust_two_attempts_then_manual_retry_preserves_61s', async () => {
        const f = fixture(); await f.start();
        for (const delay of [1000, 3000]) { f.audio.error = { code: 2 }; f.audio.emit('error'); await f.advance(delay); f.audio.metadata(); await flush(); }
        f.audio.emit('error'); await flush(); const state = f.player.getSnapshot();
        assert.equal(state.status, 'error'); assert.equal(state.isBuffering, false); assert.equal(f.gets, 3); assert.equal(f.audio.src, '');
        await f.advance(60000); assert.equal(f.gets, 3); await f.player.retry(); assert.equal(f.gets, 4);
        f.audio.metadata(); await flush(); assert.equal(f.audio.currentTime, 61); assert.equal(f.audio.paused, false); f.player.dispose();
    });
    await check('metadata_timeout_aborts_and_exhausts_finitely', async () => {
        let n = 0; const never = deferred(); const f = fixture(() => ++n === 1 ? Promise.resolve(info) : never.promise);
        await f.start(); f.audio.emit('error'); await f.advance(40000);
        assert.equal(f.gets, 3); assert.equal(f.player.getSnapshot().status, 'error'); assert.ok(f.signals.slice(1).every(s => s.aborted));
        never.resolve(info); await flush(); assert.equal(f.audio.src, ''); f.player.dispose(); assert.equal(f.timers.size, 0);
    });
    await check('paused_backoff_and_pending_metadata_cannot_resume_from_late_tasks', async () => {
        for (const pending of [false, true]) { const wait = deferred(); let n = 0;
            const f = fixture(() => ++n === 1 ? Promise.resolve(info) : wait.promise); await f.start(); f.audio.emit('error'); if (pending) await f.advance(1000);
            f.player.pause(); const calls = f.gets; wait.resolve(info); await f.advance(20000);
            assert.equal(f.gets, calls); assert.equal(f.audio.paused, true); assert.equal(f.player.getSnapshot().playIntent, false);
            assert.equal(f.player.getSnapshot().isBuffering, false); f.player.dispose();
        }
    });
    await check('latest_seek_invalidates_pending_recovery_and_wins_over_old_metadata', async () => {
        const wait = deferred(); let n = 0; const f = fixture(() => ++n === 2 ? wait.promise : Promise.resolve(info));
        await f.start(); f.audio.emit('error'); await f.advance(1000); f.player.seek(91); await flush();
        assert.equal(f.signals[1].aborted, true); f.audio.metadata(); await flush(); assert.equal(f.audio.currentTime, 91);
        wait.resolve(info); await flush(); assert.equal(f.audio.currentTime, 91); assert.equal(f.audio.paused, false); f.player.dispose();
    });
    await check('paused_seek_keeps_latest_target_until_explicit_play', async () => {
        const f = fixture(); await f.start(); f.audio.emit('error'); f.player.pause(); f.player.seek(105);
        await f.advance(20000); assert.equal(f.gets, 1); await f.player.play(); f.audio.metadata(); await flush();
        assert.equal(f.audio.currentTime, 105); f.player.dispose();
    });
    await check('unseekable_reloaded_media_fails_instead_of_faking_restoration', async () => {
        const f = fixture(); await f.start(); f.audio.seekable = { length: 0 }; f.audio.emit('error'); await f.advance(1000); f.audio.metadata();
        await f.advance(40000); assert.equal(f.player.getSnapshot().status, 'error'); assert.equal(f.audio.playCalls, 1); assert.equal(f.player.getSnapshot().currentTime, 61); f.player.dispose();
    });
    await check('403_404_410_and_mismatched_or_renewed_grants_are_terminal_without_fallback', async () => {
        for (const failure of [new SongShareError('invalid','分享无效',403), new SongShareError('not_found','分享不存在',404), new SongShareError('expired','分享已失效',410), { ...info, expiresAt: info.expiresAt + 1 }, { ...info, song: { ...info.song, id: '278' } }]) {
            let n = 0; const f = fixture(async () => { if (++n === 1) return info; if (failure instanceof Error) throw failure; return failure; });
            await f.start(); f.audio.emit('error'); await f.advance(1000); assert.equal(f.player.getSnapshot().error.terminal, true); assert.equal(f.player.getSnapshot().data, null);
            await f.player.retry(); await f.player.play(); await f.advance(60000); assert.equal(f.gets, 2); f.player.dispose();
        }
    });
    await check('fixed_expiry_aborts_retry_clears_media_and_blocks_manual_renewal', async () => {
        const f = fixture(); await f.start(); await f.advance((info.expiresAt * 1000 - 200000));
        assert.equal(f.player.getSnapshot().error.kind, 'expired'); assert.equal(f.audio.src, ''); assert.equal(f.timers.size, 0);
        const gets = f.gets; await f.player.retry(); assert.equal(f.gets, gets); f.player.dispose();
    });
    await check('503_retries_but_contract_and_configuration_errors_do_not_loop', async () => {
        for (const kind of ['unavailable', 'contract', 'configuration']) {
            let n = 0; const f = fixture(async () => { if (++n === 2) throw new SongShareError(kind,'失败',kind === 'unavailable' ? 503 : 0); return info; });
            await f.start(); f.audio.emit('error'); await f.advance(1000);
            if (kind === 'unavailable') { assert.equal(f.player.getSnapshot().recovery, 'backoff'); await f.advance(3000); assert.equal(f.gets, 3); }
            else { assert.equal(f.player.getSnapshot().status, 'error'); await f.advance(30000); assert.equal(f.gets, 2); }
            f.player.dispose();
        }
    });
    await check('autoplay_denial_stays_ready_and_ordinary_play_button_continues', async () => {
        const f = fixture(); f.audio.nextPlay = async () => { throw new DOMException('gesture', 'NotAllowedError'); }; await f.player.load();
        assert.equal(f.player.getSnapshot().autoplayBlocked, true); await f.advance(30000); assert.equal(f.gets, 1);
        assert.equal(f.player.getSnapshot().error, null); await f.player.play(); assert.equal(f.audio.paused, false); f.player.dispose();
    });
    await check('all_initial_rejections_are_silent_once_and_manual_play_survives', async () => {
        for (const name of ['NotAllowedError', 'AbortError', 'NotSupportedError', 'Error']) {
            const f = fixture(); f.audio.nextPlay = async () => { f.audio.emit('waiting'); throw new DOMException('fixture', name); };
            await f.player.load(); const state = f.player.getSnapshot();
            assert.equal(state.status, 'ready'); assert.equal(state.error, null);
            assert.equal(state.playIntent, false); assert.equal(state.isPlaying, false); assert.equal(state.isBuffering, false);
            for (let i = 0; i < 10; i++) {
                const off = f.player.subscribe(() => {}); f.player.getSnapshot();
                for (const event of ['loadedmetadata','canplay','timeupdate','progress']) f.audio.emit(event); off();
            }
            await f.advance(30000); assert.equal(f.audio.playCalls, 1); assert.equal(f.gets, 1);
            await f.player.play(); assert.equal(f.audio.paused, false); assert.equal(f.audio.playCalls, 2);
            f.player.dispose(); assert.equal(f.timers.size, 0);
        }
    });
    await check('pause_or_dispose_before_detail_ready_prevents_automatic_play', async () => {
        for (const dispose of [false, true]) {
            const wait = deferred(), f = fixture(() => wait.promise);
            const loading = f.player.load(); if (dispose) f.player.dispose(); else f.player.pause();
            wait.resolve(info); await loading; assert.equal(f.audio.playCalls, 0); assert.equal(f.audio.paused, true);
            f.player.dispose(); assert.equal(f.timers.size, 0);
        }
    });
    await check('late_play_after_pause_is_stopped_but_disposed_token_cannot_pause_new_owner', async () => {
        const wait = deferred(), f = fixture(); f.audio.nextPlay = () => wait.promise; const loading = f.player.load(); await flush(); f.player.pause(); wait.resolve(); await loading;
        assert.equal(f.audio.paused, true); f.player.dispose();
        const late = deferred(), a = fixture(); a.audio.nextPlay = () => late.promise; const old = a.player.load(); await flush(); a.player.dispose();
        const b = fixture(undefined, a.audio); await b.player.load(); late.resolve(); await old;
        assert.equal(b.audio.paused, false); assert.equal(b.player.getSnapshot().isPlaying, true); b.player.dispose(); assert.equal(a.timers.size + b.timers.size, 0);
        const later = deferred(), c = fixture(); c.audio.nextPlay = () => later.promise; const obsolete = c.player.load(); await flush(); c.player.dispose();
        const d = fixture(undefined, c.audio); await d.player.load(false); later.resolve(); await obsolete;
        assert.equal(d.audio.paused, true); assert.equal(d.player.getSnapshot().playIntent, false); d.player.dispose();
    });
    await check('dispose_aborts_requests_detaches_events_and_leaves_no_timers', async () => {
        const wait = deferred(), f = fixture(() => wait.promise); const loading = f.player.load(); f.player.dispose(); wait.resolve(info); await loading;
        assert.equal(f.signals[0].aborted, true); const state = f.player.getSnapshot(); f.audio.emit('error'); f.audio.emit('playing');
        assert.equal(f.player.getSnapshot(), state); assert.equal(f.audio.src, ''); assert.equal(f.timers.size, 0);
    });
    const report = { suite: 'production_share_recovery', passed: checks.length, checks, logical_progress_seconds: [61,91,105], browser_started: false, listener_started: false, effective_play_endpoint_called: false };
    if (process.env.SHARE_RECOVERY_REPORT) await writeFile(process.env.SHARE_RECOVERY_REPORT, JSON.stringify(report,null,2));
    console.log(JSON.stringify(report));
} finally { await loader.close(); Server.prototype.listen = nativeListen; }
