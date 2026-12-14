import type { SharePlayback, SharePlaybackClock, SharePlaybackState } from './sharePlayback';
import type { SongShareClient } from './shareClient';
import { SongShareError, toSongShareError } from './shareClient';

export interface ShareCoverState {
    token: string;
    trackId: string | null;
    status: 'idle' | 'loading' | 'ready' | 'empty' | 'error';
    phase: 'idle' | 'fetching' | 'decoding';
    url: string | null;
    error: SongShareError | null;
    startedAt: number | null;
    receivedAt: number | null;
    readyAt: number | null;
}
export const initialShareCoverState = (token = ''): ShareCoverState => ({ token, trackId: null, status: 'idle', phase: 'idle', url: null, error: null, startedAt: null, receivedAt: null, readyAt: null });
const wallClock: SharePlaybackClock = { now: () => Date.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: id => clearTimeout(id) };

/** Decode off the render path; a resolved HTTP body is not a displayed image. */
export function decodeShareCover(url: string, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const clean = () => { img.onload = null; img.onerror = null; signal.removeEventListener('abort', abort); };
        const fail = () => { clean(); reject(new SongShareError('contract', '封面无法显示')); };
        const abort = () => { clean(); img.src = ''; reject(new DOMException('Aborted', 'AbortError')); };
        if (signal.aborted) { abort(); return; }
        signal.addEventListener('abort', abort, { once: true });
        img.decoding = 'async'; img.loading = 'eager'; img.fetchPriority = 'high'; img.referrerPolicy = 'no-referrer';
        img.onerror = fail;
        img.onload = async () => {
            if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 25000000) { fail(); return; }
            try { if (img.decode) await img.decode(); }
            catch { if (!signal.aborted) fail(); return; }
            if (!signal.aborted) { clean(); resolve(); }
        };
        img.src = url;
    });
}
export interface ShareCoverResources {
    create: (blob: Blob) => string;
    revoke: (url: string) => void;
    decode: (url: string, signal: AbortSignal) => Promise<void>;
}
const browserResources: ShareCoverResources = { create: blob => URL.createObjectURL(blob), revoke: url => URL.revokeObjectURL(url), decode: decodeShareCover };

/** One current image, no persistent bytes/auth cache. Retry is explicit, never
 * rebuilds a grant, and does not touch audio or lyrics. Authorization of a held
 * image is rechecked every30s and when returning to the page. */
