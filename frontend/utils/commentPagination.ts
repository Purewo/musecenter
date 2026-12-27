import type { CommentPage } from '../webUpgradeTypes';
import { createLatestRequest } from './latestRequest';

export function createCommentPagination<T extends CommentPage>(
    load: (page: number, signal: AbortSignal) => Promise<T>, isCurrent: () => boolean,
) {
    let page = 1;
    const reader: ReturnType<typeof createLatestRequest<T>> = createLatestRequest(async signal => {
        const requestedPage = page;
        const previous = requestedPage > 1 ? reader.getSnapshot().data : null;
        const next = await load(requestedPage, signal);
        const items = new Map((previous?.list ?? []).map(item => [item.id, item]));
        for (const item of next.list) if (!items.has(item.id)) items.set(item.id, item);
        if (!previous) return { ...next, list: [...items.values()] };
        // The first page establishes the match and the total for this thread.
        return { ...previous, page: next.page, hasMore: next.hasMore, list: [...items.values()] };
    }, isCurrent);
    return {
        ...reader,
        loadMore() {
            const state = reader.getSnapshot();
            if (!isCurrent() || state.loading || state.error || !state.data?.hasMore) return;
            ++page;
            return reader.refresh();
        },
    };
}
