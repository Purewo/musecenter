import { parseUploadResponse, UploadOutcomeError } from './uploadOutcome';
import { getPlaybackTransportMode, type PlaybackTransportMode } from './playbackTransportPreference';
import { lyricsState, type LyricsData } from './lyricsState';
import { parseSearchSuggestions } from './searchSuggestions';

import {
    ApiSong,
    ApiAlbumInfo,
    ApiPlaylistInfo,
    CreatedSongShare,
    ApiPlaylistDetail,
    AccountCollectionSummary,
    PlaylistEdit,
    PlaylistCoverConfig,
    ApiResponse,
    PaginationData,
    Song,
    Album,
    Playlist,
    StorageSource,
    StorageSourceCreateRequest,
    StorageBrowseRequest,
    StorageBrowseItem,
    StoragePreviewSignResponse,
    SongMetadataEditorData, SongMetadataSave
} from '../types';
import { formatDuration, formatSize, songAudioFormat } from './formatters';
import { ApiError } from './apiErrors';
import { playlistEditBody } from './playlistCover';
import { notifyCollectionsChanged, notifySessionChanged } from './profileEvents';
import { songMetadataUpdates } from './songMetadataUpdates';
import { metadataSongId, metadataEditorBody } from './metadataEditor';

import { createWebUpgradeApi } from './webUpgradeApi';
import { isKugouMediaPath } from './kugouMediaPath';
import type { KugouTrackRef, UserProfile } from '../webUpgradeTypes';

// Use the same-origin API in production; Nginx forwards /api/ to Gunicorn.
let BACKEND_BASE_URL = '/api';
let sessionEpoch = 0;

export const getBackendBaseUrl = () => BACKEND_BASE_URL;
export const setBackendBaseUrl = (url: string) => {
    sessionEpoch++;
    BACKEND_BASE_URL = url.replace(/\/$/, '');
    lyricsCache.clear(); lyricsState.reset();
    songMetadataUpdates.reset();
    notifySessionChanged();
};

// Helper: Transform Backend Song to Frontend Song
export const mapApiSongToSong = (apiSong: ApiSong): Song => {
    // Determine the best playback URL.
    // If backend provides a 'playUrl' (direct link), prefer it to avoid proxy overhead.
    // Otherwise, fallback to the standard ID-based stream URL.
    let songUrl = apiSong.playUrl;
    if (!songUrl) {
        songUrl = `${getBackendBaseUrl()}/player/stream?id=${apiSong.id}`;
    }

    return songMetadataUpdates.reconcile({
        id: apiSong.id,
        song_id: apiSong.id,
        title: apiSong.title,
        artist: apiSong.artist,
        album: apiSong.album,
        coverUrl: resolveFileUrl(apiSong.coverUrl),
        coverSource: apiSong.coverSource, coverState: apiSong.coverState, coverVersion: apiSong.coverVersion,
        genre: apiSong.genre, year: apiSong.year, trackNumber: apiSong.trackNumber,
        duration: formatDuration(apiSong.duration),
        durationSec: apiSong.duration,
        url: songUrl,
        codec: apiSong.codec,
        audioFormat: songAudioFormat(apiSong),
        audioFormatSource: apiSong.audioFormatSource ?? (songAudioFormat(apiSong) ? 'codec' : 'unknown'),
        quality: apiSong.codec === 'flac' ? 'SQ' : 'HQ',
        fileSize: apiSong.size ? formatSize(apiSong.size) : undefined,
        sizeBytes: apiSong.size,
        source: 'backend',
        sourceId: apiSong.sourceId,
        sourceType: apiSong.sourceType,
        isAvailable: apiSong.isAvailable,
        isFavorite: false, // Default, usually merged later
        isVip: false // Not in basic spec, default false
    });
};

export const resolveFileUrl = (url?: string | null): string => {
    if (!url) return '';
    if (url.startsWith('http')) return url;
    // Preserve relative URLs for same-origin deployments.
    if (url.startsWith('/')) {
        const backendBase = getBackendBaseUrl();
        if (url.startsWith('/api/')) return `${backendBase}${url.slice(4)}`;
        if (/^https?:\/\//i.test(backendBase)) {
            return `${new URL(backendBase).origin}${url}`;
        }
        return url;
    }
    return url;
};

