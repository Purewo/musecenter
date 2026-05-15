
import { useState, useCallback, useEffect, useRef } from 'react';
import { Song } from '../types';
import { apiClient, mapApiSongToSong } from '../utils/apiClient';

export const useFavorites = () => {
    const [songs, setSongs] = useState<Song[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [error, setError] = useState<string | null>(null);
    
    const isFetching = useRef(false);

    const loadFavorites = useCallback(async (reset = false) => {
        if (isFetching.current) return;
        isFetching.current = true;

        const loadPage = reset ? 1 : page;

        if (reset) {
            setIsLoading(true);
            setSongs([]); 
        } else {
            setIsLoadingMore(true);
        }
        
        setError(null);

        try {
            const data = await apiClient.getFavorites(loadPage, 50);
            
            const mappedSongs = data.list.map(s => ({
                ...mapApiSongToSong(s),
                isFavorite: true
            }));

            setSongs(prev => (reset ? mappedSongs : [...prev, ...mappedSongs]));
            
            setHasMore(data.pagination.hasNextPage);
            setPage(data.pagination.page + 1);

        } catch (e: any) {
            console.error("Failed to load favorites:", e);
            setError(e.message || "无法加载收藏夹");
            setHasMore(false);
        } finally {
            setIsLoading(false);
            setIsLoadingMore(false);
            isFetching.current = false;
        }
    }, [page]); 

    // Initial load trigger
    useEffect(() => {
        loadFavorites(true);
    }, []);

    const toggleLike = async (song: Song): Promise<{ success: boolean, isFavorite?: boolean }> => {
        const id = song.song_id || song.id;
        if (!id) return { success: false };

        try {
            const data = await apiClient.toggleFavorite(id);
            const newIsFavorite = data.isFavorite;

            if (newIsFavorite) {
                // Add to local list if successful and not present
                setSongs(prev => {
                    if (prev.some(s => s.id === id)) return prev;
                    return [{ ...song, isFavorite: true }, ...prev];
                });
            } else {
                // Remove from local list if successful
                setSongs(prev => prev.filter(s => s.id !== id));
            }
            
            return { success: true, isFavorite: newIsFavorite };
        } catch (e) {
            console.error("Toggle like failed:", e);
            return { success: false };
        }
    };

    return {
        songs,
        isLoading,
        isLoadingMore,
        hasMore,
        error,
        loadMore: () => { 
            if (!isLoading && !isLoadingMore && hasMore) {
                loadFavorites(false);
            }
        },
        refresh: () => loadFavorites(true),
        toggleLike
    };
};
