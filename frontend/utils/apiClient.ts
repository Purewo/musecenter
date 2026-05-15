
import { 
    ApiSong, 
    ApiAlbumInfo, 
    ApiPlaylistInfo, 
    ApiResponse, 
    PaginationData,
    Song,
    Album,
    Playlist,
    StorageSource,
    StorageSourceCreateRequest,
    StorageBrowseRequest,
    StorageBrowseItem,
    StoragePreviewSignResponse
} from '../types';
import { formatDuration, formatSize } from './formatters';

let BACKEND_BASE_URL = 'https://sonicmusic.ma1.gameuniverse.top/api';

export const getBackendBaseUrl = () => BACKEND_BASE_URL;
export const setBackendBaseUrl = (url: string) => {
    BACKEND_BASE_URL = url.replace(/\/$/, '');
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

    return {
        id: apiSong.id,
        song_id: apiSong.id,
        title: apiSong.title,
        artist: apiSong.artist,
        album: apiSong.album,
        coverUrl: resolveFileUrl(apiSong.coverUrl),
        duration: formatDuration(apiSong.duration),
        durationSec: apiSong.duration,
        url: songUrl,
        quality: apiSong.codec === 'flac' ? 'SQ' : 'HQ',
        fileSize: apiSong.size ? formatSize(apiSong.size) : undefined,
        sizeBytes: apiSong.size,
        source: 'backend',
        sourceId: apiSong.sourceId,
        sourceType: apiSong.sourceType,
        isFavorite: false, // Default, usually merged later
        isVip: false // Not in basic spec, default false
    };
};

export const resolveFileUrl = (url?: string): string => {
    if (!url) return '';
    if (url.startsWith('http')) return url;
    // Append to base if relative
    const baseUrl = getBackendBaseUrl().replace('/api', ''); // Remove /api if cover is static asset
    // However, if coverUrl from API is absolute or relative to domain root, handle carefuly.
    // Assuming API returns full URL or path relative to domain.
    if (url.startsWith('/')) {
        const urlObj = new URL(BACKEND_BASE_URL);
        return `${urlObj.origin}${url}`;
    }
    return url;
};

export const TOKEN_KEY = 'sonicmusic.token';

async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${BACKEND_BASE_URL}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;
    
    // Add default headers
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string> || {}),
    };

    const token = localStorage.getItem(TOKEN_KEY);
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(url, { ...options, headers });
    
    let result: any;
    try {
        result = await response.json();
    } catch {
        if (!response.ok) {
            throw new Error(`API Error: ${response.status} ${response.statusText}`);
        }
        return {} as T;
    }
    
    // Auto-unwrap standard response wrapper
    if (result && typeof result === 'object' && 'code' in result) {
        if (result.code === 41001) {
            localStorage.removeItem(TOKEN_KEY);
            window.dispatchEvent(new CustomEvent('auth:expired'));
            throw new Error("登录已过期，请重新登录");
        }
        if (result.code === 41003) {
            window.dispatchEvent(new CustomEvent('auth:forbidden'));
            throw new Error("你没有权限执行此操作");
        }
        if (result.code === 42900) {
            throw new Error("请求过于频繁，请稍后再试");
        }
        // Specific error mapping can be added here or handled by callers
        if (result.code !== 20000) {
            // Keep the API code for specific handling if needed
            const error = new Error(result.message || `API Error Code: ${result.code}`);
            (error as any).code = result.code;
            throw error;
        }
        return ('data' in result) ? (result.data as T) : ({} as T);
    }
    
    if (!response.ok) {
        throw new Error(`API Error: ${response.status} ${response.statusText}`);
    }
    
    return result as T;
}

// Lyrics Cache
const lyricsCache = new Map<string, Promise<any>>();

