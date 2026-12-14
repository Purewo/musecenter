import type { PublicSongShare } from '../types';
import { cleanupAudio, playAudio, readAudioProgress, seekAudio, setAudioVolume } from './audioPlayback';
import { SongShareError, toSongShareError } from './shareClient';
import type { SongShareClient } from './shareClient';

export interface SharePlaybackState {
    token: string;
    status: 'idle' | 'loading' | 'ready' | 'error';
    data: PublicSongShare | null;
    error: SongShareError | null;
    isPlaying: boolean;
    isBuffering: boolean;
    autoplayBlocked: boolean;
    ended: boolean;
    currentTime: number;
    duration: number;
    progress: number;
    volume: number;
    playIntent: boolean;
    recovery: 'idle' | 'backoff' | 'reloading' | 'failed';
    recoveryAttempt: number;
}
export const initialSharePlaybackState = (token: string): SharePlaybackState => ({
    token, status: 'idle', data: null, error: null, isPlaying: false, isBuffering: false,
    autoplayBlocked: false, ended: false, currentTime: 0, duration: 0, progress: 0, volume: 1,
    playIntent: false, recovery: 'idle', recoveryAttempt: 0,
});
export interface SharePlaybackClock {
    now: () => number;
    setTimer: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimer: (timer: ReturnType<typeof setTimeout>) => void;
}
const wallClock: SharePlaybackClock = {
    now: () => Date.now(),
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: timer => clearTimeout(timer),
};
const owners = new WeakMap<HTMLAudioElement, { wantsPlay: () => boolean }>();

/** One native element and the original public grant. No private-player or history fallback.
 * Every attempt has a finite deadline; repeated waiting/canplay never resets its budget.
 */
