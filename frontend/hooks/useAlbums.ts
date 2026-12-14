
import { useState, useEffect, useCallback, useRef } from 'react';
import { Album } from '../types';
import { apiClient, resolveFileUrl } from '../utils/apiClient';
import { songMetadataUpdates } from '../utils/songMetadataUpdates';
import { useSongMetadataUpdates } from './useSongMetadataUpdates';

export const useAlbums = () => {
    const [albums, setAlbums] = useState<Album[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const sequence = useRef(0);

    const loadAlbums = useCallback(async () => {
        const context = songMetadataUpdates.getContext(), version = ++sequence.current;
        setIsLoading(true);
        try {
            const data = await apiClient.getAlbums();
            if (context !== songMetadataUpdates.getContext() || version !== sequence.current) return;
            const mapped = data.list.map(a => ({
                id: a.id,
                collectionId: a.collectionId,
                collectionType: a.collectionType,
                title: a.title,
                artist: a.artist,
                coverUrl: resolveFileUrl(a.coverUrl),
                songCount: a.songCount
            }));
            setAlbums(mapped);
        } catch (e) {
            console.error("Failed to load albums", e);
        } finally {
            if (version === sequence.current) setIsLoading(false);
        }
    }, []);
    useSongMetadataUpdates(event => {
        if (event.kind === 'saved') { setAlbums([]); void loadAlbums(); }
        else { sequence.current++; setAlbums([]); setIsLoading(false); void loadAlbums(); }
    });

    useEffect(() => {
        loadAlbums();
    }, []);

    return { albums, isLoading, refresh: loadAlbums };
};
