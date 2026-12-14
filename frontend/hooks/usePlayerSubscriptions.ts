import { createBackgroundSubscription } from '../utils/playbackInteractions';
import { useMemo, useSyncExternalStore } from 'react';
import { usePlayerStore } from '../contexts/PlayerContext';

export function usePlayerProgress() { const s = usePlayerStore(); return useSyncExternalStore(s.subscribeProgress, s.getProgress, s.getProgress); }
export function usePlayerState() { const s = usePlayerStore(); return useSyncExternalStore(s.subscribeState, s.getState, s.getState); }
export function usePlayerQueue() { const s = usePlayerStore(); return useSyncExternalStore(s.subscribeQueue, s.getQueue, s.getQueue); }
export function usePlayerActions() { return usePlayerStore().actions; }
export function usePlayerReader() { return usePlayerStore().reader; }
/** Shells intentionally cannot read progress or queue by spreading this value. */
export function usePlayerShell() {
    const state = usePlayerState(), actions = usePlayerActions();
    return useMemo(() => ({ ...state, ...actions }), [state, actions]);
}

/** Backgrounds only need these state fields; media refs are imperative reads. */
export function usePlayerBackground() {
    const store = usePlayerStore();
    const subscription = useMemo(() => createBackgroundSubscription(store), [store]);
    return useSyncExternalStore(subscription.subscribe, subscription.getSnapshot, subscription.getSnapshot);
}
