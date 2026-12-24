import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { apiClient, getBackendBaseUrl, setBackendBaseUrl, mapApiSongToSong } from '../utils/apiClient';
import type { BackendFile, Song } from '../types';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';
import { useSongMetadataUpdates } from './useSongMetadataUpdates';

interface LibraryPage {
    songs: Song[];
    page: number;
    hasMore: boolean;
}

const emptyPage: LibraryPage = { songs: [], page: 0, hasMore: false };
const libraryCache = new Map<string, LibraryPage>();
let cacheContext: string | null = null;

function syncCache() {
    const context = songMetadataUpdates.getContext();
    if (context !== cacheContext) {
        libraryCache.clear();
        cacheContext = context;
    }
    return context;
}

export const useBackend = (searchQuery = '') => {
    const [configUrl, setConfigUrl] = useState(getBackendBaseUrl);
    const [currentSourceId, setCurrentSourceId] = useState('all');
    const query = searchQuery.trim();
    const scope = JSON.stringify([currentSourceId, query]);
    const [result, setResult] = useState({ scope, data: emptyPage });
    const [isLoading, setIsLoading] = useState(true);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const request = useRef<AbortController | null>(null);
    const data = result.scope === scope ? result.data : emptyPage;

    const cancelRequest = useCallback(() => {
        request.current?.abort();
        request.current = null;
    }, []);

    const loadPage = useCallback(async (previous: LibraryPage) => {
        const append = previous.page > 0;
        cancelRequest();
        const controller = new AbortController();
        request.current = controller;
        const context = syncCache();
        const isCurrent = () => request.current === controller && context === syncCache();
        setIsLoading(!append);
        setIsLoadingMore(append);
        setError(null);
        if (!append) setResult({ scope, data: emptyPage });

        try {
            const source = currentSourceId === 'all' ? undefined : currentSourceId;
            const response = await apiClient.getLibrarySongs(previous.page + 1, 50, source, query, controller.signal);
            if (!isCurrent()) return;

            const pendingSongs = response.list.map(mapApiSongToSong);
            setResult(current => {
                const songs = new Map((append ? current.data.songs : []).map(song => [song.id, song]));
                pendingSongs.forEach(song => songs.set(song.id, songMetadataUpdates.reconcile(song)));
                return { scope, data: {
                    songs: [...songs.values()],
                    page: response.pagination.page,
                    hasMore: response.pagination.hasNextPage
                }};
            });
        } catch (e) {
            if (isCurrent()) setError(e instanceof Error ? e.message : 'Failed to load library');
        } finally {
            if (request.current === controller) {
                request.current = null;
                setIsLoading(false);
                setIsLoadingMore(false);
            }
        }
    }, [cancelRequest, currentSourceId, query, scope]);

    useEffect(() => {
        syncCache();
        const cached = query || currentSourceId !== 'all' ? undefined : libraryCache.get(currentSourceId);
        if (cached) {
            setResult({ scope, data: { ...cached, songs: cached.songs.map(songMetadataUpdates.reconcile) } });
            setIsLoading(false);
            setIsLoadingMore(false);
            setError(null);
        } else {
            void loadPage(emptyPage);
        }
        return cancelRequest;
    }, [cancelRequest, currentSourceId, loadPage, query, scope]);

    useEffect(() => {
        // Only the initial all-sources browse view shares a cache. Clearing a keyword always starts on page one.
        if (!query && currentSourceId === 'all' && data.page === 1 && songMetadataUpdates.getContext() === cacheContext) {
            libraryCache.set(currentSourceId, data);
        }
    }, [currentSourceId, data, query]);

    const replaceSongs = (change: (songs: Song[]) => Song[]) => {
        setResult(current => ({ ...current, data: { ...current.data, songs: change(current.data.songs) } }));
    };

    useSongMetadataUpdates(event => {
        syncCache();
        if (event.kind === 'reset') {
            cancelRequest();
            setResult({ scope, data: emptyPage });
            setIsLoading(false);
            setIsLoadingMore(false);
            setError(null);
            return;
        }
        libraryCache.forEach((cached, source) => {
            libraryCache.set(source, { ...cached, songs: cached.songs.map(songMetadataUpdates.reconcile) });
        });
        replaceSongs(songs => songs.map(songMetadataUpdates.reconcile));
    });

    const saveConfig = (url: string) => {
        setBackendBaseUrl(url);
        setConfigUrl(url);
        if (currentSourceId === 'all') void loadPage(emptyPage);
        else setCurrentSourceId('all');
    };

    const enterSource = (sourceId: string) => {
        if (sourceId === currentSourceId && !query) void loadPage(emptyPage);
        else setCurrentSourceId(sourceId);
    };

    const loadMore = useCallback(() => {
        if (!request.current && data.hasMore && !error && !isLoading && !isLoadingMore) return loadPage(data);
    }, [data, error, isLoading, isLoadingMore, loadPage]);

    const updateSong = (updatedSong: Song) => {
        const song = songMetadataUpdates.reconcile(updatedSong);
        replaceSongs(songs => songs.map(previous => previous.id === song.id ? song : previous));
    };

    const removeFile = (id: string) => {
        const withoutSong = (songs: Song[]) => songs.filter(song => song.id !== id);
        const cached = libraryCache.get(currentSourceId);
        if (cached) libraryCache.set(currentSourceId, { ...cached, songs: withoutSong(cached.songs) });
        replaceSongs(withoutSong);
    };

    const songs = data.songs;
    const files = useMemo<BackendFile[]>(() => songs.map(song => ({
        id: song.id, name: song.title, type: 'file', path: song.path
    })), [songs]);

    return {
        configUrl,
        isLoading: isLoading || result.scope !== scope,
        isLoadingMore,
        error,
        currentSourceId,
        currentPath: '/',
        files,
        songs,
        hasMore: data.hasMore && !error,
        saveConfig,
        enterSource,
        loadMore,
        navigateUp: () => {},
        updateSong,
        removeFile,
        refresh: () => loadPage(emptyPage)
    };
};
