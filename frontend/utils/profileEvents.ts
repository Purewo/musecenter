import type { CollectionKey } from '../types';

export const PROFILE_CHANGED = 'profile:collections-changed';
export const SESSION_CHANGED = 'profile:session-context-changed';
export function notifyCollectionsChanged(keys: CollectionKey[]) {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PROFILE_CHANGED, { detail: { keys } }));
}
export function notifySessionChanged() {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SESSION_CHANGED));
}
