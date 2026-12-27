import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Song } from '../types';
import type { CommentSort, KugouReplyKey } from '../webUpgradeTypes';
import { accountSession } from '../utils/accountSession';
import { apiClient } from '../utils/apiClient';
import { kugouLookup } from '../utils/kugouPlayback';
import { createLatestRequest } from '../utils/latestRequest';
import { isTransferActive } from '../utils/webUpgradeWorkflows';
import { useAccountSession } from './useAccountSession';

export function useWebUpgradeQuery<T>(
    key: string | null, load: (signal: AbortSignal) => Promise<T>, pollMs = 0,
) {
    const session = useAccountSession();
    // The key includes every input used by the loader. A new key starts empty.
    const reader = useMemo(() => createLatestRequest(load, () => key !== null && accountSession.isCurrent(session)),
        [key, session]);
    const state = useSyncExternalStore(reader.subscribe, reader.getSnapshot, reader.getSnapshot);
    useEffect(() => {
        if (key === null || session.status !== 'ready') return;
        void reader.refresh();
        if (!pollMs) return reader.cancel;
        const refresh = () => {
            if (!document.hidden && !reader.getSnapshot().loading) void reader.refresh();
        };
        const timer = window.setInterval(refresh, pollMs);
        window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('focus', refresh);
            document.removeEventListener('visibilitychange', refresh);
            reader.cancel();
        };
    }, [key, session.status, reader, pollMs]);
    return { ...state, refresh: reader.refresh, cancel: reader.cancel, session };
}

export function useKugouSearch(query: string, page = 1, enabled = true, scope?: string, pageSize = 20) {
    const q = query.trim();
    const search = useWebUpgradeQuery(enabled && q ? JSON.stringify(['search', q, page, pageSize, scope]) : null,
        signal => apiClient.searchKugou(q, page, pageSize, signal));
    return { ...search, loading: search.loading || Boolean(enabled && q && search.session.status === 'ready' && !search.data && !search.error) };
}

export function useKugouComments(song: Song | null, sort: CommentSort, page = 1) {
    const track = song && kugouLookup(song);
    return useWebUpgradeQuery(track ? JSON.stringify(['comments', track, sort, page]) : null,
        signal => apiClient.getKugouComments(track!, sort, page, 20, signal));
}

export function useKugouReplies(comment: KugouReplyKey | null, page = 1) {
    return useWebUpgradeQuery(comment ? JSON.stringify(['replies', comment, page]) : null,
        signal => apiClient.getKugouReplies(comment!, page, 20, signal));
}

export function useBoundWebDavDirectories(sourceId: string | null, path = '/') {
    return useWebUpgradeQuery(sourceId ? JSON.stringify(['directory', sourceId, path]) : null,
        signal => apiClient.browseBoundWebDav(sourceId!, path, signal));
}

export function useScrapeDirectories(sourceId: string | null, enabled = true) {
    return useWebUpgradeQuery(enabled ? JSON.stringify(['scrape-directories', sourceId]) : null,
        signal => apiClient.getScrapeDirectories(sourceId ?? undefined, signal));
}

export function useScrapeProgress(enabled = true) {
    return useWebUpgradeQuery(enabled ? 'scrape-progress' : null, apiClient.getScrapeStatus, 2500);
}

export function useKugouTransferTasks(enabled = true, pollWhenIdle = true) {
    const query = useWebUpgradeQuery(enabled ? 'kugou-transfers' : null, apiClient.listKugouTransfers, pollWhenIdle ? 2500 : 0);
    const hasActive = query.data?.list.some(isTransferActive) ?? false;
    useEffect(() => {
        if (!enabled || pollWhenIdle || !hasActive || query.session.status !== 'ready') return;
        const refresh = () => {
            if (!document.hidden) void query.refresh();
        };
        const timer = window.setInterval(refresh, 2500);
        window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('focus', refresh);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [enabled, pollWhenIdle, hasActive, query.session.status, query.refresh]);
    return { ...query, hasActive };
}
