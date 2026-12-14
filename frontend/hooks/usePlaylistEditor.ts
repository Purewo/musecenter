import { useCallback, useEffect, useRef, useState } from 'react';
import type { Playlist, PlaylistCoverConfig, PlaylistCoverSelection, PlaylistEdit, Song } from '../types';
import { apiClient, mapApiSongToSong, resolveFileUrl } from '../utils/apiClient';
import { PlaylistEditError, toPlaylistEditError } from '../utils/apiErrors';
import { playlistCoverChoices, validatePlaylistCoverFile } from '../utils/playlistCover';
import { accountSession } from '../utils/accountSession';
import { useAccountSession } from './useAccountSession';

export type SavePlaylist = (id: string, edit: PlaylistEdit) => Promise<Playlist>;

// Mount once per open edit modal (key=playlist.id). No layout or App wiring here.
export function usePlaylistEditor(playlist: Playlist, savePlaylist: SavePlaylist) {
    const session = useAccountSession();
    const [loadedGeneration, setLoadedGeneration] = useState(-1);
    const [name, setName] = useState(playlist.name);
    const [description, setDescription] = useState(playlist.description ?? '');
    const [cover, setCover] = useState<PlaylistCoverSelection>({ source: 'keep' });
    const [previewUrl, setPreviewUrl] = useState(playlist.coverUrl ?? '');
    const [savedCoverSource, setSavedCoverSource] = useState(playlist.coverSource ?? 'auto');
    const [savedCoverSongId, setSavedCoverSongId] = useState(playlist.coverSongId ?? null);
    const [songs, setSongs] = useState<Song[]>([]);
    const [config, setConfig] = useState<PlaylistCoverConfig | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isValidating, setIsValidating] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [loadError, setLoadError] = useState<PlaylistEditError | null>(null);
    const [configError, setConfigError] = useState<PlaylistEditError | null>(null);
    const [error, setError] = useState<PlaylistEditError | null>(null);
    const [reload, setReload] = useState(0);
    const alive = useRef(false);
    const busy = useRef(false);
    const validation = useRef(0);
    const validating = useRef(false);
    const objectUrl = useRef<string | null>(null);
    const original = useRef({ name: playlist.name, description: playlist.description ?? '', coverUrl: playlist.coverUrl ?? '' });

    const releasePreview = useCallback(() => {
        if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
        objectUrl.current = null;
    }, []);

    useEffect(() => {
        alive.current = true;
        const controller = new AbortController();
        busy.current = false;
        setIsSaving(false);
        setLoadedGeneration(-1);
        setName(''); setDescription(''); setSongs([]); setPreviewUrl('');
        original.current = { name: '', description: '', coverUrl: '' };
        setIsLoading(true);
        setIsValidating(false);
        setConfig(null);
        setLoadError(null);
        setConfigError(null);
        if (session.status !== 'ready') {
            setIsLoading(session.status === 'loading');
            return () => { alive.current = false; controller.abort(); validation.current++; releasePreview(); };
        }
        // Read-only, complete playlist members, independent upload-config failure.
        apiClient.getPlaylistDetail(playlist.id, controller.signal).then(data => {
            if (controller.signal.aborted) return;
            original.current = { name: data.info.name, description: data.info.description ?? '', coverUrl: resolveFileUrl(data.info.coverUrl) };
            setName(original.current.name);
            setDescription(original.current.description);
            setSongs(data.tracks.map(mapApiSongToSong));
            setSavedCoverSource(data.info.coverSource ?? 'auto');
            setSavedCoverSongId(data.info.coverSongId ?? null);
            releasePreview();
            setCover({ source: 'keep' });
            setPreviewUrl(original.current.coverUrl);
            setLoadedGeneration(session.generation);
        }).catch(failure => {
            if (!controller.signal.aborted) setLoadError(toPlaylistEditError(failure));
        }).finally(() => {
            if (!controller.signal.aborted) setIsLoading(false);
        });
        apiClient.getPlaylistCoverConfig(controller.signal).then(value => {
            if (!controller.signal.aborted) setConfig(value);
        }).catch(failure => {
            if (!controller.signal.aborted) setConfigError(toPlaylistEditError(failure));
        });
        return () => {
            alive.current = false;
            controller.abort();
            validation.current++;
            validating.current = false;
            releasePreview();
        };
    }, [playlist.id, reload, releasePreview, session.generation, session.status]);

    const visible = session.status === 'ready' && loadedGeneration === session.generation;
    const canEdit = visible && !isLoading && !loadError && !busy.current;
    const choices = playlistCoverChoices(songs);

    const selectFile = async (file: File): Promise<boolean> => {
        if (!canEdit || busy.current) return false;
        if (!config) {
            setError(configError ?? new PlaylistEditError('正在读取图片限制，请稍后重试', 'validation', 'cover'));
            return false;
        }
        const sequence = ++validation.current;
        validating.current = true;
        setIsValidating(true);
        setError(null);
        try {
            await validatePlaylistCoverFile(file, config);
            if (!alive.current || sequence !== validation.current) return false;
            const url = URL.createObjectURL(file);
            releasePreview();
            objectUrl.current = url;
            setCover({ source: 'upload', file });
            setPreviewUrl(url);
            return true;
        } catch (failure) {
            if (alive.current && sequence === validation.current) setError(toPlaylistEditError(failure));
            return false;
        } finally {
            if (alive.current && sequence === validation.current) {
                validating.current = false;
                setIsValidating(false);
            }
        }
    };

    const selectSong = (songId: string): boolean => {
        if (!canEdit || busy.current) return false;
        const song = choices.find(item => (item.song_id || item.id) === songId);
        if (!song) {
            setError(new PlaylistEditError('这首歌不在当前歌单中或没有可用封面', 'validation', 'cover'));
            return false;
        }
        validation.current++;
        validating.current = false;
        setIsValidating(false);
        releasePreview();
        setCover({ source: 'song', songId });
        setPreviewUrl(song.coverUrl ?? '');
        setError(null);
        return true;
    };

    const keepCover = () => {
        if (!canEdit || busy.current) return;
        validation.current++;
        validating.current = false;
        setIsValidating(false);
        releasePreview();
        setCover({ source: 'keep' });
        setPreviewUrl(original.current.coverUrl);
        setError(null);
    };

    // Disable close/escape/backdrop during Save: cancellation cannot undo a sent PUT.
    const cancel = (): boolean => {
        if (busy.current) return false;
        validation.current++;
        validating.current = false;
        releasePreview();
        setCover({ source: 'keep' });
        setPreviewUrl(original.current.coverUrl);
        setName(original.current.name);
        setDescription(original.current.description);
        setIsValidating(false);
        setError(null);
        return true;
    };

    const save = async (): Promise<Playlist | null> => {
        if (!canEdit || busy.current || validating.current) return null;
        const auth = accountSession.getSnapshot();
        busy.current = true; // Synchronous guard also blocks same-tick double clicks.
        setIsSaving(true);
        setError(null);
        try {
            const saved = await savePlaylist(playlist.id, { name, description, cover });
            if (!accountSession.isCurrent(auth)) return null;
            if (alive.current) {
                original.current = { name: saved.name, description: saved.description ?? '', coverUrl: saved.coverUrl ?? '' };
                releasePreview();
                setCover({ source: 'keep' });
                setPreviewUrl(saved.coverUrl ?? '');
                setSavedCoverSource(saved.coverSource ?? 'auto');
                setSavedCoverSongId(saved.coverSongId ?? null);
            }
            return saved;
        } catch (failure) {
            if (alive.current && accountSession.isCurrent(auth)) setError(toPlaylistEditError(failure));
            return null; // Keep all draft fields/File/preview for retry.
        } finally {
            if (accountSession.isCurrent(auth)) {
                busy.current = false;
                if (alive.current) setIsSaving(false);
            }
        }
    };

    return {
        name: visible ? name : '', description: visible ? description : '', cover: visible ? cover : { source: 'keep' as const }, previewUrl: visible ? previewUrl : '', savedCoverSource, savedCoverSongId: visible ? savedCoverSongId : null,
        songs: visible ? songs : [], choices: visible ? choices : [], config, isLoading, isValidating, isSaving, loadError, configError, error,
        setName: (value: string) => { if (canEdit && !busy.current) setName(value); },
        setDescription: (value: string) => { if (canEdit && !busy.current) setDescription(value); },
        selectFile, selectSong, keepCover, cancel, save,
        retryLoad: () => { if (!busy.current) setReload(value => value + 1); },
    };
}
