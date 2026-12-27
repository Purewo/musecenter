import { useAccountSession } from './useAccountSession';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { createRankedSearchState, searchAccountScope } from '../utils/rankedSearch';
import { SESSION_CHANGED } from '../utils/profileEvents';
import { searchNavigation, requestSearchNavigation } from '../utils/searchNavigation';
import { suggestionTarget } from '../utils/searchSuggestions';
import type { SearchSuggestion, SearchSuggestions } from '../types';
export const SEARCH_RANKING_CHANGED = 'search:ranking-changed';
export { searchAccountScope } from '../utils/rankedSearch';
export function useRankedSearch(kind: 'suggest'|'complete', pageSize?: number) {
    const session = useAccountSession();
    const target = useSyncExternalStore(searchNavigation.subscribe, searchNavigation.getSnapshot, () => null);
    const artist = kind === 'complete' && target?.kind === 'artist' ? target.artist : undefined;
    const store = useMemo(()=>createRankedSearchState(kind,pageSize,target), [kind,pageSize,artist,target?.q,session.generation]);
    const state = useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
    useEffect(()=>{
        let context = searchAccountScope();
        const reset = ()=>{ const next=searchAccountScope(); if(next!==context) {context=next;searchNavigation.reset();store.reset();} };
        const refresh = ()=>{ reset(); store.refresh(); };
        window.addEventListener(SESSION_CHANGED,reset);window.addEventListener('storage',reset);window.addEventListener('auth:expired',reset);window.addEventListener('focus',reset);
        window.addEventListener(SEARCH_RANKING_CHANGED,refresh);
        return ()=>{ store.dispose(); window.removeEventListener(SESSION_CHANGED,reset);window.removeEventListener('storage',reset);window.removeEventListener('auth:expired',reset);window.removeEventListener('focus',reset);window.removeEventListener(SEARCH_RANKING_CHANGED,refresh); };
    },[store]);
    return { ...state, resultQuery: state.query, target, artist, suggestions: (kind === 'suggest' ? (state.data as SearchSuggestions|null)?.suggestions : undefined) ?? [],
        selectSuggestion: (item: SearchSuggestion) => requestSearchNavigation(suggestionTarget(item)),
        submitText: (q: string) => requestSearchNavigation({ kind: 'search', q }),
        query:store.query, compositionStart:store.compositionStart, compositionEnd:store.compositionEnd, refresh:store.refresh };
}
