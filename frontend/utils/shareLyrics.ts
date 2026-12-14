import type { LyricLine, PublicShareLyrics } from '../types';
import type { SharePlayback, SharePlaybackClock, SharePlaybackState } from './sharePlayback';
import type { SongShareClient } from './shareClient';
import { SongShareError, toSongShareError } from './shareClient';
import { activeLyricIndex, parseLrc } from './lyrics';

export interface ShareLyricsState {
    token: string;
    trackId: string | null;
    status: 'idle' | 'loading' | 'ready' | 'empty' | 'error';
    format: 'lrc' | 'text' | 'none';
    source: PublicShareLyrics['source'];
    lines: LyricLine[];
    text: string;
    activeLineIndex: number;
    currentTime: number;
    error: SongShareError | null;
}
export const initialShareLyricsState = (token = ''): ShareLyricsState => ({
    token, trackId: null, status: 'idle', format: 'none', source: null, lines: [], text: '', activeLineIndex: -1, currentTime: 0, error: null,
});
const wallClock: SharePlaybackClock = { now: () => Date.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: id => clearTimeout(id) };
// Backend waits at most 6s per query; leave transport margin. Three attempts
// plus at most two 3s delays bound a load cycle to 42s (or grant expiry).
export const SHARE_LYRICS_ATTEMPT_MS = 12000;
export const SHARE_LYRICS_MAX_ATTEMPTS = 3;
const recoverable = (error: SongShareError) => error.kind === 'network' ||
    [[504, 50401], [504, 50400], [503, 50301], [503, 50300], [409, 40901]]
        .some(([status, code]) => error.status === status && error.code === code);

/** Data-only companion to the ONE existing share player. No Audio, clock-driven
 * lyric progress, private lyric API or persistent account/cache state.
 */
export function createShareLyrics(client: Pick<SongShareClient, 'lyrics'>, onTerminal: (error: SongShareError) => void, clock = wallClock) {
    let state = initialShareLyricsState();
    let key = '', epoch = 0, disposed = false, deadline = 0;
    let request: AbortController | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined, expiry: ReturnType<typeof setTimeout> | undefined;
    let recovery: ReturnType<typeof setTimeout> | undefined;
    const listeners = new Set<() => void>();
    const emit = (patch: Partial<ShareLyricsState>) => { if (!disposed) { state = { ...state, ...patch }; listeners.forEach(fn => fn()); } };
    const cancel = () => {
        ++epoch; request?.abort(); request = undefined;
        if (timeout !== undefined) clock.clearTimer(timeout); timeout = undefined;
        if (recovery !== undefined) clock.clearTimer(recovery); recovery = undefined;
    };
    const clearExpiry = () => { if (expiry !== undefined) clock.clearTimer(expiry); expiry = undefined; };
    const reject = (error: SongShareError) => {
        cancel(); if (error.terminal) clearExpiry();
        emit({ status: 'error', error, format: 'none', source: null, text: '', lines: [], activeLineIndex: -1 });
        if (error.terminal) onTerminal(error);
    };
    const expired = () => {
        if (key && clock.now() >= deadline) { reject(new SongShareError('expired', '分享已失效', 410, 41000)); return true; }
        return false;
    };
    const load = async (attempt = 1) => {
        if (disposed || !key || request || recovery !== undefined || state.error?.terminal || expired()) return;
        const generation = ++epoch, current = new AbortController(); request = current;
        emit({ status: 'loading', error: null, format: 'none', source: null, text: '', lines: [], activeLineIndex: -1 });
        const failed = (error: SongShareError) => {
            if (disposed || generation !== epoch || expired()) return;
            cancel();
            if (attempt < SHARE_LYRICS_MAX_ATTEMPTS && recoverable(error)) {
                const nextEpoch = epoch;
                recovery = clock.setTimer(() => {
                    recovery = undefined;
                    if (!disposed && nextEpoch === epoch) void load(attempt + 1);
                }, Math.min(3000, Math.max(1000, error.retryAfterMs ?? attempt * 1000)));
            } else reject(error);
        };
        timeout = clock.setTimer(() => {
            failed(new SongShareError('network', '歌词暂不可用'));
        }, SHARE_LYRICS_ATTEMPT_MS);
        try {
            const data = await client.lyrics(state.token, state.trackId!, current.signal);
            if (disposed || generation !== epoch || current.signal.aborted || expired()) return;
            const text = data.lrcContent?.replace(/\r\n?/g, '\n') ?? '';
            const lines = data.format === 'lrc' ? parseLrc(text) : [];
            // A claimed timed document must contain readable timestamps.
            if (data.format === 'lrc' && !lines.length) throw new SongShareError('contract', '歌词数据异常');
            emit({ status: data.status === 'not_found' ? 'empty' : 'ready', format: data.format, source: data.source,
                text, lines, activeLineIndex: data.format === 'lrc' ? activeLyricIndex(lines, state.currentTime) : -1 });
        } catch (error) {
            if (!current.signal.aborted) failed(toSongShareError(error));
        } finally {
            if (request === current) {
                request = undefined; if (timeout !== undefined) clock.clearTimer(timeout); timeout = undefined;
            }
        }
    };
    return {
        getSnapshot: () => state,
        subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
        syncPlayback: (playback: SharePlaybackState) => {
            if (disposed) return;
            const data = playback.data;
            const next = data && !playback.error?.terminal ? JSON.stringify([playback.token, data.shareId, data.song.id, data.expiresAt]) : '';
            if (next !== key) {
                cancel(); clearExpiry(); key = next;
                emit({ ...initialShareLyricsState(playback.token), trackId: data?.song.id ?? null, currentTime: playback.currentTime });
                if (!next) return;
                deadline = data!.expiresAt * 1000;
                if (expired()) return;
                expiry = clock.setTimer(() => { expiry = undefined; expired(); }, Math.max(1, deadline - clock.now()));
                void load();
            } else if (next && !expired()) {
                const index = state.format === 'lrc' ? activeLyricIndex(state.lines, playback.currentTime) : -1;
                if (state.currentTime !== playback.currentTime || state.activeLineIndex !== index)
                    emit({ currentTime: playback.currentTime, activeLineIndex: index });
            }
        },
        retry: () => load(),
        dispose: () => { if (disposed) return; cancel(); clearExpiry(); disposed = true; listeners.clear(); state = initialShareLyricsState(); },
    };
}

/** The hook and module tests share this binding; time comes only from the
 * existing player, including its optimistic seek/recovery point and expiry.
 */
export function connectShareLyrics(player: SharePlayback, lyrics: ReturnType<typeof createShareLyrics>, publish: () => void) {
    const unsubscribeLyrics = lyrics.subscribe(publish);
    const unsubscribePlayer = player.subscribe(() => { lyrics.syncPlayback(player.getSnapshot()); publish(); });
    lyrics.syncPlayback(player.getSnapshot()); publish();
    return () => { unsubscribePlayer(); unsubscribeLyrics(); };
}
