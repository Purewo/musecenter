import type { Dispatch, SetStateAction, MouseEvent } from 'react';
import type { Song } from '../types';
import type { PlayerSubscriptions } from './playerSubscriptions';

export type PlaySong = (song: Song, openPlayer?: boolean, context?: Song[]) => void;
export type SongContextHandler = (event: MouseEvent, song: Song, context?: Song[]) => void;

/** Missing context uses the visible sorted list. An explicitly empty list plays
 * only this song, rather than leaving an unrelated engine queue in place. */
export function playbackContext(song: Song, context: Song[] | null | undefined, fallback: Song[]): Song[] {
    const source = context ?? fallback;
    return source.length ? source : [song];
}

export async function toggleFavoriteForPlayback(song: Song, dependencies: {
    toggleLike: (song: Song) => Promise<{ success: boolean; isFavorite?: boolean }>;
    isCurrent: () => boolean;
    setCurrentSong: Dispatch<SetStateAction<Song | null>>;
}): Promise<boolean | null> {
    const result = await dependencies.toggleLike(song);
    if (!dependencies.isCurrent() || !result.success || result.isFavorite === undefined) return null;
    const isFavorite = result.isFavorite;
    dependencies.setCurrentSong(current => {
        // Recheck inside the updater: React may evaluate it after a session reset.
        if (!dependencies.isCurrent() || current?.id !== song.id) return current;
        return { ...current, isFavorite };
    });
    return isFavorite;
}

/** Filter the existing low-frequency channel without creating a second player. */
export function createBackgroundSubscription(store: PlayerSubscriptions) {
    const select = () => {
        const { analyser, currentSong, bufferState } = store.getState();
        return { analyser, currentSong, bufferState };
    };
    let snapshot = select();
    const getSnapshot = () => {
        const next = select();
        if (next.analyser !== snapshot.analyser || next.currentSong !== snapshot.currentSong || next.bufferState !== snapshot.bufferState) snapshot = next;
        return snapshot;
    };
    return {
        getSnapshot,
        subscribe: (notify: () => void) => store.subscribeState(() => {
            const previous = snapshot;
            if (getSnapshot() !== previous) notify();
        }),
    };
}
