export interface RequestState<T> {
    data: T | null;
    loading: boolean;
    error: unknown;
}

/** An aborted or superseded read cannot replace a result, even if its transport ignores abort. */
export function createLatestRequest<T>(load: (signal: AbortSignal) => Promise<T>, isCurrent: () => boolean) {
    let pending: AbortController | undefined;
    let state: RequestState<T> = { data: null, loading: false, error: null };
    const listeners = new Set<() => void>();
    const emit = (next: RequestState<T>) => {
        state = next;
        listeners.forEach(listener => listener());
    };
    return {
        getSnapshot: () => state,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        cancel() {
            pending?.abort();
            pending = undefined;
            if (state.loading) emit({ ...state, loading: false });
        },
        async refresh() {
            if (!isCurrent()) return;
            pending?.abort();
            const controller = new AbortController();
            pending = controller;
            const current = () => pending === controller && !controller.signal.aborted && isCurrent();
            emit({ ...state, loading: true, error: null });
            try {
                const data = await load(controller.signal);
                if (current()) emit({ data, loading: false, error: null });
            } catch (error) {
                if (current()) emit({ ...state, loading: false, error });
            } finally {
                if (pending === controller) pending = undefined;
            }
        },
    };
}
