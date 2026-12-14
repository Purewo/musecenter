import type { ApiSong, Song } from '../types';
import { getBackendBaseUrl, TOKEN_KEY } from './apiClient';

type Projection = Pick<Song, 'title' | 'artist' | 'album' | 'genre' | 'year' | 'trackNumber' | 'coverUrl' | 'coverSource' | 'coverState' | 'coverVersion'>;
type RawProjection = Pick<ApiSong, 'id' | 'title' | 'artist' | 'album' | 'genre' | 'year' | 'trackNumber' | 'coverUrl' | 'coverSource' | 'coverState' | 'coverVersion'>;
export type SongMetadataUpdate = { kind: 'saved'; id: string; revision: number } | { kind: 'reset'; revision: number };

// This is a small metadata/version overlay, never a second library, queue or
// playlist source. Existing owners keep their arrays and playback flags.
export function createSongMetadataUpdates(readContext: () => string) {
    let context: string | null = null, revision = 0;
    const patches = new Map<string, { raw: RawProjection; view: Projection }>();
    const listeners = new Set<(event: SongMetadataUpdate) => void>();
    const getContext = () => {
        const next = readContext();
        if (context !== next) { context = next; patches.clear(); revision++; }
        return next;
    };
    const reconcile = (song: Song): Song => {
        getContext();
        if (song.source !== 'backend') return song;
        const patch = patches.get(song.song_id || song.id);
        if (!patch || (song.coverVersion ?? 0) > (patch.view.coverVersion ?? 0)) return song;
        return { ...song, ...patch.view };
    };
    return {
        getContext,
        getRevision: () => { getContext(); return revision; },
        subscribe: (listener: (event: SongMetadataUpdate) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        reconcile,
        reconcileApi: (song: ApiSong): ApiSong => {
            getContext();
            const patch = patches.get(song.id);
            if (!patch || (song.coverVersion ?? 0) > (patch.raw.coverVersion ?? 0)) return song;
            const { title, artist, album, genre, year, trackNumber, coverUrl, coverSource, coverState, coverVersion } = patch.raw;
            return { ...song, title, artist, album, genre, year, trackNumber, coverUrl, coverSource, coverState, coverVersion };
        },
        publish: (raw: ApiSong, resolvedCoverUrl: string, expectedContext: string): boolean => {
            if (getContext() !== expectedContext || !Number.isSafeInteger(raw.coverVersion) || raw.coverVersion! < 1) return false;
            const old = patches.get(raw.id);
            if (old && old.raw.coverVersion! >= raw.coverVersion!) return false;
            const { title, artist, album, genre, year, trackNumber, coverSource, coverState, coverVersion } = raw;
            patches.set(raw.id, { raw: { id: raw.id, title, artist, album, genre, year, trackNumber,
                coverUrl: coverState === 'cleared' ? null : raw.coverUrl, coverSource, coverState, coverVersion }, view: { title, artist, album, genre, year, trackNumber,
                coverUrl: coverState === 'cleared' ? '' : resolvedCoverUrl, coverSource, coverState, coverVersion } });
            const event: SongMetadataUpdate = { kind: 'saved', id: raw.id, revision: ++revision };
            // A subscriber/UI error cannot turn a committed server save into a
            // reported save failure or prevent the other owners updating.
            listeners.forEach(listener => { try { listener(event); } catch { /* isolate subscribers */ } });
            return true;
        },
        reset: () => {
            context = readContext(); patches.clear();
            const event: SongMetadataUpdate = { kind: 'reset', revision: ++revision };
            listeners.forEach(listener => { try { listener(event); } catch { /* isolate subscribers */ } });
        },
    };
}

// Deferred reads keep importing apiClient safe on the anonymous share route.
// Context contains a token only in private memory, never in events or storage.
export const songMetadataUpdates = createSongMetadataUpdates(() => JSON.stringify([
    getBackendBaseUrl(), typeof localStorage === 'undefined' ? null : localStorage.getItem(TOKEN_KEY),
]));
