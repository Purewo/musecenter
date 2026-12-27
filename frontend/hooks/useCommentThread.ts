import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { Song } from '../types';
import type { CommentPage, CommentSort, KugouComment, KugouReplyKey } from '../webUpgradeTypes';
import { accountSession } from '../utils/accountSession';
import { apiClient } from '../utils/apiClient';
import { createCommentPagination } from '../utils/commentPagination';
import { kugouLookup, kugouReplyKey } from '../utils/kugouPlayback';
import { useAccountSession } from './useAccountSession';

function useCommentPages<T extends CommentPage>(
    key: string | null, load: (page: number, signal: AbortSignal) => Promise<T>,
) {
    const session = useAccountSession();
    const pages = useMemo(() => createCommentPagination(load,
        () => key !== null && accountSession.isCurrent(session)), [key, session]);
    const value = useSyncExternalStore(pages.subscribe, pages.getSnapshot, pages.getSnapshot);
    useEffect(() => {
        if (key === null || session.status !== 'ready') return;
        void pages.refresh();
        return pages.cancel;
    }, [pages, key, session.status]);
    return { ...value, loading: value.loading || Boolean(key !== null && !value.data && !value.error && session.status === 'ready'),
        error: value.error ? String(value.error instanceof Error ? value.error.message : value.error) : null,
        refresh: pages.refresh, loadMore: pages.loadMore };
}

export function useCommentThread(song: Song | null, sort: CommentSort, open: boolean) {
    const session = useAccountSession();
    const track = open && song ? kugouLookup(song) : null;
    const scope = track ? JSON.stringify([session.generation, song?.id, track, sort]) : null;
    const comments = useCommentPages(scope,
        (page, signal) => apiClient.getKugouComments(track!, sort, page, 20, signal));
    const [selection, setSelection] = useState<{ scope: string; comment: KugouComment; key: KugouReplyKey } | null>(null);
    const selected = scope !== null && selection?.scope === scope ? selection : null;
    const replyKey = selected?.key;
    const replies = useCommentPages(replyKey ? JSON.stringify([scope, replyKey]) : null,
        (page, signal) => apiClient.getKugouReplies(replyKey!, page, 20, signal));
    useEffect(() => setSelection(null), [scope]);
    return {
        scope, comments, replies, selectedComment: selected?.comment ?? null,
        openReplies(comment: KugouComment) {
            if (scope === null) return;
            const key = kugouReplyKey(comment, comments.data?.matched?.albumAudioId);
            if (key) setSelection({ scope, comment, key });
        },
        closeReplies: () => setSelection(null),
    };
}
