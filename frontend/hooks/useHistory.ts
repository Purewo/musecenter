import { useSyncExternalStore } from 'react';
import { historyCollection } from '../utils/accountSongCollection';

export const useHistory = () => {
    const state = useSyncExternalStore(historyCollection.subscribe, historyCollection.getSnapshot, historyCollection.getSnapshot);
    return { ...state, ...historyCollection };
};
