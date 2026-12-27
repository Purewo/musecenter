import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { SearchTarget } from '../types';
import { useAccountSession } from './useAccountSession';

type State = { tab: string; page: number; onlinePage: number };
const initial: State = { tab: 'all', page: 1, onlinePage: 1 };

function createNavigation(scope: string) {
    let state = initial;
    const scroll = new Map<string, number>();
    const listeners = new Set<() => void>();
    return {
        scope,
        getSnapshot: () => state,
        subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
        update(patch: Partial<State>) {
            state = { ...state, ...patch };
            listeners.forEach(fn => fn());
        },
        scroll,
    };
}

const views: Partial<Record<'desktop' | 'mobile', ReturnType<typeof createNavigation>>> = {};

export function useSearchResultsNavigation<T extends string>(
    view: 'desktop' | 'mobile', query: string, target: SearchTarget | null,
) {
    const session = useAccountSession();
    const scope = JSON.stringify([session.generation, query, target?.kind, target?.q,
        target?.kind === 'artist' ? target.artist : null]);
    const navigation = useMemo(() => views[view]?.scope === scope ? views[view]! : createNavigation(scope), [view, scope]);
    useLayoutEffect(() => { views[view] = navigation; }, [view, navigation]);
    const state = useSyncExternalStore(navigation.subscribe, navigation.getSnapshot);
    const scrollRef = useRef<HTMLDivElement>(null);
    const scrollKey = JSON.stringify([state.tab, state.tab === 'online' ? state.onlinePage : state.page]);
    return {
        scope,
        ...state,
        tab: state.tab as T,
        selectTab: (tab: T) => navigation.update({ tab, page: 1 }),
        setPage: (page: number) => navigation.update({ page }),
        setOnlinePage: (page: number) => navigation.update({ onlinePage: Math.max(1, page) }),
        scrollRef, scrollKey, scroll: navigation.scroll,
    };
}

export function useSearchResultsScroll(
    { scrollRef, scrollKey, scroll }: ReturnType<typeof useSearchResultsNavigation>, ready: boolean,
) {
    useLayoutEffect(() => {
        if (ready && scrollRef.current) scrollRef.current.scrollTop = scroll.get(scrollKey) ?? 0;
    }, [ready, scrollKey, scroll, scrollRef]);
    return () => {
        if (ready && scrollRef.current) {
            if (scroll.size >= 32 && !scroll.has(scrollKey)) {
                const oldest = scroll.keys().next().value;
                if (oldest !== undefined) scroll.delete(oldest);
            }
            scroll.set(scrollKey, scrollRef.current.scrollTop);
        }
    };
}