export function createSharePlayback(audio: HTMLAudioElement, token: string, client: SongShareClient, clock = wallClock) {
    let state = initialSharePlaybackState(token);
    const listeners = new Set<() => void>();
    let epoch = 0, playAttempt = 0, attempts = 0;
    let disposed = false, cleaning = false, blocked = false, intent = false;
    let automaticPending = false;
    const owner = { wantsPlay: () => intent && !disposed && !blocked };
    owners.set(audio, owner);
    let position = 0, lastTime = 0, lastProgress = clock.now();
    let restoring = false, interrupted = false;
    let original: PublicSongShare | null = null;
    let request: AbortController | undefined;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    let taskTimer: ReturnType<typeof setTimeout> | undefined;
    let watchTimer: ReturnType<typeof setTimeout> | undefined;
    const WINDOW = 8000, MAX_ATTEMPTS = 2;
    const emit = (patch: Partial<SharePlaybackState>) => {
        if (disposed) return;
        state = { ...state, ...patch };
        listeners.forEach(listener => listener());
    };
    const clearTask = () => { if (taskTimer !== undefined) clock.clearTimer(taskTimer); taskTimer = undefined; };
    const clearWatch = () => { if (watchTimer !== undefined) clock.clearTimer(watchTimer); watchTimer = undefined; };
    const clearExpiry = () => { if (expiryTimer !== undefined) clock.clearTimer(expiryTimer); expiryTimer = undefined; };
    const invalidate = () => {
        ++epoch; ++playAttempt; request?.abort(); request = undefined; clearTask(); clearWatch();
    };
    const stop = () => {
        cleaning = true;
        cleanupAudio(audio);
        cleaning = false;
    };
    const capture = () => {
        if (!restoring && !interrupted && audio.src && Number.isFinite(audio.currentTime)) position = Math.max(0, audio.currentTime);
    };
    const fail = (error: SongShareError) => {
        if (disposed) return;
        capture(); invalidate(); blocked = error.terminal; intent = false; interrupted = true;
        restoring = false; stop();
        if (blocked) clearExpiry();
        emit({ status: 'error', error, isPlaying: false, isBuffering: false, playIntent: false,
            recovery: 'failed', autoplayBlocked: false, ...(blocked ? { data: null } : {}) });
    };
    const expired = () => {
        if (original && clock.now() >= original.expiresAt * 1000) {
            fail(new SongShareError('expired', '分享已失效', 410, 41000)); return true;
        }
        return false;
    };
    const valid = (g: number) => !disposed && !blocked && g === epoch && !expired();
    const usable = () => !disposed && !blocked && !expired() && state.status === 'ready' && !!state.data;
    const scheduleExpiry = () => {
        clearExpiry();
        if (!original) return;
        expiryTimer = clock.setTimer(() => { expiryTimer = undefined; if (!expired()) scheduleExpiry(); },
            Math.min(2147483647, Math.max(1, original.expiresAt * 1000 - clock.now())));
    };
    const retryable = (error: SongShareError) =>
        error.kind === 'network' || error.kind === 'playback' ||
        (error.kind === 'unavailable' && [502, 503].includes(error.status));
    const armWatch = () => {
        if (watchTimer !== undefined) return;
        if (!intent || !usable() || state.recovery === 'backoff') return;
        watchTimer = clock.setTimer(() => {
            watchTimer = undefined;
            if (!intent || !usable()) return;
            // A seek can suspend timeupdate; it still has a finite recovery window.
            progress();
            if (clock.now() - lastProgress >= WINDOW) recover();
            else armWatch();
        }, 1000);
    };
    const recover = (error = new SongShareError('playback', '播放中断')) => {
        if (!intent || !usable() || state.recovery === 'backoff') return;
        capture(); invalidate(); restoring = false; interrupted = true; stop();
        if (!retryable(error) || attempts >= MAX_ATTEMPTS) { fail(error); return; }
        const generation = epoch;
        ++attempts;
        emit({ isPlaying: false, playIntent: true, isBuffering: true, error: null,
            recovery: 'backoff', recoveryAttempt: attempts });
        taskTimer = clock.setTimer(() => {
            taskTimer = undefined;
            if (valid(generation) && intent) void run();
        }, attempts === 1 ? 1000 : 3000);
    };
    const playNative = async () => {
        if (!intent || !usable() || restoring) return;
        const generation = epoch, attempt = ++playAttempt;
        // Consumed once, before awaiting native play; renders/media events cannot retry it.
        const automatic = automaticPending; automaticPending = false;
        emit({ autoplayBlocked: false, ended: false });
        try {
            await playAudio(audio);
            if (!valid(generation) || attempt !== playAttempt) {
                // A deferred play must not undo pause/unmount. Do not stop a newer play.
                if (!owners.get(audio)?.wantsPlay()) { cleaning = true; audio.pause(); cleaning = false; }
                return;
            }
            emit({ isPlaying: !audio.paused });
            armWatch();
        } catch (error) {
            if (!valid(generation) || attempt !== playAttempt || !intent) return;
            if (automatic || (error as Error)?.name === 'NotAllowedError') {
                intent = false; clearTask(); clearWatch();
                cleaning = true; audio.pause(); cleaning = false;
                emit({ autoplayBlocked: true, playIntent: false, isPlaying: false, isBuffering: false, recovery: 'idle' });
            } else if ((error as Error)?.name !== 'AbortError') recover();
            // Unexpected AbortError also remains covered by the finite watchdog.
        }
    };
    const tryRestore = () => {
        if (!restoring || !usable()) return false;
        if (audio.readyState !== undefined && audio.readyState < 1) return false;
        if (!Number.isFinite(audio.duration) || audio.duration <= 0) return false;
        const target = Math.min(position, Math.max(0, audio.duration - .01));
        // Empty seekable is not evidence that a nonzero restore is possible.
        if (target > 0 && audio.seekable && (!audio.seekable.length ||
            !Array.from({ length: audio.seekable.length }, (_, i) =>
                target >= audio.seekable.start(i) && target <= audio.seekable.end(i)).some(Boolean))) return false;
        try {
            seekAudio(audio, target);
            if (Math.abs(audio.currentTime - target) > .25) return false;
        } catch { return false; }
        position = target; restoring = false; lastTime = target; lastProgress = clock.now();
        emit(readAudioProgress(audio, state.data!.song.duration));
        if (intent) void playNative();
        return true;
    };
    const progress = () => {
        if (!usable() || state.recovery === 'backoff') return;
        if (restoring) { tryRestore(); return; }
        const measured = readAudioProgress(audio, state.data!.song.duration);
        // Metadata/timeupdate from reset src must not overwrite the recovery point.
        if (intent && !audio.seeking && measured.currentTime > lastTime + .05) {
            lastProgress = clock.now();
            emit({ isBuffering: false, recovery: 'idle', error: null });
        }
        lastTime = measured.currentTime; position = measured.currentTime;
        emit(measured);
    };
    const run = async () => {
        invalidate();
        const generation = epoch;
        const currentRequest = new AbortController(); request = currentRequest;
        interrupted = false; restoring = position > 0; lastProgress = clock.now();
        emit({ status: original ? 'ready' : 'loading', error: null, isBuffering: intent,
            playIntent: intent, recovery: original ? 'reloading' : 'idle', autoplayBlocked: false });
        const timedOut = () => {
            taskTimer = undefined;
            if (!valid(generation)) return;
            currentRequest.abort(); request = undefined;
            if (original && intent) recover(new SongShareError('network', '暂时无法连接'));
            else fail(new SongShareError('network', '暂时无法连接'));
        };
        taskTimer = clock.setTimer(timedOut, WINDOW);
        try {
            const data = await client.get(token, currentRequest.signal, original?.song.id);
            if (!valid(generation) || currentRequest.signal.aborted) return;
            clearTask(); request = undefined;
            if (original && (data.song.id !== original.song.id || data.shareId !== original.shareId ||
                data.createdAt !== original.createdAt || data.expiresAt !== original.expiresAt))
                throw new SongShareError('invalid', '分享无效');
            original ??= data;
            emit({ data, duration: data.song.duration, status: 'ready' });
            if (expired()) return;
            scheduleExpiry();
            restoring = position > 0;
            audio.preload = 'auto'; // Starts transport, not a claim of complete caching.
            audio.crossOrigin = 'anonymous';
            audio.src = client.streamUrl(token, data.song.id);
            audio.load();
            lastTime = position; lastProgress = clock.now();
            emit({ recovery: attempts ? 'reloading' : 'idle' });
            armWatch();
            if (!restoring && intent) await playNative();
            else tryRestore();
        } catch (error) {
            if (!valid(generation) || currentRequest.signal.aborted) return;
            clearTask(); request = undefined;
            const failure = toSongShareError(error);
            if (original && intent && retryable(failure)) recover(failure);
            else fail(failure);
        }
    };
    const pause = () => {
        if (disposed) return;
        capture();
        interrupted ||= restoring || !!request || state.recovery === 'backoff' || state.recovery === 'reloading';
        intent = false; automaticPending = false; invalidate(); restoring = false;
        cleaning = true; audio.pause(); cleaning = false;
        emit({ isPlaying: false, playIntent: false, isBuffering: false, recovery: 'idle' });
    };
    const events: Record<string, () => void> = {
        timeupdate: progress, durationchange: progress, loadedmetadata: progress, progress,
        seeked: () => { progress(); },
        play: () => { if (!cleaning && usable() && intent) emit({ isPlaying: true, ended: false, autoplayBlocked: false }); },
        playing: () => { if (!cleaning && usable() && intent && !restoring) emit({ isPlaying: true, isBuffering: false }); },
        pause: () => { if (!cleaning && !restoring && audio.paused && state.isPlaying && !audio.error && intent) pause(); },
        waiting: () => { if (usable() && intent) { emit({ isBuffering: true }); armWatch(); } },
        stalled: () => { if (usable() && intent) { emit({ isBuffering: true }); armWatch(); } },
        canplay: () => { if (usable()) { if (restoring) tryRestore(); else if (intent) emit({ isBuffering: false }); } },
        ended: () => { if (usable() && !restoring && state.recovery !== 'backoff') {
            intent = false; invalidate(); emit({ isPlaying: false, playIntent: false, isBuffering: false, ended: true, recovery: 'idle' });
        } },
        error: () => { if (!cleaning) recover(); },
    };
    Object.entries(events).forEach(([name, listener]) => audio.addEventListener(name, listener));
    return {
        getSnapshot: () => state,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        load: async (autoPlay = true) => {
            if (disposed || blocked || expired()) return;
            capture(); invalidate(); stop(); attempts = 0; intent = autoPlay; automaticPending = autoPlay; restoring = false;
            emit({ recoveryAttempt: 0, ended: false });
            await run();
        },
        retry: async () => {
            if (disposed || blocked || expired()) return;
            // Explicit action starts a fresh finite budget; the grant/deadline stay fixed.
            intent = true; automaticPending = false; attempts = 0; invalidate(); stop(); restoring = false;
            emit({ recoveryAttempt: 0, ended: false });
            await run();
        },
        play: async () => {
            if (!usable()) return;
            intent = true; automaticPending = false; lastProgress = clock.now();
            emit({ playIntent: true, autoplayBlocked: false });
            if (interrupted) { attempts = 0; await run(); }
            else { armWatch(); await playNative(); }
        },
        pause,
        seek: (seconds: number) => {
            if (!usable() || !Number.isFinite(seconds)) return;
            const wasInterrupted = interrupted || restoring || !!request || state.recovery !== 'idle';
            position = Math.max(0, Math.min(seconds, state.duration || seconds));
            invalidate(); restoring = false; interrupted = wasInterrupted;
            lastTime = position; lastProgress = clock.now();
            emit({ currentTime: position, progress: state.duration ? position / state.duration * 100 : 0,
                isBuffering: false, recovery: 'idle' });
            if (wasInterrupted && intent) void run();
            else { try { seekAudio(audio, position); } catch { interrupted = true; } armWatch(); }
        },
        setVolume: (volume: number) => { if (!disposed) emit({ volume: setAudioVolume(audio, volume) }); },
        checkExpiry: expired,
        // Only explicit authorization rejection may stop the player from a
        // companion scoped request. Lyric/provider errors must stay isolated.
        rejectGrant: (error: SongShareError) => { if (error.terminal) fail(error); },
        dispose: () => {
            if (disposed) return;
            intent = false; automaticPending = false; invalidate(); clearExpiry();
            disposed = true;
            Object.entries(events).forEach(([name, listener]) => audio.removeEventListener(name, listener));
            stop(); listeners.clear();
        },
    };
}
export type SharePlayback = ReturnType<typeof createSharePlayback>;
