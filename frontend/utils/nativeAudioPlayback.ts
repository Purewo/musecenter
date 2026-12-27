import type { BufferState } from './playbackBuffer';

export interface NativePlaybackDependencies {
    descriptor(id: string, signal: AbortSignal): Promise<{ playbackUrl: string; audioTrack?: number; release?: () => void }>;
    prepareTrack?(index: number, signal: AbortSignal): Promise<void>;
    scope(): string;
    timer(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
    clear(id: ReturnType<typeof setTimeout>): void;
    now(): number;
}
const initial = (): BufferState => ({ phase: 'idle', cache: 'none', bytes: 0, attempt: 0, message: '', autoplayBlocked: false });
// Two automatic recoveries per selection/manual retry. Media events never refill this budget.
const MAX_RECOVERIES = 2;
const LATER_RETRY_MS = 3000;
// Longer than the existing backend's 20s/15s upstream read timeouts. Only armed by waiting/stalled.
const NO_PROGRESS_MS = 30000;
const PROGRESS_EPSILON = 0.001;

/** One native media resource; bounded recovery, no media-byte fetch/cache/MSE. */
export function createNativeAudioPlayback(audio: HTMLAudioElement, d: NativePlaybackDependencies) {
    let state = initial(), id = '', scope = '', generation = 0, playVersion = 0;
    let intent = false, disposed = false, installed = '', position = 0, needsSeek = true, attempts = 0, failed = false;
    let request: AbortController | undefined, retry: ReturnType<typeof setTimeout> | undefined;
    let waiting = false, lastProgress = 0, observedTime = 0, observedBuffer = 0, observedCoverage = 0;
    let releaseResource: (() => void) | undefined;
    let removeEvents = () => {};
    let cancelDeadline = () => {};
    const listeners = new Set<() => void>();
    const emit = (patch: Partial<BufferState>) => { if (!disposed) { state = { ...state, ...patch }; listeners.forEach(fn => fn()); } };
    const valid = (g = generation) => !disposed && !!id && g === generation && scope === d.scope();
    const acceptsEvents = () => valid() && !!installed && audio.src === installed && (audio.currentSrc || audio.src) === installed;
    const invalidate = () => {
        ++generation; ++playVersion; removeEvents(); removeEvents = () => {};
        request?.abort(); request = undefined; cancelDeadline(); cancelDeadline = () => {};
        if (retry !== undefined) d.clear(retry); retry = undefined; installed = '';
        releaseResource?.(); releaseResource = undefined;
        waiting = false;
    };
    const fail = (permanent: boolean) => {
        intent = false; failed = true; invalidate(); audio.pause();
        emit({ phase: 'failed', message: permanent ? '无法播放此歌曲，请检查登录、歌曲权限或音频格式后重试' : '播放中断，自动重试已用尽，请点击播放重试', autoplayBlocked: false });
    };
    // HAVE_NOTHING can reset currentTime to zero on an error. Keep the last usable sample then.
    const savePosition = () => { if (!needsSeek && audio.readyState >= 1 && Number.isFinite(audio.currentTime)) position = Math.max(0, audio.currentTime); };
    const bufferProgress = () => {
        let end = 0, coverage = 0;
        try {
            for (let i = 0; i < audio.buffered.length; i++) {
                const start = audio.buffered.start(i), stop = audio.buffered.end(i);
                if (Number.isFinite(start) && Number.isFinite(stop)) { end = Math.max(end, stop); coverage += Math.max(0, stop - start); }
            }
        } catch { /* ranges may change while sampling */ }
        return { end, coverage };
    };
    const resetProgress = () => { const b = bufferProgress(); lastProgress = d.now(); observedTime = audio.currentTime; observedBuffer = b.end; observedCoverage = b.coverage; };
    const sampleProgress = () => {
        const b = bufferProgress();
        if (Math.abs(audio.currentTime - observedTime) >= PROGRESS_EPSILON || b.end - observedBuffer >= PROGRESS_EPSILON || b.coverage - observedCoverage >= PROGRESS_EPSILON) resetProgress();
        else { observedBuffer = Math.min(observedBuffer, b.end); observedCoverage = Math.min(observedCoverage, b.coverage); }
        savePosition();
    };
    const applySeek = () => {
        if (!needsSeek || audio.readyState < 1) return;
        try { audio.currentTime = Number.isFinite(audio.duration) ? Math.min(position, Math.max(0, audio.duration)) : position; needsSeek = false; resetProgress(); } catch { /* retry when metadata becomes usable */ }
    };
    const recover = (permanent = false) => {
        if (!valid() || retry !== undefined || state.phase === 'failed') return;
        savePosition(); needsSeek = true;
        if (!intent) return;
        if (permanent || attempts >= MAX_RECOVERIES) { fail(permanent); return; }
        invalidate(); audio.pause(); ++attempts;
        const g = generation;
        emit({ phase: 'retrying', attempt: attempts, message: '', autoplayBlocked: false });
        if (!valid(g) || !intent) return;
        // Starting the resolver here (before any timer/microtask) is intentional.
        if (attempts === 1) void run();
        else retry = d.timer(() => { if (!valid(g) || !intent) return; retry = undefined; void run(); }, LATER_RETRY_MS);
    };
    const play = async (g: number) => {
        if (!valid(g) || !intent || !installed) return;
        const version = ++playVersion;
        try { await audio.play(); if (valid(g) && !intent) audio.pause(); }
        catch (error) {
            if (!valid(g) || version !== playVersion || !intent) return;
            const name = (error as Error).name;
            if (name === 'NotAllowedError') { intent = false; waiting = false; emit({ phase: 'streaming', autoplayBlocked: true }); }
            else if (name !== 'AbortError') recover(name === 'NotSupportedError');
        }
    };
    const mediaError = () => {
        if (!acceptsEvents() || !intent || audio.ended || !audio.error || audio.error.code === 1) return;
        recover(audio.error.code === 3 || audio.error.code === 4);
    };
    const onWaiting = () => {
        if (!intent || audio.ended) return;
        if (!waiting) { waiting = true; resetProgress(); }
        else sampleProgress();
        if (audio.readyState < 3) emit({ phase: 'loading' });
    };
    const end = () => {
        savePosition(); intent = false; waiting = false; ++playVersion;
        if (request || retry !== undefined) invalidate();
        emit({ phase: 'paused' });
    };
    const run = async () => {
        invalidate(); const g = generation;
        if (!valid(g)) return;
        const controller = new AbortController(); request = controller;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const clearDeadline = () => { if (timeout !== undefined) d.clear(timeout); timeout = undefined; };
        cancelDeadline = clearDeadline;
        let abort = () => {};
        try {
            emit({ phase: intent ? (attempts ? 'retrying' : 'loading') : 'paused', attempt: attempts, message: '', autoplayBlocked: false });
            const cancelled = new Promise<never>((_, reject) => {
                abort = () => reject(new DOMException('Cancelled', 'AbortError'));
                controller.signal.addEventListener('abort', abort, { once: true });
                timeout = d.timer(() => { reject(new Error('Playback address timed out')); controller.abort(); }, 15000);
            });
            const descriptor = d.descriptor(id, controller.signal).then(data => {
                if (!valid(g) || controller.signal.aborted) {
                    data.release?.();
                    throw new DOMException('Cancelled', 'AbortError');
                }
                releaseResource = data.release;
                return data;
            });
            const data = await Promise.race([descriptor, cancelled]);
            if (!valid(g) || controller.signal.aborted) return;
            if (!data.playbackUrl) throw Object.assign(Error('Invalid playback address'), { status: 400 });
            audio.preload = 'auto'; audio.src = data.playbackUrl;
            if (data.audioTrack !== undefined) {
                if (!d.prepareTrack) throw new DOMException('Audio track selection unavailable', 'NotSupportedError');
                await Promise.race([d.prepareTrack(data.audioTrack, controller.signal), cancelled]);
                if (!valid(g)) return;
            }
            clearDeadline();
            installed = audio.src;
            const on = (event: string, fn: () => void) => { const guarded = () => { if (valid(g) && acceptsEvents()) fn(); }; audio.addEventListener(event, guarded); return () => audio.removeEventListener(event, guarded); };
            const removers = [
                on('loadedmetadata', () => { if (audio.readyState >= 1) applySeek(); }),
                on('durationchange', applySeek),
                on('timeupdate', sampleProgress),
                on('progress', sampleProgress),
                on('seeking', resetProgress),
                on('seeked', () => { savePosition(); resetProgress(); }),
                on('canplay', () => { if (audio.readyState >= 3) { applySeek(); emit({ phase: intent ? 'streaming' : 'paused' }); } }),
                on('playing', () => { if (!intent) { audio.pause(); return; } if (!audio.paused && audio.readyState >= 2) emit({ phase: 'streaming', autoplayBlocked: false }); }),
                on('waiting', onWaiting),
                on('stalled', onWaiting),
                on('ended', () => { if (audio.ended) end(); }),
                on('error', mediaError),
            ];
            removeEvents = () => removers.forEach(fn => fn());
            if (data.audioTrack === undefined) audio.load();
            applySeek();
            if (audio.readyState >= 3) emit({ phase: intent ? 'streaming' : 'paused' });
            if (intent) void play(g); else audio.pause();
        } catch (error) {
            if (!valid(g)) return;
            const failure = error as { name?: string; status?: number; code?: number; reason?: string };
            if (failure.name === 'AbortError' || failure.reason === 'stale') { intent = false; emit({ phase: 'paused' }); return; }
            const status = failure.status ?? 0;
            const permanent = (status >= 400 && status < 500 && ![408, 425, 429].includes(status)) ||
                [41001, 41003, 40401, 41000].includes(failure.code ?? 0) || failure.reason === 'contract' || failure.name === 'NotSupportedError';
            recover(permanent);
        } finally {
            clearDeadline();
            controller.signal.removeEventListener('abort', abort);
            if (request === controller) { request = undefined; cancelDeadline = () => {}; }
        }
    };
    const clear = () => {
        id = ''; intent = false; invalidate(); position = 0; needsSeek = true; attempts = 0; failed = false;
        audio.pause(); audio.removeAttribute('src'); audio.load(); emit(initial());
    };
    return {
        // Preference changes never touch an installed media resource. Only a pending
        // address is superseded; run() aborts it and generation guards its late result.
        refreshPendingResolution: () => { if (!disposed && id && !installed && request && retry === undefined) void run(); },
        getSnapshot: () => state,
        subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
        select: (songId: string, start?: { position: number; playing: boolean }) => {
            if (disposed) return;
            clear();
            id = songId; scope = d.scope(); intent = start?.playing ?? true;
            position = Math.max(0, start?.position || 0);
            // Deferred resolution for a paused replacement avoids loading a
            // new resource without a subsequent playback gesture.
            if (intent) void run();
            else emit({ phase: 'paused' });
        },
        owns: () => !!id && !disposed,
        acceptsEvents,
        intent: (next: boolean) => {
            if (!id || disposed) return;
            if (scope !== d.scope()) { clear(); return; }
            intent = next; ++playVersion;
            if (!next) { savePosition(); waiting = false; if (request || retry !== undefined) invalidate(); audio.pause(); emit({ phase: 'paused', autoplayBlocked: false }); }
            else if (!installed && !request) { if (failed) { attempts = 0; failed = false; } needsSeek = true; void run(); }
            else if (acceptsEvents() && audio.error && [2, 3, 4].includes(audio.error.code)) mediaError();
            else { emit({ phase: audio.readyState >= 3 ? 'streaming' : 'loading', autoplayBlocked: false }); void play(generation); }
        },
        getPosition: () => { savePosition(); return position; },
        seek: (time: number) => { if (!Number.isFinite(time) || !valid()) return; position = Math.max(0, time); needsSeek = true; resetProgress(); if (acceptsEvents()) applySeek(); },
        tick: () => {
            if (id && scope !== d.scope()) { clear(); return; }
            if (!valid() || !intent) return;
            if (audio.ended) { end(); return; }
            if (!acceptsEvents() || !waiting || retry !== undefined) return;
            if (audio.seeking) { resetProgress(); return; }
            sampleProgress();
            if (d.now() - lastProgress >= NO_PROGRESS_MS) recover();
        },
        error: mediaError,
        clear,
        dispose: () => { if (disposed) return; clear(); disposed = true; listeners.clear(); },
    };
}
