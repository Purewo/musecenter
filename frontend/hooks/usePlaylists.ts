
import { useState, useEffect, useCallback } from 'react';
import { Song, Playlist } from '../types';
import { apiClient, mapApiSongToSong, resolveFileUrl } from '../utils/apiClient';

export const usePlaylists = () => {
    const [playlists, setPlaylists] = useState<Playlist[]>([]);
    const [isLoading, setIsLoading] = useState(false);

    const loadPlaylists = useCallback(async () => {
        setIsLoading(true);
        try {
            const list = await apiClient.getPlaylists();
            
            const mapped = list.map(p => ({
                id: p.id,
                name: p.name,
                description: p.description,
                trackCount: p.trackCount,
                // Fix: Ensure cover is empty if no tracks to prevents stale images
                coverUrl: (p.trackCount === 0) ? '' : resolveFileUrl(p.coverUrl),
                songs: []
            }));

            // Backend typically returns sorted by order
            setPlaylists(mapped);
        } catch (e) {
            console.error("Failed to load playlists", e);
            setPlaylists([]);
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        loadPlaylists();
    }, []);

    const createPlaylist = async (name: string, description?: string) => {
        try {
            const plObj = await apiClient.createPlaylist(name, description);
            
            if (plObj && plObj.id) {
                const plData: Playlist = { 
                    id: plObj.id,
                    name: plObj.name,
                    description: description,
                    trackCount: 0,
                    songs: []
                };
                setPlaylists(prev => [...prev, plData]);
                return plData.id;
            }
            return null;
        } catch (e) {
            console.error("Failed to create playlist", e);
            return null;
        }
    };
    
    const updatePlaylist = async (id: string, name: string, description?: string): Promise<boolean> => {
        try {
            await apiClient.updatePlaylist(id, name, description);
            setPlaylists(prev => prev.map(p => 
                p.id === id ? { ...p, name: name, description: description || p.description } : p
            ));
            return true;
        } catch (e) {
            console.error("Failed to update playlist", e);
            return false;
        }
    }

    const deletePlaylist = async (id: string) => {
        try {
            await apiClient.deletePlaylist(id);
            setPlaylists(prev => prev.filter(p => p.id !== id));
            return true;
        } catch (e) {
            console.error("Failed to delete playlist", e);
            return false;
        }
    };

    const fetchPlaylistDetails = async (id: string) => {
        try {
            const data = await apiClient.getPlaylistDetail(id);
            
            const mappedSongs = data.tracks.map(mapApiSongToSong);
            const info = data.info || {};
            
            // Fix: Logic to prevent stale cover if playlist is empty (backend sync fix)
            // Even if backend returns a coverUrl, we ignore it if there are no tracks.
            let finalCoverUrl = resolveFileUrl((info as any).coverUrl);
            if (mappedSongs.length === 0) {
                finalCoverUrl = '';
            }
            
            setPlaylists(prev => prev.map(pl => 
                pl.id === id ? { 
                    ...pl, 
                    ...info, 
                    coverUrl: finalCoverUrl,
                    songs: mappedSongs, 
                    trackCount: mappedSongs.length 
                } : pl
            ));
        } catch (e) {
            console.error("Failed to fetch playlist detail", e);
        }
    };

    const getPlaylistTracks = async (id: string): Promise<Song[] | null> => {
        try {
            const data = await apiClient.getPlaylistDetail(id);
            return data.tracks.map(mapApiSongToSong);
        } catch (e) {
            console.error("Failed to get playlist tracks", e);
            return null;
        }
    };

    const addToPlaylist = async (playlistId: string, song: Song): Promise<boolean> => {
        if (!song.song_id && !song.id) return false;
        const trackId = song.song_id || song.id;
        
        try {
            await apiClient.addTracksToPlaylist(playlistId, [trackId]);
            await fetchPlaylistDetails(playlistId);
            return true;
        } catch (e) {
            console.error("Failed to add to playlist", e);
            return false;
        }
    };

    const removeFromPlaylist = async (playlistId: string, song: Song): Promise<boolean> => {
        const trackId = song.song_id || song.id;
        try {
            await apiClient.removeTracksFromPlaylist(playlistId, [trackId]);
            
            setPlaylists(prev => prev.map(pl => {
                if (pl.id === playlistId) {
                    const newSongs = (pl.songs || []).filter(s => (s.song_id || s.id) !== trackId);
                    
                    // Optimistic update: If playlist becomes empty, reset coverUrl immediately
                    let newCoverUrl = pl.coverUrl;
                    if (newSongs.length === 0) {
                        newCoverUrl = '';
                    }

                    return { 
                        ...pl, 
                        songs: newSongs, 
                        trackCount: newSongs.length,
                        coverUrl: newCoverUrl
                    };
                }
                return pl;
            }));

            // Fetch fresh details (will also apply the fix in fetchPlaylistDetails)
            fetchPlaylistDetails(playlistId);

            return true;
        } catch (e) {
            console.error("Failed to remove from playlist", e);
            return false;
        }
    };

    const getPlaylist = (id: string | null) => {
        if (!id) return null;
        return playlists.find(p => p.id === id) || null;
    };

    const updatePlaylistTrack = (playlistId: string, songId: string, updates: Partial<Song>) => {
        setPlaylists(prev => prev.map(pl => {
            if (pl.id !== playlistId) return pl;
            if (!pl.songs) return pl;
            return {
                ...pl,
                songs: pl.songs.map(s => s.id === songId ? { ...s, ...updates } : s)
            };
        }));
    };

    const reorderPlaylists = async (fromIndex: number, toIndex: number) => {
        const newOrder = [...playlists];
        const [removed] = newOrder.splice(fromIndex, 1);
        newOrder.splice(toIndex, 0, removed);
        
        // Optimistic UI update
        setPlaylists(newOrder);

        // API Call
        try {
            const ids = newOrder.map(p => p.id);
            await apiClient.reorderPlaylists(ids);
        } catch (e) {
            console.error("Failed to reorder playlists on server", e);
            // Revert state if failed
            loadPlaylists();
        }
    };

    return {
        playlists,
        isLoading,
        createPlaylist,
        updatePlaylist,
        deletePlaylist,
        addToPlaylist,
        removeFromPlaylist,
        getPlaylist,
        fetchPlaylistDetails,
        getPlaylistTracks,
        updatePlaylistTrack,
        reorderPlaylists
    };
};
