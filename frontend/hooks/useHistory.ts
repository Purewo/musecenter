
import { useState, useCallback, useEffect, useRef } from 'react';
import { Song } from '../types'; 
import { apiClient, mapApiSongToSong } from '../utils/apiClient';

export const useHistory = () => {
    const [songs, setSongs] = useState<Song[]>([]); 
    const [isLoading, setIsLoading] = useState(true);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [page, setPage] = useState(1);
    
    // Prevent double fetch in Strict Mode
    const isFetchingRef = useRef(false);
    
    const loadHistory = useCallback(async (reset = false) => {
        if (!reset && !hasMore) return;
        if (isFetchingRef.current) return;

        isFetchingRef.current = true;

        if (reset) setIsLoading(true);
        else setIsLoadingMore(true);
        
        setError(null);
        const loadPage = reset ? 1 : page;

        try {
            const data = await apiClient.getPlayHistory(loadPage, 50);
            const mapped = data.list.map(mapApiSongToSong);

            setSongs(prev => reset ? mapped : [...prev, ...mapped]);
            setHasMore(data.pagination.hasNextPage);
            setPage(data.pagination.page + 1);

        } catch (e: any) {
            console.warn("History API failed:", e);
            if (reset) setSongs([]);
            setHasMore(false);
        } finally {
            setIsLoading(false);
            setIsLoadingMore(false);
            isFetchingRef.current = false;
        }
    }, [hasMore, page]);

    useEffect(() => {
        loadHistory(true);
    }, []);

    const updateSong = (updatedSong: Song) => {
        setSongs(prev => prev.map(s => s.id === updatedSong.id ? updatedSong : s));
    };

    const removeSong = (id: string) => {
        setSongs(prev => prev.filter(s => s.id !== id));
    };

    return {
        songs, 
        isLoading,
        isLoadingMore,
        hasMore,
        error,
        loadMore: () => loadHistory(false),
        refresh: () => loadHistory(true),
        updateSong,
        removeSong
    };
};
