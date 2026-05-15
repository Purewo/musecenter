
import { useState, useEffect, useCallback } from 'react';
import { Album } from '../types';
import { apiClient, resolveFileUrl } from '../utils/apiClient';

export const useAlbums = () => {
    const [albums, setAlbums] = useState<Album[]>([]);
    const [isLoading, setIsLoading] = useState(false);

    const loadAlbums = useCallback(async () => {
        setIsLoading(true);
        try {
            const data = await apiClient.getAlbums();
            const mapped = data.list.map(a => ({
                id: a.id,
                title: a.title,
                artist: a.artist,
                coverUrl: resolveFileUrl(a.coverUrl),
                songCount: a.songCount
            }));
            setAlbums(mapped);
        } catch (e) {
            console.error("Failed to load albums", e);
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        loadAlbums();
    }, []);

    return { albums, isLoading, refresh: loadAlbums };
};
