import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Song } from '../types';
import { apiClient } from '../utils/apiClient';
import { lyricsState } from '../utils/lyricsState';
import { createSongLyricsReader } from '../utils/songLyricsReader';
/** Both players use this instead of independent getLyrics effects. Audio is untouched. */
export function useSongLyrics(song: Song | null) {
    const id = String(song?.song_id || song?.id || '');
    const version = useSyncExternalStore(lyricsState.subscribe, () => lyricsState.version(id));
    const session = lyricsState.session();
    const reader = useMemo(() => createSongLyricsReader(id, apiClient.getLyrics), [id, session]);
    const state = useSyncExternalStore(reader.subscribe, reader.getSnapshot);
    useEffect(() => { if (id) void reader.refresh(); return reader.cancel; }, [reader, version, id]);
    return { ...state, refresh: reader.refresh, isSynced: state.lines.length > 0 };
}
