import { PlayMode, type Song } from '../types';

// Keep the speculative shuffle choice stable until playback, mode or queue changes.
// Candidate IDs exclude every occurrence of the current track, not only its index.
export function createNextSongSelection(random: () => number = Math.random) {
    let cached: { key: string; id: string } | undefined;
    return {
        clear() { cached = undefined; },
        select(queue: Song[], current: Song | null, currentId: string, mode: PlayMode,
               autoEnded: boolean, pending: readonly string[] = []): Song | null {
            if (!queue.length) return current;
            const index = queue.findIndex(song => song.id === currentId);
            if (autoEnded && mode === PlayMode.SINGLE_LOOP) return index < 0 ? queue[0] : queue[index];
            const explicit = pending.map(id => queue.find(song => song.id === id)).find(Boolean);
            if (explicit) return explicit;
            if (mode !== PlayMode.SHUFFLE) return queue[(index + 1) % queue.length];
            const candidates = [...new Map(queue.filter(song => song.id !== currentId).map(song => [song.id, song])).values()];
            if (!candidates.length) return queue[0];
            const key = JSON.stringify([currentId, mode, queue.map(song => song.id), pending]);
            if (!cached || cached.key !== key) {
                cached = { key, id: candidates[Math.floor(random() * candidates.length)].id };
            }
            return candidates.find(song => song.id === cached!.id) || candidates[0];
        }
    };
}