export function createShareCover(client: Pick<SongShareClient, 'cover' | 'coverProbe'>, onTerminal: (error: SongShareError) => void,
    clock = wallClock, resources = browserResources) {
    let state = initialShareCoverState(), key = '', deadline = 0, generation = 0, disposed = false;
    let request: AbortController | undefined, objectUrl: string | null = null;
    let timeout: ReturnType<typeof setTimeout> | undefined, expiry: ReturnType<typeof setTimeout> | undefined, validation: ReturnType<typeof setTimeout> | undefined;
    const listeners = new Set<() => void>();
    const emit = (patch: Partial<ShareCoverState>) => { if (!disposed) { state = { ...state, ...patch }; listeners.forEach(fn => fn()); } };
    const clearValidation = () => { if (validation !== undefined) clock.clearTimer(validation); validation = undefined; };
    const clearExpiry = () => { if (expiry !== undefined) clock.clearTimer(expiry); expiry = undefined; };
    const cancel = () => { ++generation; request?.abort(); request = undefined;
        if (timeout !== undefined) clock.clearTimer(timeout); timeout = undefined; clearValidation(); };
    const release = () => { if (objectUrl) resources.revoke(objectUrl); objectUrl = null; };
    const reject = (error: SongShareError) => {
        cancel(); release();
        emit({ status: 'error', phase: 'idle', url: null, error });
        if (error.terminal) { clearExpiry(); onTerminal(error); }
    };
    const expired = () => {
        if (key && clock.now() >= deadline) { reject(new SongShareError('expired', '分享已失效', 410, 41000)); return true; }
        return false;
    };
    const valid = (g: number, signal: AbortSignal) => !disposed && g === generation && !signal.aborted && !expired();
    const armValidation = () => {
        clearValidation();
        if (state.status === 'ready') validation = clock.setTimer(() => { validation = undefined; void revalidate(); }, 30000);
    };
    const begin = () => {
        cancel(); const controller = new AbortController(); request = controller; const g = generation;
        timeout = clock.setTimer(() => { if (g === generation && !disposed) reject(new SongShareError('network', '封面暂不可用')); }, 10000);
        return { controller, g };
    };
    const finish = (controller: AbortController) => {
        if (request === controller) { request = undefined; if (timeout !== undefined) clock.clearTimer(timeout); timeout = undefined; armValidation(); }
    };
    const load = async () => {
        if (disposed || !key || request || state.error?.terminal || expired()) return;
        const { controller, g } = begin(); release();
        emit({ status: 'loading', phase: 'fetching', url: null, error: null, startedAt: clock.now(), receivedAt: null, readyAt: null });
        try {
            const blob = await client.cover(state.token, state.trackId!, controller.signal);
            if (!valid(g, controller.signal)) return;
            if (!blob) { emit({ status: 'empty', phase: 'idle', receivedAt: clock.now() }); return; }
            objectUrl = resources.create(blob);
            const url = objectUrl;
            emit({ phase: 'decoding', receivedAt: clock.now() });
            await resources.decode(url, controller.signal);
            if (!valid(g, controller.signal)) return;
            emit({ status: 'ready', phase: 'idle', url, readyAt: clock.now() });
        } catch (error) { if (valid(g, controller.signal)) reject(toSongShareError(error)); }
        finally { finish(controller); }
    };
    const revalidate = async () => {
        if (disposed || !key || request || state.status !== 'ready' || expired()) return;
        const { controller, g } = begin();
        try {
            const exists = await client.coverProbe(state.token, state.trackId!, controller.signal);
            if (!valid(g, controller.signal)) return;
            if (!exists) { release(); emit({ status: 'empty', url: null, phase: 'idle' }); }
        } catch (error) { if (valid(g, controller.signal)) reject(toSongShareError(error)); }
        finally { finish(controller); }
    };
    return {
        getSnapshot: () => state,
        subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
        syncPlayback: (playback: SharePlaybackState) => {
            if (disposed) return;
            const data = playback.data;
            const next = data && !playback.error?.terminal ? JSON.stringify([playback.token, data.shareId, data.song.id, data.expiresAt, data.song.coverUrl]) : '';
            if (next === key) return;
            cancel(); clearExpiry(); release(); key = next;
            emit({ ...initialShareCoverState(playback.token), trackId: data?.song.id ?? null });
            if (!next) return;
            deadline = data!.expiresAt * 1000;
            if (expired()) return;
            expiry = clock.setTimer(() => { expiry = undefined; expired(); }, Math.max(1, deadline - clock.now()));
            if (data!.song.coverUrl) void load(); // Synchronous fetch initiation; not gated by another companion.
            else emit({ status: 'empty' });
        },
        retry: load,
        refresh: async () => { if (disposed || state.error?.terminal || expired()) return; cancel(); await load(); },
        revalidate,
        displayFailed: () => { if (!disposed && key) reject(new SongShareError('contract', '封面无法显示')); },
        dispose: () => { if (disposed) return; cancel(); clearExpiry(); release(); disposed = true; listeners.clear(); state = initialShareCoverState(); },
    };
}

export function connectShareCover(player: SharePlayback, cover: ReturnType<typeof createShareCover>, publish: () => void) {
    const unsubscribeCover = cover.subscribe(publish);
    const unsubscribePlayer = player.subscribe(() => { cover.syncPlayback(player.getSnapshot()); publish(); });
    cover.syncPlayback(player.getSnapshot()); publish();
    return () => { unsubscribePlayer(); unsubscribeCover(); };
}