export const TOKEN_KEY = 'sonicmusic.token';
export const setAuthToken = (token: string | null) => {
    sessionEpoch++;
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    lyricsCache.clear(); lyricsState.reset();
    songMetadataUpdates.reset();
    notifySessionChanged();
};

export async function resolveKugouAudioUrl(path: string, signal: AbortSignal): Promise<string> {
    if (!isKugouMediaPath(path)) throw new ApiError('Invalid KuGou media path', 0, undefined, 'contract');
    const backend = BACKEND_BASE_URL;
    const epoch = sessionEpoch;
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) throw new ApiError('KuGou media requires login', 401);
    signal.throwIfAborted();
    const response = await fetch(backend + path.slice('/api'.length), {
        headers: { Authorization: 'Bearer ' + token, 'X-Muse-Resolve': '1' },
        credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
    });
    if (!response.ok) {
        throw new ApiError('KuGou direct audio unavailable', response.status);
    }
    const payload = await response.json();
    signal.throwIfAborted();
    if (epoch !== sessionEpoch || token !== localStorage.getItem(TOKEN_KEY) || backend !== BACKEND_BASE_URL) {
        throw new ApiError('Account or backend changed; stale response ignored', 0, undefined, 'stale');
    }
    const directUrl = typeof payload?.data?.url === 'string' ? payload.data.url.trim() : '';
    if (!/^https?:\/\//i.test(directUrl)) {
        throw new ApiError('Invalid KuGou direct audio URL', 0, undefined, 'contract');
    }
    return directUrl;
}

export async function fetchKugouMedia(path: string, kind: 'audio' | 'image', signal: AbortSignal): Promise<Blob> {
    if (!isKugouMediaPath(path)) throw new ApiError('Invalid KuGou media path', 0, undefined, 'contract');
    const backend = BACKEND_BASE_URL;
    const epoch = sessionEpoch;
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) throw new ApiError('KuGou media requires login', 401);
    signal.throwIfAborted();
    const response = await fetch(backend + path.slice('/api'.length), {
        headers: { Authorization: 'Bearer ' + token },
        credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
    });
    const mime = response.headers.get('Content-Type')?.split(';')[0].toLowerCase() ?? '';
    const limit = (kind === 'image' ? 8 : 256) * 1024 * 1024;
    if (!response.ok || !response.body || Number(response.headers.get('Content-Length')) > limit ||
        (kind === 'image' && !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime))) {
        await response.body?.cancel();
        throw new ApiError('KuGou media unavailable', response.ok ? 0 : response.status);
    }
    const reader = response.body.getReader();
    const chunks: ArrayBuffer[] = [];
    let size = 0;
    try {
        for (;;) {
            signal.throwIfAborted();
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > limit) throw new ApiError('KuGou media exceeds the playback size limit', 413);
            chunks.push(value.slice().buffer);
        }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
    signal.throwIfAborted();
    if (epoch !== sessionEpoch || token !== localStorage.getItem(TOKEN_KEY) || backend !== BACKEND_BASE_URL) {
        throw new ApiError('Account or backend changed; stale response ignored', 0, undefined, 'stale');
    }
    if (!size) throw new ApiError('Empty KuGou media', 0, undefined, 'contract');
    return new Blob(chunks, { type: mime });
}

