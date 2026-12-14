
import { useState, useEffect, useCallback, useRef } from 'react';
import { Song, Playlist, PlaylistEdit } from '../types';
import { apiClient, mapApiSongToSong } from '../utils/apiClient';
import { mapApiPlaylist, createPlaylistRequestGuard } from '../utils/playlistState';
import { PlaylistEditError, toPlaylistEditError } from '../utils/apiErrors';
import { accountSession } from '../utils/accountSession';
import { useAccountSession } from './useAccountSession';
import { PROFILE_CHANGED } from '../utils/profileEvents';
import { useSongMetadataUpdates } from './useSongMetadataUpdates';

export const usePlaylists = () => {
    const session = useAccountSession();
    const [dataGeneration, setDataGeneration] = useState(-1);
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [playlists, setPlaylists] = useState<Playlist[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<PlaylistEditError | null>(null);
    const [savingPlaylistIds, setSavingPlaylistIds] = useState<string[]>([]);
    const guard = useRef(createPlaylistRequestGuard());
    const listSequence = useRef(0);
    const metadataUpdates = useSongMetadataUpdates(event => {
        if (event.kind === 'saved') setPlaylists(previous => previous.map(playlist => ({
            ...playlist, songs: playlist.songs?.map(metadataUpdates.reconcile),
        })));
    });

    const loadPlaylists = useCallback(async () => {
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') return;
        setIsLoading(true);
        setStatus('loading');
        const sequence = ++listSequence.current;
        const isCurrent = guard.current.listRead();
        try {
            const list = await apiClient.getPlaylists();
            if (isCurrent() && accountSession.isCurrent(auth)) {
                setPlaylists(prev => list.map(info => mapApiPlaylist(info, prev.find(pl => pl.id === info.id))));
                setDataGeneration(auth.generation);
                setStatus('ready');
                setError(null);
            }
        } catch (e) {
            if (isCurrent() && accountSession.isCurrent(auth)) { setError(toPlaylistEditError(e)); setStatus('error'); }
        } finally {
            if (sequence === listSequence.current && accountSession.isCurrent(auth)) setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        setPlaylists([]); setError(null); setSavingPlaylistIds([]);
        guard.current = createPlaylistRequestGuard();
        setDataGeneration(-1); setStatus('loading');
        if (session.status === 'ready') void loadPlaylists();
    }, [session.generation, session.status, loadPlaylists]);

    useEffect(() => {
        const changed = (event: Event) => {
            if ((event as CustomEvent).detail?.keys?.includes('playlists')) void loadPlaylists();
        };
        window.addEventListener(PROFILE_CHANGED, changed);
        return () => window.removeEventListener(PROFILE_CHANGED, changed);
    }, [loadPlaylists]);

    const createPlaylist = async (name: string, description?: string) => {
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') return null;
        try {
            const plObj = await apiClient.createPlaylist(name, description);
            if (!accountSession.isCurrent(auth)) return null;
            
            if (plObj && plObj.id) {
                const plData: Playlist = { 
                    id: plObj.id,
                    name: plObj.name,
                    description: description,
                    trackCount: 0,
                    songs: []
                };
                setPlaylists(prev => prev.some(pl => pl.id === plData.id) ? prev : [...prev, plData]);
                return plData.id;
            }
            return null;
        } catch (e) {
            console.error("Failed to create playlist", e);
            return null;
        }
    };
    
    const savePlaylist = useCallback(async (id: string, edit: PlaylistEdit): Promise<Playlist> => {
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') throw new PlaylistEditError('请先登录并验证账号', 'auth');
        const finish = guard.current.beginWrite(id);
        setSavingPlaylistIds(prev => [...prev, id]);
        setError(null);
        try {
            const info = await apiClient.savePlaylist(id, edit);
            if (!accountSession.isCurrent(auth)) throw new PlaylistEditError('账号已切换，已忽略旧响应', 'auth');
            if (!info || info.id !== id || !['auto', 'upload', 'song'].includes(info.coverSource)) {
                throw new PlaylistEditError('歌单服务版本不匹配，请稍后重试', 'contract');
            }
            const saved = mapApiPlaylist(info);
            // The list and selected detail both derive from this one state array.
            setPlaylists(prev => prev.some(pl => pl.id === id)
                ? prev.map(pl => pl.id === id ? mapApiPlaylist(info, pl) : pl)
                : [...prev, saved]);
            return saved;
        } catch (e) {
            const failure = toPlaylistEditError(e);
            if (accountSession.isCurrent(auth)) setError(failure);
            throw failure;
        } finally {
            finish();
            if (accountSession.isCurrent(auth)) {
                setSavingPlaylistIds(prev => prev.filter(value => value !== id));
                void loadPlaylists(); // Any event-triggered GET during the write was intentionally invalidated.
            }
        }
    }, [loadPlaylists]);

    // Retained for existing text-only call sites; new UI uses the throwing API.
    const updatePlaylist = async (id: string, name: string, description?: string): Promise<boolean> => {
        try {
            await savePlaylist(id, { name, description });
            return true;
        } catch {
            return false;
        }
    };

    const deletePlaylist = async (id: string) => {
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') return false;
        try {
            await apiClient.deletePlaylist(id);
            if (!accountSession.isCurrent(auth)) return false;
            setPlaylists(prev => prev.filter(p => p.id !== id));
            return true;
        } catch (e) {
            console.error("Failed to delete playlist", e);
            return false;
        }
    };

    const fetchPlaylistDetails = useCallback(async (id: string) => {
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') return;
        const isCurrent = guard.current.detailRead(id);
        try {
            const data = await apiClient.getPlaylistDetail(id);
            const mappedSongs = data.tracks.map(mapApiSongToSong);
            if (isCurrent() && accountSession.isCurrent(auth)) setPlaylists(prev => prev.some(pl => pl.id === id)
                ? prev.map(pl => pl.id === id ? mapApiPlaylist(data.info, pl, mappedSongs) : pl)
                : [...prev, mapApiPlaylist(data.info, undefined, mappedSongs)]);
        } catch (e) {
            if (isCurrent() && accountSession.isCurrent(auth)) setError(toPlaylistEditError(e));
        }
    }, []);

    const getPlaylistTracks = async (id: string): Promise<Song[] | null> => {
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') return null;
        try {
            const data = await apiClient.getPlaylistDetail(id);
            if (!accountSession.isCurrent(auth)) return null;
            return data.tracks.map(mapApiSongToSong);
        } catch (e) {
            console.error("Failed to get playlist tracks", e);
            return null;
        }
    };

    const addToPlaylist = async (playlistId: string, song: Song): Promise<boolean> => {
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') return false;
        if (!song.song_id && !song.id) return false;
        const trackId = song.song_id || song.id;
        
        try {
            await apiClient.addTracksToPlaylist(playlistId, [trackId]);
            if (!accountSession.isCurrent(auth)) return false;
            await fetchPlaylistDetails(playlistId);
            return true;
        } catch (e) {
            console.error("Failed to add to playlist", e);
            return false;
        }
    };

    const removeFromPlaylist = async (playlistId: string, song: Song): Promise<boolean> => {
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') return false;
        const trackId = song.song_id || song.id;
        try {
            await apiClient.removeTracksFromPlaylist(playlistId, [trackId]);
            if (!accountSession.isCurrent(auth)) return false;
            
            setPlaylists(prev => prev.map(pl => {
                if (pl.id === playlistId) {
                    const newSongs = (pl.songs || []).filter(s => (s.song_id || s.id) !== trackId);
                    
                    // Optimistic update: If playlist becomes empty, reset coverUrl immediately
                    let newCoverUrl = pl.coverUrl;
                    if (newSongs.length === 0 && (!pl.coverSource || pl.coverSource === 'auto')) {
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

    const visiblePlaylists = session.status === 'ready' && dataGeneration === session.generation ? playlists : [];
    const getPlaylist = (id: string | null) => {
        if (!id) return null;
        return visiblePlaylists.find(p => p.id === id) || null;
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
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') return;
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
            if (accountSession.isCurrent(auth)) loadPlaylists();
        }
    };

    return {
        playlists: visiblePlaylists,
        status: session.status === 'ready' ? (status === 'error' ? 'error' : dataGeneration === session.generation ? status : 'loading') : session.status,
        total: session.status === 'ready' && status === 'ready' && dataGeneration === session.generation ? visiblePlaylists.length : null,
        isLoading: session.status === 'loading' || (session.status === 'ready' && (isLoading || (dataGeneration !== session.generation && status !== 'error'))),
        error: session.status === 'ready' ? error : null,
        savingPlaylistIds: session.status === 'ready' && dataGeneration === session.generation ? savingPlaylistIds : [],
        loadPlaylists,
        savePlaylist,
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
