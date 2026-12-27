import { useSyncExternalStore } from 'react';
import type { Song } from '../types';
import { apiClient } from '../utils/apiClient';
import { accountSession } from '../utils/accountSession';
import { favoriteCollection } from '../utils/accountSongCollection';

const pendingFavorites = new Set<string>();

export const useFavorites = () => {
    const state = useSyncExternalStore(favoriteCollection.subscribe, favoriteCollection.getSnapshot, favoriteCollection.getSnapshot);
    const toggleLike = async (song: Song): Promise<{ success: boolean; isFavorite?: boolean }> => {
        const auth = await accountSession.ensure();
        if (!accountSession.isCurrent(auth) || song.source === 'kugou-preview') return { success: false };
        const id = song.song_id || song.id;
        if (!id) return { success: false };
        const key = JSON.stringify([auth.generation, id]);
        if (pendingFavorites.has(key)) return { success: false };
        pendingFavorites.add(key);
        try {
            const data = await apiClient.toggleFavorite(id);
            if (!accountSession.isCurrent(auth)) return { success: false };
            return { success: true, isFavorite: data.isFavorite };
        } catch {
            if (accountSession.isCurrent(auth)) await favoriteCollection.refresh();
            return { success: false };
        } finally { pendingFavorites.delete(key); }
    };
    return { ...state, ...favoriteCollection, toggleLike };
};
