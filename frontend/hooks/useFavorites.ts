import { useSyncExternalStore } from 'react';
import type { Song } from '../types';
import { apiClient } from '../utils/apiClient';
import { accountSession } from '../utils/accountSession';
import { favoriteCollection } from '../utils/accountSongCollection';

export const useFavorites = () => {
    const state = useSyncExternalStore(favoriteCollection.subscribe, favoriteCollection.getSnapshot, favoriteCollection.getSnapshot);
    const toggleLike = async (song: Song): Promise<{ success: boolean; isFavorite?: boolean }> => {
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') return { success: false };
        try {
            const data = await apiClient.toggleFavorite(song.song_id || song.id);
            if (!accountSession.isCurrent(auth)) return { success: false };
            return { success: true, isFavorite: data.isFavorite };
        } catch { return { success: false }; }
    };
    return { ...state, ...favoriteCollection, toggleLike };
};
