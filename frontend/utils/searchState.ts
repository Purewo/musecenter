/** Debounced requests with no client sorting, synthetic fallback or result cache. */
export function createSearchState<T>(read: (query: string, page: number, signal: AbortSignal) => Promise<T>, scope: () => string, delay = 300) {
    let state: { status: 'idle'|'loading'|'ready'|'error'; data: T|null; error: string|null; query: string; page: number } = { status: 'idle', data: null, error: null, query: '', page: 1 };
    let sequence = 0, composing = false, controller: AbortController|undefined, timer: ReturnType<typeof setTimeout>|undefined;
    const listeners = new Set<()=>void>();
    const emit = (patch: Partial<typeof state>) => { state = { ...state, ...patch }; listeners.forEach(fn=>fn()); };
    const cancel = () => { ++sequence; controller?.abort(); clearTimeout(timer); };
    const run = (query: string, page = 1) => {
        cancel(); emit({ query, page, data: null, error: null, status: 'idle' });
        if (composing || !query.trim()) return;
        const current = sequence, context = scope(); controller = new AbortController(); const signal = controller.signal;
        emit({ status: 'loading' });
        timer = setTimeout(async () => {
            try { const data = await read(query, page, signal); if (current === sequence && context === scope() && !signal.aborted) emit({ data, status: 'ready' }); }
            catch (error) { if (current === sequence && context === scope() && !signal.aborted) emit({ status: 'error', error: error instanceof Error ? error.message : '搜索失败' }); }
        }, delay);
    };
    return { getSnapshot: ()=>state, subscribe: (fn:()=>void)=>{ listeners.add(fn); return ()=>{listeners.delete(fn);}; },
        query: run, compositionStart: ()=>{ composing = true; cancel(); emit({ data: null, status: 'idle', error: null }); },
        compositionEnd: (value: string)=>{ composing = false; run(value); },
        refresh: ()=>run(state.query, state.page), reset: ()=>{ cancel(); emit({ query:'', page:1, data:null, error:null, status:'idle' }); },
        dispose: cancel };
}
