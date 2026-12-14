
import { useState, useEffect, useRef } from 'react';
import { apiClient, getBackendBaseUrl, setBackendBaseUrl, mapApiSongToSong } from '../utils/apiClient';
import { BackendFile, Song } from '../types';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';
import { useSongMetadataUpdates } from './useSongMetadataUpdates';

const libraryCache: { [sourceId: string]: { files: BackendFile[], songs: Song[], page: number, hasMore: boolean } } = {};
let libraryCacheContext: string | null = null;
const syncCache = () => {
    const context = songMetadataUpdates.getContext();
    if (context !== libraryCacheContext) { Object.keys(libraryCache).forEach(key => delete libraryCache[key]); libraryCacheContext = context; }
    return context;
};

export const useBackend = () => {
    const [configUrl, setConfigUrl] = useState(getBackendBaseUrl());
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [sources, setSources] = useState<any[]>([]); 
    const [currentView, setCurrentView] = useState<'sources' | 'library'>('library');
    const [currentSourceId, setCurrentSourceId] = useState<string | null>('all');
    const [currentPath, setCurrentPath] = useState<string>('/');

    // Library state
    const [files, setFiles] = useState<BackendFile[]>([]);
    const [songs, setSongs] = useState<Song[]>([]);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const request = useRef(0);
    useSongMetadataUpdates(event => {
        syncCache();
        if (event.kind === 'reset') {
            request.current++; setSongs([]); setFiles([]); setHasMore(false); setIsLoading(false); setIsLoadingMore(false);
            return;
        }
        Object.values(libraryCache).forEach(cache => {
            cache.songs = cache.songs.map(songMetadataUpdates.reconcile);
            cache.files = cache.files.map(file => ({ ...file, name: cache.songs.find(song => song.id === String(file.id))?.title ?? file.name }));
        });
        setSongs(previous => previous.map(songMetadataUpdates.reconcile));
        setFiles(previous => previous.map(file => {
            const song = songs.find(item => item.id === String(file.id));
            return song ? { ...file, name: songMetadataUpdates.reconcile(song).title } : file;
        }));
    });
    
    useEffect(() => {
        loadLibrary('all');
    }, []);

    const saveConfig = (url: string) => {
        setBackendBaseUrl(url);
        setConfigUrl(url);
        delete libraryCache['all']; 
        loadLibrary('all', true); 
        setCurrentView('library');
        setSongs([]);
        setFiles([]);
    };

    const loadLibrary = async (sourceId: string, force = false) => {
        const context = syncCache(), version = ++request.current;
        if (libraryCache[sourceId] && !force) {
            const cache = libraryCache[sourceId];
            cache.songs = cache.songs.map(songMetadataUpdates.reconcile);
            setFiles(cache.files);
            setSongs(cache.songs);
            setPage(cache.page);
            setHasMore(cache.hasMore);
            setIsLoading(false); setIsLoadingMore(false);
            return;
        }

        setIsLoading(true);
        setError(null);
        try {
            const querySourceId = sourceId === 'all' ? undefined : sourceId;
            const data = await apiClient.getLibrarySongs(1, 50, querySourceId); 
            if (context !== syncCache() || version !== request.current) return;
            
            const loadedSongs = data.list.map(mapApiSongToSong);

            // Generate virtual files from songs for the CloudDisk UI to render
            const loadedFiles: BackendFile[] = loadedSongs.map(s => ({
                id: s.id,
                name: s.title,
                type: 'file',
                size: undefined, 
                path: s.path
            }));

            setFiles(loadedFiles); 
            setSongs(loadedSongs);
            setPage(data.pagination.page);
            setHasMore(data.pagination.hasNextPage);

            libraryCache[sourceId] = {
                files: loadedFiles,
                songs: loadedSongs,
                page: data.pagination.page,
                hasMore: data.pagination.hasNextPage
            };

        } catch (e: any) {
            if (context === syncCache() && version === request.current) setError(e.message || "Failed to load library");
        } finally {
            if (version === request.current) setIsLoading(false);
        }
    };
    
    const loadMore = async () => {
        if (isLoadingMore || !hasMore || !currentSourceId) return;
        
        setIsLoadingMore(true);
        const context = syncCache(), version = ++request.current;
        const nextPage = page + 1;

        try {
            const querySourceId = currentSourceId === 'all' ? undefined : currentSourceId;
            const data = await apiClient.getLibrarySongs(nextPage, 50, querySourceId);
            if (context !== syncCache() || version !== request.current) return;
            const newSongs = data.list.map(mapApiSongToSong);
            
            const newFiles: BackendFile[] = newSongs.map(s => ({
                id: s.id,
                name: s.title,
                type: 'file',
                path: s.path
            }));

            setSongs(prev => [...prev, ...newSongs]);
            setFiles(prev => [...prev, ...newFiles]);
            
            setPage(data.pagination.page);
            setHasMore(data.pagination.hasNextPage);
            
            if (libraryCache[currentSourceId]) {
                libraryCache[currentSourceId].songs.push(...newSongs);
                libraryCache[currentSourceId].files.push(...newFiles);
                libraryCache[currentSourceId].page = data.pagination.page;
                libraryCache[currentSourceId].hasMore = data.pagination.hasNextPage;
            }

        } catch (e: any) {
            console.error("Load more failed:", e);
        } finally {
            if (version === request.current) setIsLoadingMore(false);
        }
    };

    const enterSource = (sourceId: string) => {
        setCurrentSourceId(sourceId);
        setCurrentView('library');
        loadLibrary(sourceId, true);
    };

    const navigateUp = () => {};
    const navigateToFolder = (folderName: string) => {};

    const updateSong = (updatedSong: Song) => {
        updatedSong = songMetadataUpdates.reconcile(updatedSong);
        setSongs(prevSongs => prevSongs.map(s => s.id === updatedSong.id ? updatedSong : s));
        const cache = libraryCache[currentSourceId || 'all'];
        if (cache) {
             cache.songs = cache.songs.map(s => s.id === updatedSong.id ? updatedSong : s);
        }
    };

    const removeFile = (id: string) => {
        setFiles(prev => prev.filter(f => String(f.id) !== id));
        setSongs(prev => prev.filter(s => s.id !== id));
        
        // Update cache
        if (currentSourceId && libraryCache[currentSourceId]) {
            libraryCache[currentSourceId].files = libraryCache[currentSourceId].files.filter(f => String(f.id) !== id);
            libraryCache[currentSourceId].songs = libraryCache[currentSourceId].songs.filter(s => s.id !== id);
        }
    };
    
    const refresh = () => {
        return loadLibrary(currentSourceId || 'all', true);
    };

    return {
        configUrl,
        isLoading,
        isLoadingMore,
        error,
        sources,
        currentView,
        currentSourceId,
        currentPath,
        files,
        songs,
        page,
        hasMore,
        saveConfig,
        enterSource,
        loadMore,
        navigateUp,
        navigateToFolder,
        updateSong,
        removeFile,
        refresh
    };
};
