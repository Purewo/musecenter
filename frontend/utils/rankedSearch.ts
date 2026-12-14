import type { SearchPage, SearchSuggestions, SearchTarget } from '../types';
import { apiClient, getBackendBaseUrl, TOKEN_KEY } from './apiClient';
import { createSearchState } from './searchState';

export const searchAccountScope = () => JSON.stringify([getBackendBaseUrl(), localStorage.getItem(TOKEN_KEY)]);

/** Server owns ranking and credit membership; this only carries an explicit navigation filter. */
export function createRankedSearchState(kind: 'suggest' | 'complete', pageSize?: number, target?: SearchTarget | null) {
    return createSearchState<SearchPage | SearchSuggestions>((q, page, signal) => kind === 'suggest'
        ? apiClient.getSearchSuggestions(q, signal)
        : apiClient.search(q, page, pageSize, signal, target?.kind === 'artist' && target.q === q ? target.artist : undefined),
    searchAccountScope, kind === 'suggest' ? 300 : 0);
}
