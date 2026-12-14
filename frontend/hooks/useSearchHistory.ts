import { useEffect, useSyncExternalStore } from 'react';
import { searchHistory } from '../utils/searchHistory';
import { SESSION_CHANGED } from '../utils/profileEvents';

// Pass the panel's actual visibility. Reopening always reads server state so
// searches submitted on another device appear without browser-local backfill.
export function useSearchHistory(isOpen: boolean) {
    const state = useSyncExternalStore(searchHistory.subscribe, searchHistory.getSnapshot, searchHistory.getSnapshot);
    useEffect(() => {
        if (!isOpen) return;
        const refresh = () => { void searchHistory.refresh(); };
        const visible = () => { if (document.visibilityState === 'visible') refresh(); };
        refresh();
        window.addEventListener('focus', refresh);
        window.addEventListener(SESSION_CHANGED, refresh);
        window.addEventListener('storage', refresh);
        document.addEventListener('visibilitychange', visible);
        return () => {
            window.removeEventListener('focus', refresh);
            window.removeEventListener(SESSION_CHANGED, refresh);
            window.removeEventListener('storage', refresh);
            document.removeEventListener('visibilitychange', visible);
        };
    }, [isOpen]);
    return { ...state, refresh: searchHistory.refresh, clear: searchHistory.clear };
}