async function apiFetch<T>(endpoint: string, options: RequestInit = {}, baseUrl = BACKEND_BASE_URL, requireEnvelope = false): Promise<T> {
    const requestBackend = BACKEND_BASE_URL;
    const epoch = sessionEpoch;
    options.signal?.throwIfAborted();
    const url = `${baseUrl}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

    // Add default headers
    const headers = new Headers(options.headers);
    if (options.body instanceof FormData) {
        headers.delete('Content-Type'); // Browser supplies the multipart boundary.
    } else if (!headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
    }

    const token = localStorage.getItem(TOKEN_KEY);
    if (token) {
        headers.set('Authorization', `Bearer ${token}`);
    }

    let response: Response;
    try { response = await fetch(url, { ...options, headers }); }
    catch (error) {
        if ((error as Error)?.name === 'AbortError') throw error;
        throw new ApiError('Request could not connect', 0, undefined, 'transport');
    }

    let result: any;
    try {
        result = await response.json();
    } catch {
        options.signal?.throwIfAborted();
        if (!response.ok) {
            throw new ApiError(`API Error: ${response.status} ${response.statusText}`, response.status);
        }
        throw new ApiError('API response is not JSON; check the /api proxy configuration', response.status, undefined, 'contract');
    }

    // An old request may not expire a new account or emit its mutation events.
    options.signal?.throwIfAborted();
    if (epoch !== sessionEpoch || token !== localStorage.getItem(TOKEN_KEY) || requestBackend !== BACKEND_BASE_URL) {
        throw new ApiError('Account or backend changed; stale response ignored', 0, undefined, 'stale');
    }
    if (requireEnvelope && (!result || typeof result !== 'object' || typeof result.code !== 'number' || !('data' in result))) {
        throw new ApiError('Invalid API response envelope', response.status, undefined, 'contract');
    }

    // Auto-unwrap standard response wrapper
    if (result && typeof result === 'object' && 'code' in result) {
        if (result.code === 41001) {
            sessionEpoch++;
            localStorage.removeItem(TOKEN_KEY);
            lyricsCache.clear(); lyricsState.reset();
            songMetadataUpdates.reset();
            window.dispatchEvent(new CustomEvent('auth:expired'));
            throw new ApiError("登录已过期，请重新登录", response.status, result.code);
        }
        if (result.code === 41003) {
            window.dispatchEvent(new CustomEvent('auth:forbidden'));
            throw new ApiError("你没有权限执行此操作", response.status, result.code);
        }
        if (result.code === 42900) {
            throw new ApiError("请求过于频繁，请稍后再试", response.status, result.code);
        }
        // Specific error mapping can be added here or handled by callers
        if (result.code !== 20000) {
            // Keep the API code for specific handling if needed
            throw new ApiError(result.message || `API Error Code: ${result.code}`, response.status, result.code);
        }
        if (!response.ok) throw new ApiError(`API Error: ${response.status}`, response.status, result.code);
        if (options.method && options.method !== 'GET') {
            if (endpoint === '/player/interactions/favorite' || endpoint === '/user/favorites/add') notifyCollectionsChanged(['favorites']);
            if (endpoint === '/player/interactions/play') notifyCollectionsChanged(['history']);
            if (endpoint.startsWith('/playlists/')) notifyCollectionsChanged(['playlists']);
        }
        return ('data' in result) ? (result.data as T) : ({} as T);
    }

    if (!response.ok) {
        throw new ApiError(`API Error: ${response.status} ${response.statusText}`, response.status);
    }

    return result as T;
}

// Lyrics Cache
const lyricsCache = new Map<string, Promise<any>>();
function invalidateSongLyrics(id: string) {
    lyricsCache.delete(id);
    lyricsState.invalidate(id);
}
if (typeof window !== 'undefined') window.addEventListener('storage', event => {
    if (event.key === TOKEN_KEY || event.key === null) { sessionEpoch++; lyricsCache.clear(); lyricsState.reset(); }
});


const upgradeApi = createWebUpgradeApi((path, init) => apiFetch(path, init, undefined, true));

export const apiClient = {
    ...upgradeApi,
    applySongScrape: async (...args: Parameters<typeof upgradeApi.applySongScrape>) => {
        const context = songMetadataUpdates.getContext();
        const result = await upgradeApi.applySongScrape(...args);
        if (result.status === 'updated') {
            const id = String(result.song.id);
            songMetadataUpdates.publish({ ...result.song, id }, resolveFileUrl(result.song.coverUrl), context);
            // Inferred lyrics can also change after a metadata-only write.
            invalidateSongLyrics(id);
        }
        return result;
    },
    getKugouLyrics: (track: KugouTrackRef, title: string, artist: string, signal?: AbortSignal) => {
        const params = new URLSearchParams({ hash: track.hash, trackName: title, artist, duration: String(Math.round(track.duration || 0)) });
        return apiFetch<LyricsData>('/lyrics/search?' + params, { signal, cache: 'no-store' }, undefined, true);
    },
    // Authenticated account history; never use browser history or demo fallbacks.
    getSearchHistory: (signal?: AbortSignal) =>
        apiFetch<import('./searchHistory').SearchHistoryData>('/user/search-history', { signal, cache: 'no-store' }, undefined, true),
    submitSearchHistory: (keyword: string, signal?: AbortSignal) =>
        apiFetch<import('./searchHistory').SearchHistoryData>('/user/search-history', { method: 'POST', body: JSON.stringify({ keyword }), signal, cache: 'no-store' }, undefined, true),
    clearSearchHistory: (signal?: AbortSignal) =>
        apiFetch<import('./searchHistory').SearchHistoryData>('/user/search-history', { method: 'DELETE', signal, cache: 'no-store' }, undefined, true),
    getPlaybackTransport: (songId:string, signal?:AbortSignal, mode:PlaybackTransportMode = getPlaybackTransportMode()) => apiFetch<import('./playbackBuffer').PlaybackTransport>(`/player/transport?id=${encodeURIComponent(songId)}&mode=${mode}`,{signal,cache:'no-store'}),
    // Share creation requires the existing login JWT. Anonymous reads use shareClient.
    createSongShare: (songId: string, signal?: AbortSignal, apiBase?: string) =>
        apiFetch<CreatedSongShare>('/shares', {
            method: 'POST', body: JSON.stringify({ songId }), signal, cache: 'no-store', referrerPolicy: 'no-referrer',
        }, apiBase, true),
    // --- Auth ---
    login: (username: string, password: string) =>
        apiFetch<{ token: string; user: any }>('/auth/login', {
            method: 'POST', body: JSON.stringify({ username, password })
        }),
    register: (username: string, password: string, nickname?: string) =>
        apiFetch<{ token: string; user: any }>('/auth/register', {
            method: 'POST', body: JSON.stringify({ username, password, nickname })
        }),
    logout: () => {
        const request = apiFetch<void>('/auth/logout', { method: 'POST' }).catch(() => {});
        setAuthToken(null);
        window.dispatchEvent(new CustomEvent('auth:expired'));
        return request;
    },
    getMe: (signal?: AbortSignal) => apiFetch<{ user: Pick<UserProfile, 'id'> & Partial<UserProfile> & { username?: string } }>('/auth/me', { signal, cache: 'no-store' }),

    // --- Library ---
    scanLibrary: () => apiFetch<void>('/library/actions/scan', { method: 'POST' }),

    scanSource: (sourceId: string) => apiFetch<void>('/library/actions/scan', {
        method: 'POST',
        body: JSON.stringify({ targetSourceId: sourceId, fullRescan: true })
    }),

    getScanStatus: () => apiFetch<{ isScanning: boolean; processedCount: number; currentFile: string; currentSourceId?: string }>('/library/status'),

    getLibrarySongs: (page = 1, pageSize = 50, sourceId?: string, query?: string, signal?: AbortSignal) => {
        let url = `/library/songs?page=${page}&pageSize=${pageSize}`;
        if (sourceId) {
            url += `&sourceId=${encodeURIComponent(sourceId)}`;
        }
        const keyword = query?.trim();
        if (keyword) {
            url += `&q=${encodeURIComponent(keyword)}`;
        }
        return apiFetch<{ list: ApiSong[]; pagination: PaginationData }>(url, { signal });
    },

    getLibrarySongDetail: (id: string) => apiFetch<ApiSong>(`/library/songs/${id}`),

    // --- Storage Sources (v3.4.1 + v3.5.0) ---
    getStorageSources: () => apiFetch<StorageSource[]>('/storage/sources'),

    // --- User Management & Admin ---
    changePassword: (oldPw: string, newPw: string) =>
        apiFetch<any>('/auth/change-password', {
            method: 'POST',
            body: JSON.stringify({ oldPassword: oldPw, newPassword: newPw })
        }),
    adminGetUsers: () => apiFetch<any[]>('/admin/users'),
    adminChangeUserRole: (username: string, role: 'admin'|'user') =>
        apiFetch<any>(`/admin/users/${username}/role`, {
            method: 'PUT',
            body: JSON.stringify({ role })
        }),
    adminChangeUserStatus: (username: string, is_active: boolean) =>
        apiFetch<any>(`/admin/users/${username}/status`, {
            method: 'PUT',
            body: JSON.stringify({ is_active })
        }),

    addStorageSource: (data: StorageSourceCreateRequest) =>
        apiFetch<StorageSource>('/storage/sources', { method: 'POST', body: JSON.stringify(data) }),

    deleteStorageSource: (id: string, cleanupData = true) =>
        apiFetch<void>(`/storage/sources/${id}?cleanupData=${cleanupData}`, { method: 'DELETE' }),

    testStorageConnection: (data: StorageSourceCreateRequest) =>
        apiFetch<{ success: boolean; message: string }>('/storage/sources/test', { method: 'POST', body: JSON.stringify(data) }),

    // Browse Remote Directory (v3.5.0 + v3.5.7 metadata)
    browseStorage: (data: StorageBrowseRequest) =>
        apiFetch<StorageBrowseItem[]>('/storage/browse', { method: 'POST', body: JSON.stringify(data) }),

    // --- Media Editing (v3.6.9 + v3.7.0) ---
    getSongMetadataEditor: (id: string, signal?: AbortSignal) =>
        apiFetch<SongMetadataEditorData>(`/library/songs/${metadataSongId(id)}/metadata-editor`, { signal, cache: 'no-store' }),
    saveSongMetadataEditor: async (id: string, save: SongMetadataSave, signal?: AbortSignal) => {
        const result = await apiFetch<SongMetadataEditorData>(`/library/songs/${metadataSongId(id)}/metadata-editor`, {
            method: 'PUT', body: metadataEditorBody(save), signal, cache: 'no-store',
        });
        if (save.patch.title !== undefined || save.patch.artist !== undefined) invalidateSongLyrics(id);
        return result;
    },
    updateSongMetadata: (id: string, patch: any) =>
        apiFetch<any>(`/library/songs/${id}/metadata`, {
            method: 'PATCH',
            body: JSON.stringify({ mode: 'db_only', patch })
        }),
    deleteSongCover: (id: string) =>
        apiFetch<any>(`/library/songs/${id}/cover`, { method: 'DELETE' }),
    uploadSongCover: async (id: string, file: File) => {
        const formData = new FormData();
        formData.append('cover', file);
        const headers: Record<string, string> = {};
        const token = localStorage.getItem(TOKEN_KEY);
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const response = await fetch(`${BACKEND_BASE_URL}/library/songs/${id}/cover`, {
            method: 'POST',
            body: formData,
            headers
        });
        const result = await response.json();
        if (result.code === 41001) {
            window.dispatchEvent(new CustomEvent('auth:expired'));
            throw new Error("请先登录");
        }
        if (result.code === 41003) {
            window.dispatchEvent(new CustomEvent('auth:forbidden'));
            throw new Error("你没有权限执行此操作");
        }
        if (result.code !== 20000) {
            throw new Error(result.message || "上传失败");
        }
        return result.data;
    },
    uploadSongLyrics: async (id: string, fileOrContent: File | string) => {
        const session = lyricsState.session();
        const body = typeof fileOrContent === 'string' ? JSON.stringify({ lrcContent: fileOrContent }) : new FormData();
        if (body instanceof FormData) body.append('lyrics', fileOrContent as File);
        const data = await apiFetch<{ lyricsSource: string; lyricsId: string }>(
            `/library/songs/${encodeURIComponent(id)}/lyrics`, { method: 'POST', body }, undefined, true);
        if (session === lyricsState.session()) {
            invalidateSongLyrics(id);
        }
        return data;
    },
    deleteSongLyrics: async (id: string) => {
        const session = lyricsState.session();
        const data = await apiFetch<any>(`/library/songs/${encodeURIComponent(id)}/lyrics`, { method: 'DELETE' });
        if (session === lyricsState.session()) invalidateSongLyrics(id);
        return data;
    },
    getUploadHistory: (page = 1, pageSize = 20, kind?: 'song' | 'lyrics', status?: 'success' | 'failed') => {
        let url = `/library/uploads?page=${page}&pageSize=${pageSize}`;
        if (kind) url += `&kind=${kind}`;
        if (status) url += `&status=${status}`;
        return apiFetch<any>(url);
    },
    getUploadConfig: () =>
        apiFetch<{ softLimitMB: number, allowedExtensions: string[], hardLimit: number | null }>('/library/upload-config'),

    uploadSongAudio: (fileOrFiles: File | File[], sourceId: string, path: string = '/', onProgress?: (progressEvent: ProgressEvent) => void, signal?: AbortSignal): Promise<any> => {
        return new Promise((resolve, reject) => {
            const formData = new FormData();
            if (Array.isArray(fileOrFiles)) {
                fileOrFiles.forEach(f => formData.append('files', f));
            } else {
                formData.append('file', fileOrFiles);
            }
            formData.append('sourceId', sourceId);
            formData.append('path', path);

            const headers: Record<string, string> = {};
            const token = localStorage.getItem(TOKEN_KEY);
            if (token) headers['Authorization'] = `Bearer ${token}`;

            const xhr = new XMLHttpRequest();
            const abort = () => { xhr.abort(); reject(new DOMException('Upload cancelled', 'AbortError')); };
            if (signal?.aborted) { abort(); return; }
            signal?.addEventListener('abort', abort, { once: true });
            xhr.onloadend = () => signal?.removeEventListener('abort', abort);
            xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
            xhr.ontimeout = () => reject(new UploadOutcomeError('上传超时或连接中断，结果未确认，请先核对历史记录', 'unconfirmed'));

            xhr.open('POST', `${BACKEND_BASE_URL}/library/songs/upload`, true);

            for (const [key, value] of Object.entries(headers)) {
                xhr.setRequestHeader(key, value);
            }

            if (onProgress) {
                xhr.upload.addEventListener('progress', onProgress);
            }

            xhr.onload = () => {
                if (signal?.aborted) return;
                try {
                    const data = parseUploadResponse(xhr.status, xhr.responseText);
                    resolve(data);
                } catch (error) {
                    // Keep existing authentication notifications, without relaxing success codes.
                    let code: number | undefined;
                    try { code = JSON.parse(xhr.responseText)?.code; } catch {}
                    if (code === 41001) window.dispatchEvent(new CustomEvent('auth:expired'));
                    if (code === 41003) window.dispatchEvent(new CustomEvent('auth:forbidden'));
                    reject(error);
                }
            };

            xhr.onerror = () => {
                reject(new UploadOutcomeError('上传超时或连接中断，结果未确认，请先核对历史记录', 'unconfirmed'));
            };

            xhr.send(formData);
        });
    },

    // --- Preview (v3.5.7) ---
    signPreview: (data: { type: string; config: any; targetPath: string }) =>
        apiFetch<StoragePreviewSignResponse>('/storage/preview/sign', { method: 'POST', body: JSON.stringify(data) }),

    // --- Player Interactions ---
    recordPlayback: (id: string, durationPlayed: number) =>
        apiFetch<void>('/player/interactions/play', {
            method: 'POST',
            body: JSON.stringify({ id, durationPlayed })
        }),

    toggleFavorite: (id: string) =>
        apiFetch<{ isFavorite: boolean; updatedAt: string }>('/player/interactions/favorite', {
            method: 'POST',
            body: JSON.stringify({ id })
        }),

    // --- User History & Favorites ---
    getPlayHistory: (page = 1, pageSize = 50, signal?: AbortSignal) =>
        apiFetch<{ list: ApiSong[]; pagination: PaginationData }>(`/user/history?page=${page}&pageSize=${pageSize}`, { signal, cache: 'no-store' }),

    getFavorites: (page = 1, pageSize = 50, signal?: AbortSignal) =>
        apiFetch<{ list: ApiSong[]; pagination: PaginationData }>(`/user/favorites?page=${page}&pageSize=${pageSize}`, { signal, cache: 'no-store' }),

    addFavorite: (id: string) => apiFetch<{ isFavorite: boolean }>('/user/favorites/add', { method: 'POST', body: JSON.stringify({ id }) }),

    getCollectionSummary: (signal?: AbortSignal) =>
        apiFetch<AccountCollectionSummary>('/user/collection-summary', { signal, cache: 'no-store' }),

    // --- Playlists ---
    getPlaylists: (signal?: AbortSignal) => apiFetch<ApiPlaylistInfo[]>('/playlists/', { signal, cache: 'no-store' }), // Complete array

    createPlaylist: (name: string, description?: string) =>
        apiFetch<{ id: string; name: string }>('/playlists/', {
            method: 'POST',
            body: JSON.stringify({ name, description })
        }),

    updatePlaylist: (id: string, name: string, description?: string) =>
        apiFetch<ApiPlaylistInfo>(`/playlists/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: playlistEditBody({ name, description })
        }),

    savePlaylist: (id: string, edit: PlaylistEdit) =>
        apiFetch<ApiPlaylistInfo>(`/playlists/${encodeURIComponent(id)}`, {
            method: 'PUT', body: playlistEditBody(edit),
        }),

    getPlaylistCoverConfig: (signal?: AbortSignal) =>
        apiFetch<PlaylistCoverConfig>('/playlists/cover-config', { signal }),

    deletePlaylist: (id: string) => apiFetch<void>(`/playlists/${id}`, { method: 'DELETE' }),

    getPlaylistDetail: (id: string, signal?: AbortSignal) =>
        apiFetch<ApiPlaylistDetail>(`/playlists/${encodeURIComponent(id)}`, { signal }),

    addTracksToPlaylist: (playlistId: string, trackIds: string[]) =>
        apiFetch<void>(`/playlists/${playlistId}/tracks`, {
            method: 'POST',
            body: JSON.stringify({ ids: trackIds })
        }),

    removeTracksFromPlaylist: (playlistId: string, trackIds: string[]) =>
        apiFetch<void>(`/playlists/${playlistId}/tracks/remove`, { // Updated path
            method: 'POST', // Spec uses POST for remove with body
            body: JSON.stringify({ ids: trackIds })
        }),

    reorderPlaylists: (ids: string[]) =>
        apiFetch<void>('/playlists/actions/reorder', {
            method: 'POST',
            body: JSON.stringify({ ids })
        }),

    // --- Search ---
    search: (query: string, page = 1, pageSize?: number, signal?: AbortSignal, artist?: string) =>
        apiFetch<import('../types').SearchPage>(`/search/?q=${encodeURIComponent(query)}&page=${page}${pageSize === undefined ? '' : `&pageSize=${pageSize}`}${artist === undefined ? '' : `&artist=${encodeURIComponent(artist)}`}`, { signal, cache: 'no-store' }),

    recordPlayEvent: (songId: string, eventId: string, listenedSeconds: number, signal?: AbortSignal) =>
        apiFetch<import('../types').PlayEventResult>('/user/play-events', { method: 'POST', body: JSON.stringify({ songId, eventId, listenedSeconds }), signal, cache: 'no-store' }),

    getHotSearch: () => apiFetch<{ rank: number; keyword: string; trend: string }[]>('/search/hot'),

    getSearchSuggestions: (keyword: string, signal?: AbortSignal) => apiFetch<unknown>(`/search/suggest?q=${encodeURIComponent(keyword)}`, { signal, cache: 'no-store' }, undefined, true).then(parseSearchSuggestions),

    // --- Home ---
    getNewArrivals: (limit = 12) =>
        apiFetch<{ list: ApiSong[]; pagination: PaginationData }>(`/home/new?limit=${limit}`),

    getHomeStats: () => apiFetch<{ libraryCount: number; storageHealth: number; formats: any }>('/home/stats'),

    getHomeHero: () => apiFetch<{ trackId: string; artistName: string; albumTitle: string; images: { coverArt: string } }>('/home/hero'),

    // --- Albums ---
    getAlbums: (page = 1, pageSize = 50) =>
        apiFetch<{ list: ApiAlbumInfo[]; pagination: PaginationData }>(`/albums/?page=${page}&pageSize=${pageSize}`, { cache: 'no-store' }),

    getFeaturedAlbums: (page = 1, pageSize = 10) =>
        apiFetch<{ list: ApiAlbumInfo[]; pagination: PaginationData }>(`/albums/featured?page=${page}&pageSize=${pageSize}`, { cache: 'no-store' }),

    getAlbumDetail: (id: string, collectionId?: string) =>
        apiFetch<{ info: ApiAlbumInfo; tracks: ApiSong[] }>(`/albums/${collectionId ? 'by-id/' : ''}${encodeURIComponent(collectionId || id)}`, { cache: 'no-store' }),

    // --- Lyrics ---
    refreshSongLyrics: invalidateSongLyrics,
    getLyrics: (trackId: string) => {
        if (lyricsCache.has(trackId)) return lyricsCache.get(trackId)!;
        const promise = apiFetch<LyricsData>(`/lyrics/fetch?trackId=${encodeURIComponent(trackId)}`, { cache: 'no-store' })
            .catch(err => {
                if (lyricsCache.get(trackId) === promise) lyricsCache.delete(trackId);
                throw err;
            });
        lyricsCache.set(trackId, promise);
        return promise;
    },

    prefetchLyrics: (trackId: string) => {
        if (!lyricsCache.has(trackId)) {
            apiClient.getLyrics(trackId).catch(() => {});
        }
    },
};
