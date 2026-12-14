import type { PublicSongShare, CreatedSongShare, PublicShareLyrics } from '../types';
import { apiClient, getBackendBaseUrl } from './apiClient';
import { getShareLocation, shareApiUrl, resolveShareArtwork, validShareToken, validShareSongId, buildSharePageUrl } from './shareUrls';
import type { ShareLocationOptions, ShareLocation } from './shareUrls';
import { ApiError } from './apiErrors';

export const SHARE_COVER_MAX_BYTES = 10 * 1024 * 1024;

export type SongShareErrorKind = 'expired' | 'invalid' | 'not_found' | 'unavailable' | 'network' | 'configuration' | 'contract' | 'initialization' | 'playback' | 'authentication';
export class SongShareError extends Error {
    constructor(public kind: SongShareErrorKind, message: string, public status = 0, public code?: number, public retryAfterMs?: number) { super(message); this.name = 'SongShareError'; }
    get terminal() { return ['expired', 'invalid', 'not_found'].includes(this.kind); }
}
export function shareErrorForStatus(status: number, code?: number): SongShareError {
    if (status === 410 || code === 41000) return new SongShareError('expired', '分享已失效', status, code);
    if (status === 400 || status === 403 || code === 41003) return new SongShareError('invalid', '分享无效', status, code);
    if (status === 401) return new SongShareError('authentication', '请先登录', status, code);
    if (status === 404 && code !== 40401) return new SongShareError('not_found', '分享不存在', status, code);
    return new SongShareError('unavailable', '歌曲暂不可用', status, code);
}
const publicShareError = (status: number, code?: number) => status === 401 || code === 41001
    ? new SongShareError('unavailable', '分享暂不可用', status, code)
    : shareErrorForStatus(status, code);
export const toSongShareError = (error: unknown): SongShareError => {
    if (error instanceof SongShareError) return error;
    if (error instanceof ApiError) {
        if (error.reason === 'transport') return new SongShareError('network', '暂时无法连接');
        if (error.reason === 'stale') return new SongShareError('authentication', '账号已变更');
        if (error.reason === 'contract') return new SongShareError('contract', '分享数据异常', error.status);
        if (error.status >= 200 && error.status < 300 && error.code !== undefined && error.code < 40000)
            return new SongShareError('contract', '分享数据异常', error.status, error.code);
        if (error.status) return shareErrorForStatus(error.status, error.code);
    }
    // An arbitrary JS/URL/audio/timer exception is not evidence of a failed fetch.
    return new SongShareError('initialization', '暂时无法播放');
};

export function getShareClientLocation(options: ShareLocationOptions = {}): ShareLocation {
    const configuredApi = getBackendBaseUrl();
    try { return getShareLocation({ ...options, apiBase: options.apiBase ?? (configuredApi !== '/api' ? configuredApi : undefined) }); }
    catch { throw new SongShareError('configuration', '分享暂不可用'); }
}

export function validatePublicShare(data: PublicSongShare): PublicSongShare {
    if (!data || !/^[a-f0-9]{32}$/.test(data.shareId) || !Number.isSafeInteger(data.createdAt) ||
        data.createdAt < 0 || !Number.isSafeInteger(data.expiresAt) || data.expiresAt - data.createdAt !== 86400 ||
        !validShareSongId(data.song?.id) || typeof data.song.title !== 'string' || typeof data.song.artist !== 'string' ||
        !Number.isFinite(data.song.duration) || data.song.duration < 0 ||
        !(data.song.coverUrl === null || typeof data.song.coverUrl === 'string') || !data.sharer ||
        !(data.sharer.nickname === null || typeof data.sharer.nickname === 'string') ||
        !(data.sharer.avatarUrl === null || typeof data.sharer.avatarUrl === 'string')) throw new SongShareError('contract', '分享数据异常');
    // Copy only the public schema, never propagate extra/private response fields.
    return { shareId: data.shareId, createdAt: data.createdAt, expiresAt: data.expiresAt,
        song: { id: data.song.id, title: data.song.title, artist: data.song.artist, duration: data.song.duration, coverUrl: data.song.coverUrl },
        sharer: { nickname: data.sharer.nickname, avatarUrl: data.sharer.avatarUrl } };
}

