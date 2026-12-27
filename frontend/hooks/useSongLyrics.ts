import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Song } from '../types';
import { apiClient } from '../utils/apiClient';
import { lyricsState } from '../utils/lyricsState';
import { createSongLyricsReader } from '../utils/songLyricsReader';
import { activeLyricIndex } from '../utils/lyrics';
import { usePlayerProgress, usePlayerState } from './usePlayerSubscriptions';
/** Both players use this instead of independent getLyrics effects. Audio is untouched. */
export function useSongLyrics(song: Song | null) {
    const id = String(song?.song_id || song?.id || '');
    const version = useSyncExternalStore(lyricsState.subscribe, () => lyricsState.version(id));
    const session = lyricsState.session();
    const track = song?.kugouTrack;
    const title = song?.title || '', artist = song?.artist || '';
    const reader = useMemo(() => createSongLyricsReader(id, track
        ? (_, signal) => apiClient.getKugouLyrics(track, title, artist, signal)
        : trackId => apiClient.getLyrics(trackId)),
        [id, session, track?.hash, track?.duration, track && title, track && artist]);
    const state = useSyncExternalStore(reader.subscribe, reader.getSnapshot);
    useEffect(() => { if (id) void reader.refresh(); return reader.cancel; }, [reader, version, id]);
    return { ...state, refresh: reader.refresh, isSynced: state.lines.length > 0 };
}

/** For playback panels that need the timed line. Both tracks use player time. */
export function useSynchronizedLyrics(offsetSeconds = 0.25) {
    const { currentSong } = usePlayerState();
    const { currentTime } = usePlayerProgress();
    const lyrics = useSongLyrics(currentSong);
    return { ...lyrics, activeIndex: activeLyricIndex(lyrics.lines, currentTime, offsetSeconds) };
}
