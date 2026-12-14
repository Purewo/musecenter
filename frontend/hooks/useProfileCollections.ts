import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountCollectionSummary, CollectionKey, CollectionState } from '../types';
import type { usePlaylists } from './usePlaylists';
import type { useFavorites } from './useFavorites';
import type { useHistory } from './useHistory';
import type { useDownloads } from './useDownloads';
import { useAccountSession } from './useAccountSession';
import { accountSession } from '../utils/accountSession';
import { apiClient } from '../utils/apiClient';
import { PROFILE_CHANGED } from '../utils/profileEvents';
import { collectionState, profileCollectionEntry, validateCollectionSummary } from '../utils/profileCollections';

interface Managers {
    playlists: ReturnType<typeof usePlaylists>;
    favorites: ReturnType<typeof useFavorites>;
    history: ReturnType<typeof useHistory>;
    downloads: ReturnType<typeof useDownloads>;
}

// Consume the managers already owned by InnerApp; never instantiate another playlist source.
export function useProfileCollections(managers: Managers) {
    const session = useAccountSession();
    const [summary, setSummary] = useState<{ generation: number; status: 'loading' | 'ready' | 'error'; data?: AccountCollectionSummary; error: string | null }>({ generation: -1, status: 'loading', error: null });
    const request = useRef(0);
    const controller = useRef<AbortController | null>(null);
    const loadSummary = useCallback(async () => {
        const auth = await accountSession.ensure();
        if (auth.status !== 'ready') return;
        controller.current?.abort(); controller.current = new AbortController();
        const signal = controller.current.signal, sequence = ++request.current;
        setSummary({ generation: auth.generation, status: 'loading', error: null });
        try {
            const data = validateCollectionSummary(await apiClient.getCollectionSummary(signal), auth.identity!.userId);
            if (accountSession.isCurrent(auth) && !signal.aborted && request.current === sequence) setSummary({ generation: auth.generation, status: 'ready', data, error: null });
        } catch (error) {
            if (accountSession.isCurrent(auth) && !signal.aborted && request.current === sequence) setSummary({ generation: auth.generation, status: 'error', error: error instanceof Error ? error.message : '无法读取统计' });
        }
    }, []);
    useEffect(() => {
        if (session.status === 'ready') void loadSummary();
        return () => { request.current++; controller.current?.abort(); };
    }, [session.generation, session.status, loadSummary]);
    useEffect(() => {
        const changed = (event: Event) => {
            if ((event as CustomEvent).detail?.keys?.some((key: string) => key !== 'downloads')) void loadSummary();
        };
        window.addEventListener(PROFILE_CHANGED, changed);
        return () => window.removeEventListener(PROFILE_CHANGED, changed);
    }, [loadSummary]);
    const metric = (source: { status: string; total: number | null; error?: unknown }): CollectionState => {
        if (session.status !== 'ready') return collectionState(session.status, null, session.error);
        if (summary.generation !== session.generation || summary.status === 'loading') return collectionState('loading', null);
        if (summary.status === 'error') return collectionState('error', null, summary.error);
        return collectionState(source.status as CollectionState['status'], source.total, source.error instanceof Error ? source.error.message : typeof source.error === 'string' ? source.error : null);
    };
    const cloud: CollectionState = session.status !== 'ready' ? collectionState(session.status, null, session.error) :
        summary.generation !== session.generation || summary.status === 'loading' ? collectionState('loading', null) :
        summary.status === 'error' ? collectionState('error', null, summary.error) :
        collectionState('unavailable', null, null, summary.data!.collections.cloud.reason);
    const local = managers.downloads.confirmedDownloads;
    const collections: Record<CollectionKey, CollectionState> = {
        favorites: metric(managers.favorites), playlists: metric(managers.playlists), history: metric(managers.history),
        downloads: collectionState(local.status, local.count, local.error, local.reason), cloud,
    };
    const refresh = () => Promise.all([
        loadSummary(), managers.favorites.refresh(), managers.history.refresh(),
        managers.playlists.loadPlaylists(), Promise.resolve(managers.downloads.refresh()),
    ]);
    return {
        session, collections, summary: summary.generation === session.generation ? summary.data : undefined,
        refresh, retryIdentity: accountSession.retry,
        entry: profileCollectionEntry,
        // UI opens its existing route, consumes these same managers and preserves their states.
        lists: { favorites: managers.favorites, playlists: managers.playlists, history: managers.history, downloads: local },
    };
}
