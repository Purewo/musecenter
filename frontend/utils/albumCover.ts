import type { Album, Song } from '../types';
import { resolveFileUrl } from './apiClient';

export const collectionIdentity = (album: { id: string; collectionId?: string }): string => album.collectionId || album.id;

export type AlbumNavigate = (id: string, preview?: Album) => void;

// Only the exact collection may supply a navigation preview. Never use a title
// (artist collections and ordinary albums can share one).
export function albumCoverCandidates(id: string, detail: unknown, preview: Album | undefined, tracks: Song[]): string[] {
    const usable = tracks.filter(song => song.coverState !== 'cleared');
    const allExplicitlyEmpty = tracks.length > 0 && tracks.every(song => song.coverState === 'cleared' || (!!song.coverState && !song.coverUrl));
    const values = [allExplicitlyEmpty ? null : detail, !allExplicitlyEmpty && (preview && collectionIdentity(preview) === id) ? preview.coverUrl : '', ...usable.map(song => song.coverUrl)];
    return [...new Set(values.filter((value): value is string => typeof value === 'string' && !!value.trim()).map(value => resolveFileUrl(value.trim())))];
}

// Requests are also invalidated on leaving a collection and metadata resets.
export function createAlbumRequestGuard(readContext: () => string) {
    let serial = 0;
    return {
        invalidate: () => { serial++; },
        begin: () => {
            const version = ++serial, context = readContext();
            return () => version === serial && context === readContext();
        },
    };
}