export function validateShareLyrics(value: unknown, songId: string): PublicShareLyrics {
    const data = value as PublicShareLyrics;
    if (!data || data.trackId !== songId || data.timeUnit !== 'seconds') throw new SongShareError('contract', '歌词数据异常');
    if (data.status === 'not_found' && data.format === 'none' && data.lrcContent === null && data.source === null)
        return { trackId: songId, timeUnit: 'seconds', status: 'not_found', format: 'none', lrcContent: null, source: null };
    if (data.status !== 'found' || !['lrc', 'text'].includes(data.format) ||
        typeof data.lrcContent !== 'string' || !data.lrcContent.trim() || new TextEncoder().encode(data.lrcContent).length > 1048576 ||
        !['Manual', 'Aggregated'].includes(data.source)) throw new SongShareError('contract', '歌词数据异常');
    return { trackId: songId, timeUnit: 'seconds', status: 'found', format: data.format, lrcContent: data.lrcContent, source: data.source };
}

export function createSongShareClient(config = getShareClientLocation()) {
    const read = async (token: string, signal?: AbortSignal, head = false, songId?: string) => {
        if (!validShareToken(token)) throw new SongShareError('invalid', '分享无效');
        let response: Response;
        let url: string;
        try { url = shareApiUrl(token, config, head ? 'stream' : undefined, songId); }
        catch { throw new SongShareError('configuration', '分享暂不可用'); }
        try {
            response = await fetch(url, {
                method: head ? 'HEAD' : 'GET', signal, credentials: 'omit', cache: 'no-store',
                referrerPolicy: 'no-referrer', redirect: 'error',
            });
        } catch (error) {
            if ((error as Error).name === 'AbortError') throw error;
            throw new SongShareError('network', '暂时无法连接');
        }
        if (head) {
            if (!response.ok) throw publicShareError(response.status);
            return null;
        }
        let body: { code: number; data: PublicSongShare };
        try { body = await response.json(); }
        catch { throw response.ok ? new SongShareError('contract', '分享数据异常', response.status) : publicShareError(response.status); }
        if (!body || typeof body !== 'object' || typeof body.code !== 'number') throw response.ok ? new SongShareError('contract', '分享数据异常', response.status) : publicShareError(response.status);
        if (!response.ok || body.code !== 20000) {
            if (response.ok && body.code < 40000) throw new SongShareError('contract', '分享数据异常', response.status, body.code);
            throw publicShareError(response.status, body.code);
        }
        const data = validatePublicShare(body.data);
        if (songId !== undefined && data.song.id !== songId) throw new SongShareError('invalid', '分享无效');
        try {
            return { ...data, song: { ...data.song, coverUrl: resolveShareArtwork(data.song.coverUrl, token, 'cover', config) },
                sharer: { ...data.sharer, avatarUrl: resolveShareArtwork(data.sharer.avatarUrl, token, 'avatar', config) } };
        } catch { throw new SongShareError('contract', '分享数据异常', response.status); }
    };
    // One scoped image request, with a bounded body. Never use the private library
    // or an arbitrary URL from metadata as a fallback.
    const coverResponse = async (token: string, songId: string, signal?: AbortSignal, head = false) => {
        if (!validShareToken(token) || !validShareSongId(songId)) throw new SongShareError('invalid', '分享无效');
        let response: Response;
        try {
            response = await fetch(shareApiUrl(token, config, 'cover', songId), {
                method: head ? 'HEAD' : 'GET', signal, credentials: 'omit', cache: 'no-store',
                referrerPolicy: 'no-referrer', redirect: 'error',
            });
        } catch (error) {
            if ((error as Error).name === 'AbortError') throw error;
            throw new SongShareError('network', '封面暂不可用');
        }
        if (response.status === 404) {
            await response.body?.cancel();
            // Image absence and a deleted grant both use404/40400. Re-read the
            // same grant so a revoked share is never treated as optional art.
            await read(token, signal, false, songId);
            return null;
        }
        if (response.status !== 200) {
            await response.body?.cancel();
            if (response.ok) throw new SongShareError('contract', '封面数据异常', response.status);
            throw publicShareError(response.status);
        }
        const mime = response.headers.get('Content-Type')?.split(';')[0].toLowerCase();
        const length = response.headers.get('Content-Length');
        if (!mime || !/^image\/(png|jpeg|webp|gif|avif|bmp|x-ms-bmp)$/.test(mime) ||
            response.headers.has('Content-Range') || length !== null && (!/^\d+$/.test(length) || Number(length) > SHARE_COVER_MAX_BYTES)) {
            await response.body?.cancel();
            throw new SongShareError('contract', '封面数据异常');
        }
        return response;
    };
    return {
        config,
        coverProbe: (token: string, songId: string, signal?: AbortSignal) => coverResponse(token, songId, signal, true).then(response => !!response),
        cover: async (token: string, songId: string, signal?: AbortSignal): Promise<Blob | null> => {
            const response = await coverResponse(token, songId, signal);
            if (!response) return null;
            const reader = response.body?.getReader();
            if (!reader) throw new SongShareError('contract', '封面数据异常');
            const parts: Uint8Array[] = []; let bytes = 0;
            try {
                for (;;) {
                    const next = await reader.read();
                    if (next.done) break;
                    bytes += next.value.byteLength;
                    if (bytes > SHARE_COVER_MAX_BYTES) throw new SongShareError('contract', '封面过大');
                    parts.push(next.value);
                }
                const length = response.headers.get('Content-Length');
                if (!bytes || length !== null && bytes !== Number(length)) throw new SongShareError('contract', '封面数据不完整');
                return new Blob(parts as BlobPart[], { type: response.headers.get('Content-Type')!.split(';')[0] });
            } catch (error) {
                if ((error as Error).name === 'AbortError' || error instanceof SongShareError) throw error;
                throw new SongShareError('network', '封面暂不可用');
            } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
        },
        lyrics: async (token: string, songId: string, signal?: AbortSignal): Promise<PublicShareLyrics> => {
            if (!validShareToken(token) || !validShareSongId(songId)) throw new SongShareError('invalid', '分享无效');
            let url: string;
            try { url = shareApiUrl(token, config, 'lyrics', songId); }
            catch { throw new SongShareError('configuration', '歌词暂不可用'); }
            let response: Response;
            try {
                response = await fetch(url, {
                    method: 'GET', signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error',
                });
            } catch (error) {
                if ((error as Error).name === 'AbortError') throw error;
                throw new SongShareError('network', '歌词暂不可用');
            }
            let body: { code: number; data: unknown };
            try { body = await response.json(); }
            catch { throw response.ok ? new SongShareError('contract', '歌词数据异常') : publicShareError(response.status); }
            if (!body || typeof body.code !== 'number') throw new SongShareError('contract', '歌词数据异常');
            if (response.status !== 200 || body.code !== 20000) {
                if (response.status === 502 && body.code === 50201) throw new SongShareError('unavailable', '歌词暂不可用', 502, 50201);
                if (response.ok) throw new SongShareError('contract', '歌词数据异常', response.status, body.code);
                const error = publicShareError(response.status, body.code);
                // The backend sends delay-seconds. Clamp untrusted hints so an
                // overloaded source cannot create an unbounded recovery cycle.
                const retryAfter = response.headers.get('Retry-After');
                if (retryAfter !== null && /^\d+$/.test(retryAfter))
                    error.retryAfterMs = Math.min(3000, Math.max(1000, Number(retryAfter) * 1000));
                throw error;
            }
            return validateShareLyrics(body.data, songId);
        },
        get: (token: string, signal?: AbortSignal, songId?: string) => read(token, signal, false, songId) as Promise<PublicSongShare>,
        probe: (token: string, songId: string, signal?: AbortSignal) => read(token, signal, true, songId).then(() => {}),
        streamUrl: (token: string, songId: string) => shareApiUrl(token, config, 'stream', songId),
        create: async (songId: string, signal?: AbortSignal): Promise<{ data: CreatedSongShare; url: string }> => {
            if (!validShareSongId(songId)) throw new SongShareError('invalid', '歌曲不可用');
            try {
                const response = await apiClient.createSongShare(songId, signal, config.apiBase);
                const info = validatePublicShare(response);
                if (info.song.id !== songId || !validShareToken(response.shareToken)) throw new SongShareError('invalid', '分享无效');
                let url: string;
                try { url = buildSharePageUrl(response.pagePath, response.shareToken, config); }
                catch { throw new SongShareError('invalid', '分享无效'); }
                return { data: { ...info, shareToken: response.shareToken, pagePath: response.pagePath }, url };
            } catch (error) { throw toSongShareError(error); }
        },
    };
}
export type SongShareClient = ReturnType<typeof createSongShareClient>;
