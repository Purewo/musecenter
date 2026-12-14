import type { ApiPlaylistInfo, Playlist, Song } from '../types';
import { resolveFileUrl } from './apiClient';
import { PlaylistEditError } from './apiErrors';

export const mapApiPlaylist = (info: ApiPlaylistInfo, previous?: Playlist, songs?: Song[]): Playlist => ({
    ...previous,
    id: info.id,
    name: info.name,
    description: info.description ?? '',
    coverUrl: resolveFileUrl(info.coverUrl),
    coverSource: info.coverSource ?? 'auto',
    coverSongId: info.coverSongId ?? null,
    trackCount: songs ? songs.length : info.trackCount,
    songs: songs ?? previous?.songs ?? [],
    createdAt: info.createdAt ?? previous?.createdAt,
    updatedAt: info.updatedAt ?? previous?.updatedAt,
});

// A late GET must never undo a successful PUT. Separate detail sequences allow
// unrelated playlists to load together; writes also invalidate list snapshots.
export function createPlaylistRequestGuard() {
    let revision = 0;
    let listSequence = 0;
    const detailSequences = new Map<string, number>();
    const writes = new Set<string>();
    return {
        listRead() {
            const start = revision, sequence = ++listSequence;
            const wasWriting = writes.size > 0;
            return () => !wasWriting && !writes.size && revision === start && sequence === listSequence;
        },
        detailRead(id: string) {
            const start = revision, sequence = (detailSequences.get(id) ?? 0) + 1;
            detailSequences.set(id, sequence);
            const wasWriting = writes.has(id);
            return () => !wasWriting && !writes.has(id) && revision === start && detailSequences.get(id) === sequence;
        },
        beginWrite(id: string) {
            if (writes.has(id)) throw new PlaylistEditError('正在保存，请勿重复提交', 'busy');
            writes.add(id);
            revision++;
            return () => { writes.delete(id); revision++; };
        },
    };
}
