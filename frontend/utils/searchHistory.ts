import { apiClient, getBackendBaseUrl, TOKEN_KEY } from './apiClient';
import { accountSession } from './accountSession';
import { SESSION_CHANGED } from './profileEvents';

export interface SearchHistoryData { list: string[] }
export interface SearchHistorySnapshot {
    list: readonly string[];
    status: 'idle' | 'loading' | 'ready' | 'error' | 'not_authenticated';
    error: string | null;
}
export function parseSearchHistory(data: unknown): SearchHistoryData {
    const list = (data as SearchHistoryData | null)?.list;
    if (!Array.isArray(list) || list.length > 20 || new Set(list).size !== list.length ||
        list.some(q => typeof q !== 'string' || !q.trim() || q !== q.trim() || [...q].length > 200)) {
        throw new Error('Invalid search history response');
    }
    return { list: [...list] };
}

// All operations within one session run in submission order. A refresh cannot
// overtake a pending write, and a queued write cannot inherit a new login token.
export function createSearchHistory(
    readScope: () => string | null,
    api: {
        get: (signal: AbortSignal) => Promise<SearchHistoryData>;
        submit: (keyword: string, signal: AbortSignal) => Promise<SearchHistoryData>;
        clear: (signal: AbortSignal) => Promise<SearchHistoryData>;
    },
) {
    let scope = readScope();
    let generation = 0;
    let queue: Promise<unknown> = Promise.resolve();
    let controller: AbortController | null = null;
    const listeners = new Set<() => void>();
    let state: SearchHistorySnapshot = { list: [], status: scope ? 'idle' : 'not_authenticated', error: null };
    const emit = () => listeners.forEach(fn => fn());
    const sync = () => {
        const next = readScope();
        if (next !== scope) {
            scope = next; generation++; controller?.abort(); controller = null;
            queue = Promise.resolve();
            state = { list: [], status: scope ? 'idle' : 'not_authenticated', error: null };
            queueMicrotask(emit);
        }
        return state;
    };
    const run = (operation: (signal: AbortSignal) => Promise<SearchHistoryData>) => {
        sync();
        if (!scope) return Promise.resolve(false);
        const captured = generation;
        const current = () => { sync(); return captured === generation; };
        const result = queue.then(async () => {
            if (!current()) return false;
            const request = new AbortController(); controller = request;
            state = { ...state, status: 'loading', error: null }; emit();
            try {
                const data = parseSearchHistory(await operation(request.signal));
                if (!current()) return false;
                state = { list: data.list, status: 'ready', error: null }; emit();
                return true;
            } catch (error) {
                if (current()) {
                    state = { ...state, status: 'error', error: error instanceof Error ? error.message : '搜索历史操作失败' }; emit();
                }
                return false;
            } finally { if (controller === request) controller = null; }
        });
        queue = result;
        return result;
    };
    return {
        getSnapshot: sync,
        subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
        refresh: () => run(api.get),
        submit: (query: string) => {
            const keyword = query.trim();
            if (!keyword) return Promise.resolve(false);
            if ([...keyword].length > 200) {
                sync(); state = { ...state, status: 'error', error: '搜索词最多 200 个字符' }; emit();
                return Promise.resolve(false);
            }
            return run(signal => api.submit(keyword, signal));
        },
        clear: () => run(api.clear),
    };
}

export const searchHistory = createSearchHistory(
    () => localStorage.getItem(TOKEN_KEY)
        ? JSON.stringify([accountSession.getSnapshot().generation, getBackendBaseUrl(), localStorage.getItem(TOKEN_KEY)]) : null,
    {
        get: signal => apiClient.getSearchHistory(signal),
        submit: (keyword, signal) => apiClient.submitSearchHistory(keyword, signal),
        clear: signal => apiClient.clearSearchHistory(signal),
    },
);
if (typeof window !== 'undefined') {
    const sync = () => { searchHistory.getSnapshot(); };
    window.addEventListener(SESSION_CHANGED, sync);
    window.addEventListener('auth:expired', sync);
    window.addEventListener('storage', sync);
}