export const apiClient = {
    // --- Auth ---
    login: (username: string, password: string) => 
        apiFetch<{ token: string; user: any }>('/auth/login', { 
            method: 'POST', body: JSON.stringify({ username, password }) 
        }),
    register: (username: string, password: string, nickname?: string) => 
        apiFetch<{ token: string; user: any }>('/auth/register', { 
            method: 'POST', body: JSON.stringify({ username, password, nickname }) 
        }),
    logout: () => apiFetch<void>('/auth/logout', { method: 'POST' }).catch(() => {}).then(() => {
        localStorage.removeItem(TOKEN_KEY);
        window.dispatchEvent(new CustomEvent('auth:expired'));
    }),
    getMe: () => apiFetch<{ user: any }>('/auth/me'),

    // --- Library ---
    scanLibrary: () => apiFetch<void>('/library/actions/scan', { method: 'POST' }),
    
    scanSource: (sourceId: string) => apiFetch<void>('/library/actions/scan', { 
        method: 'POST', 
        body: JSON.stringify({ targetSourceId: sourceId, fullRescan: true }) 
    }),
    
    getScanStatus: () => apiFetch<{ isScanning: boolean; processedCount: number; currentFile: string; currentSourceId?: string }>('/library/status'),
    
    getLibrarySongs: (page = 1, pageSize = 50, sourceId?: string) => {
        let url = `/library/songs?page=${page}&pageSize=${pageSize}`;
        if (sourceId) {
            url += `&sourceId=${encodeURIComponent(sourceId)}`;
        }
        return apiFetch<{ list: ApiSong[]; pagination: PaginationData }>(url);
    },
    
    getLibrarySongDetail: (id: string) => apiFetch<ApiSong>(`/library/songs/${id}`),
    
    // --- Storage Sources (v3.4.1 + v3.5.0) ---
    getStorageSources: () => apiFetch<StorageSource[]>('/storage/sources'),

    // --- User Management & Admin ---
    changePassword: (oldPw: string, newPw: string) =>
        apiFetch<any>('/auth/change-password', {
            method: 'POST',
            body: JSON.stringify({ old_password: oldPw, new_password: newPw })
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
        const headers: Record<string, string> = {};
        const token = localStorage.getItem(TOKEN_KEY);
        if (token) headers['Authorization'] = `Bearer ${token}`;

        let body: any;
        if (typeof fileOrContent === 'string') {
            headers['Content-Type'] = 'application/json';
            body = JSON.stringify({ lrcContent: fileOrContent });
        } else {
            body = new FormData();
            body.append('lyrics', fileOrContent);
        }

        const response = await fetch(`${BACKEND_BASE_URL}/library/songs/${id}/lyrics`, {
            method: 'POST',
            body,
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
    deleteSongLyrics: (id: string) =>
        apiFetch<any>(`/library/songs/${id}/lyrics`, { method: 'DELETE' }),
    getUploadHistory: (page = 1, pageSize = 20, kind?: 'song' | 'lyrics', status?: 'success' | 'failed') => {
        let url = `/library/uploads?page=${page}&pageSize=${pageSize}`;
        if (kind) url += `&kind=${kind}`;
        if (status) url += `&status=${status}`;
        return apiFetch<any>(url);
    },
    getUploadConfig: () => 
        apiFetch<{ softLimitMB: number, allowedExtensions: string[], hardLimit: number | null }>('/library/upload-config'),

    uploadSongAudio: (fileOrFiles: File | File[], sourceId: string, path: string = '/', onProgress?: (progressEvent: ProgressEvent) => void): Promise<any> => {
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
            xhr.open('POST', `${BACKEND_BASE_URL}/library/songs/upload`, true);

            for (const [key, value] of Object.entries(headers)) {
                xhr.setRequestHeader(key, value);
            }

            if (onProgress) {
                xhr.upload.addEventListener('progress', onProgress);
            }

            xhr.onload = () => {
                let result: any;
                try {
                    result = JSON.parse(xhr.responseText);
                } catch {
                    reject(new Error(`API Error: ${xhr.status} ${xhr.statusText}`));
                    return;
                }

                if (result.code === 41001) {
                    window.dispatchEvent(new CustomEvent('auth:expired'));
                    reject(new Error("请先登录"));
                    return;
                }
                if (result.code === 41003) {
                    window.dispatchEvent(new CustomEvent('auth:forbidden'));
                    reject(new Error("你没有权限执行此操作"));
                    return;
                }
                if (result.code !== 20000) {
                    reject(new Error(result.message || "上传失败"));
                    return;
                }
                resolve(result.data);
            };

            xhr.onerror = () => {
                reject(new Error('Network error'));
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
    getPlayHistory: (page = 1, pageSize = 50) => 
        apiFetch<{ list: ApiSong[]; pagination: PaginationData }>(`/user/history?page=${page}&pageSize=${pageSize}`),
    
    getFavorites: (page = 1, pageSize = 50) => 
        apiFetch<{ list: ApiSong[]; pagination: PaginationData }>(`/user/favorites?page=${page}&pageSize=${pageSize}`),
    
    // --- Playlists ---
    getPlaylists: () => apiFetch<ApiPlaylistInfo[]>('/playlists/'), // Returns array directly in data
    
    createPlaylist: (name: string, description?: string) => 
        apiFetch<{ id: string; name: string }>('/playlists/', {
            method: 'POST',
            body: JSON.stringify({ name, description }) 
        }),
    
    updatePlaylist: (id: string, name: string, description?: string) => 
        apiFetch<void>(`/playlists/${id}`, {
            method: 'PUT', 
            body: JSON.stringify({ name, description })
        }),
    
    deletePlaylist: (id: string) => apiFetch<void>(`/playlists/${id}`, { method: 'DELETE' }),
    
    getPlaylistDetail: (id: string) => 
        apiFetch<{ info: ApiPlaylistInfo; tracks: ApiSong[] }>(`/playlists/${id}`),
    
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
    search: (query: string) => 
        apiFetch<{ songs: ApiSong[]; artists: any[]; albums: any[]; playlists: any[] }>(`/search?q=${encodeURIComponent(query)}`),
    
    getHotSearch: () => apiFetch<{ rank: number; keyword: string; trend: string }[]>('/search/hot'),
    
    getSearchSuggestions: (keyword: string) => apiFetch<{ keywords: string[] }>(`/search/suggest?q=${encodeURIComponent(keyword)}`),

    // --- Home ---
    getNewArrivals: (limit = 12) => 
        apiFetch<{ list: ApiSong[]; pagination: PaginationData }>(`/home/new?limit=${limit}`),
    
    getHomeStats: () => apiFetch<{ libraryCount: number; storageHealth: number; formats: any }>('/home/stats'),
    
    getHomeHero: () => apiFetch<{ trackId: string; artistName: string; albumTitle: string; images: { coverArt: string } }>('/home/hero'),

    // --- Albums ---
    getAlbums: (page = 1, pageSize = 50) =>
        apiFetch<{ list: ApiAlbumInfo[]; pagination: PaginationData }>(`/albums/?page=${page}&pageSize=${pageSize}`),

    getFeaturedAlbums: (page = 1, pageSize = 10) => 
        apiFetch<{ list: ApiAlbumInfo[]; pagination: PaginationData }>(`/albums/featured?page=${page}&pageSize=${pageSize}`),
    
    getAlbumDetail: (id: string) => 
        apiFetch<{ info: ApiAlbumInfo; tracks: ApiSong[] }>(`/albums/${encodeURIComponent(id)}`),

    // --- Lyrics ---
    getLyrics: (trackId: string) => {
        if (lyricsCache.has(trackId)) return lyricsCache.get(trackId)!;
        const promise = apiFetch<{ status: string; lrcContent: string; source: string }>(`/lyrics/fetch?trackId=${trackId}`)
            .catch(err => {
                lyricsCache.delete(trackId);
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
