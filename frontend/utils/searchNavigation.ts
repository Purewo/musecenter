import type { SearchTarget } from '../types';
import { getBackendBaseUrl, TOKEN_KEY } from './apiClient';
export const SEARCH_NAVIGATE = 'search:navigate';
export const searchNavigationScope = () => JSON.stringify([getBackendBaseUrl(), localStorage.getItem(TOKEN_KEY)]);
export function isSearchTarget(value: unknown): value is SearchTarget {
    if (!value || typeof value !== 'object') return false;
    const target = value as SearchTarget;
    return typeof target.q === 'string' && !!target.q.trim() && target.q.length <= 256 &&
        (target.kind === 'search' || target.kind === 'artist' && typeof target.artist === 'string' && !!target.artist.trim() && target.artist.length <= 256);
}
let current: { scope: string; target: SearchTarget } | null = null;
const listeners = new Set<() => void>();
export const searchNavigation = {
    getSnapshot: () => current?.scope === searchNavigationScope() ? current.target : null,
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    commit: (target: SearchTarget) => {
        if (!isSearchTarget(target)) throw new Error('Invalid search target');
        current = { scope: searchNavigationScope(), target: Object.freeze(target.kind === 'artist'
            ? { kind: 'artist', q: target.q, artist: target.artist } : { kind: 'search', q: target.q }) };
        listeners.forEach(fn => fn());
    },
    reset: () => { current = null; listeners.forEach(fn => fn()); },
};
export const requestSearchNavigation = (target: SearchTarget) => window.dispatchEvent(new CustomEvent(SEARCH_NAVIGATE, { detail: target }));
