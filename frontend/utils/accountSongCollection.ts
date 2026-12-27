import type { ApiSong, PaginationData, Song, DataStatus } from '../types';
import { apiClient, mapApiSongToSong } from './apiClient';
import { accountSession } from './accountSession';
import { PROFILE_CHANGED } from './profileEvents';
import { songMetadataUpdates } from './songMetadataUpdates';

export interface SongCollectionSnapshot {
    songs: Song[]; total: number | null; status: DataStatus; error: string | null;
    isLoading: boolean; isLoadingMore: boolean; hasMore: boolean;
}
export function createAccountSongCollection(
    kind: 'favorites' | 'history', session: typeof accountSession,
    request: (page: number, size: number, signal: AbortSignal) => Promise<{ list: ApiSong[]; pagination: PaginationData }>,
) {
    const empty = (status: DataStatus, error: string | null = null): SongCollectionSnapshot => ({ songs: [], total: null, status, error, isLoading: status === 'loading', isLoadingMore: false, hasMore: false });
    let value = empty('not_authenticated'), generation = -1, revision = 0, page = 1;
    let controller: AbortController | null = null, pending = false;
    const listeners = new Set<() => void>();
    const emit = () => listeners.forEach(fn => fn());
    const sync = () => {
        const auth = session.getSnapshot();
        if (generation !== auth.generation || (auth.status !== 'ready' && value.status !== auth.status)) {
            generation = auth.generation; revision++;
            controller?.abort(); pending = false; page = 1;
            value = empty(auth.status === 'ready' ? 'loading' : auth.status, auth.error);
        }
        return auth;
    };
    const load = async (reset: boolean) => {
        const auth = sync();
        if (auth.status !== 'ready') { await session.ensure(); return; }
        if (!reset && (pending || !value.hasMore)) return;
        controller?.abort(); controller = new AbortController();
        const signal = controller.signal, current = ++revision, nextPage = reset ? 1 : page;
        pending = true;
        value = reset ? { ...value, status: value.songs.length ? 'ready' : 'loading', isLoading: true, isLoadingMore: false, error: null }
            : { ...value, isLoadingMore: true, error: null };
        emit();
        try {
            const data = await request(nextPage, 50, signal);
            if (!session.isCurrent(auth) || signal.aborted || current !== revision) return;
            if (!Number.isSafeInteger(data.pagination.total) || data.pagination.total < 0 || data.pagination.page !== nextPage) throw new Error('Invalid account collection pagination');
            const mapped = data.list.map(song => ({ ...mapApiSongToSong(song), ...(kind === 'favorites' ? { isFavorite: true } : {}) }));
            const songs = new Map((reset ? [] : value.songs).map(song => [song.id, song]));
            for (const song of mapped) songs.set(song.id, song);
            value = { songs: [...songs.values()], total: data.pagination.total, status: 'ready', error: null, isLoading: false, isLoadingMore: false, hasMore: data.pagination.hasNextPage };
            page = data.pagination.page + 1;
        } catch (error) {
            if (!session.isCurrent(auth) || signal.aborted || current !== revision) return;
            value = { ...value, status: 'error', error: error instanceof Error ? error.message : '列表读取失败', isLoading: false, isLoadingMore: false };
        } finally { if (current === revision) { pending = false; emit(); } }
    };
    session.subscribe(() => {
        const auth = sync();
        if (auth.status === 'ready' && value.status === 'loading' && !pending && listeners.size) void load(true);
        emit();
    });
    songMetadataUpdates.subscribe(() => {
        sync();
        value = { ...value, songs: value.songs.map(songMetadataUpdates.reconcile) };
        emit();
    });
    const store = {
        getSnapshot: () => { sync(); return value; },
        subscribe: (fn: () => void) => {
            listeners.add(fn);
            void session.ensure().then(() => { if (value.status === 'loading' && !pending && listeners.size) void load(true); });
            return () => { listeners.delete(fn); };
        },
        refresh: () => load(true), loadMore: () => load(false),
        updateSong: (song: Song) => { sync(); value = { ...value, songs: value.songs.map(item => item.id === song.id ? { ...item, ...song } : item) }; emit(); },
        // No history-delete API: refresh instead of pretending a local filter persisted.
        removeSong: (_id: string) => load(true),
    };
    if (typeof window !== 'undefined') window.addEventListener(PROFILE_CHANGED, event => {
        if ((event as CustomEvent).detail?.keys?.includes(kind) && listeners.size) void load(true);
    });
    return store;
}
export const favoriteCollection = createAccountSongCollection('favorites', accountSession, (page, size, signal) => apiClient.getFavorites(page, size, signal));
export const historyCollection = createAccountSongCollection('history', accountSession, (page, size, signal) => apiClient.getPlayHistory(page, size, signal));
