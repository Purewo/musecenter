import type { AccountIdentity } from '../types';
import { apiClient, getBackendBaseUrl, TOKEN_KEY } from './apiClient';
import { SESSION_CHANGED } from './profileEvents';

export interface SessionSnapshot {
    status: 'not_authenticated' | 'loading' | 'ready' | 'error';
    identity: AccountIdentity | null;
    generation: number;
    error: string | null;
}
export interface SessionContext { backend: string; token: string | null }
export const normalizeBackendIdentity = (backend: string, origin: string): string => {
    const url = new URL(backend, origin);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported backend URL');
    return url.origin + url.pathname.replace(/\/+$/, '');
};

// No JWT decoding or token persistence: /auth/me establishes the identity.
export function createAccountSession(
    readContext: () => SessionContext,
    verify: (signal: AbortSignal) => Promise<{ user: { id: string } }>,
) {
    let context: SessionContext | null = null;
    let snapshot: SessionSnapshot = { status: 'not_authenticated', identity: null, generation: 0, error: null };
    let controller: AbortController | null = null;
    let pending: Promise<SessionSnapshot> | null = null;
    const listeners = new Set<() => void>();
    const emit = () => listeners.forEach(fn => fn());
    const sync = () => {
        const next = readContext();
        if (!context || context.backend !== next.backend || context.token !== next.token) {
            context = next;
            controller?.abort();
            pending = null;
            snapshot = { status: next.token ? 'loading' : 'not_authenticated', identity: null, generation: snapshot.generation + 1, error: null };
            // Avoid notifying React subscribers synchronously from getSnapshot.
            queueMicrotask(emit);
        }
        return snapshot;
    };
    const ensure = async (): Promise<SessionSnapshot> => {
        sync();
        if (snapshot.status !== 'loading') return snapshot;
        if (pending) return pending;
        const generation = snapshot.generation;
        const captured = context!;
        controller = new AbortController();
        const signal = controller.signal;
        pending = verify(signal).then(data => {
            sync();
            if (generation !== snapshot.generation || signal.aborted) return snapshot;
            if (!data.user?.id || typeof data.user.id !== 'string') throw new Error('Invalid verified user identity');
            const identity = { userId: data.user.id, backendIdentity: captured.backend, key: JSON.stringify([captured.backend, data.user.id]) };
            snapshot = { status: 'ready', identity, generation, error: null };
            emit();
            return snapshot;
        }).catch(error => {
            sync();
            if (generation === snapshot.generation && !signal.aborted) {
                snapshot = { status: 'error', identity: null, generation, error: error instanceof Error ? error.message : '无法验证账号' };
                emit();
            }
            return snapshot;
        }).finally(() => { if (generation === snapshot.generation) pending = null; });
        return pending;
    };
    return {
        getSnapshot: sync,
        subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
        ensure,
        retry: () => { controller?.abort(); pending = null; context = null; sync(); return ensure(); },
        isCurrent: (value: SessionSnapshot) => { sync(); return snapshot.status === 'ready' && value.status === 'ready' && snapshot.generation === value.generation && snapshot.identity?.key === value.identity?.key; },
    };
}

export const accountSession = createAccountSession(
    () => ({
        backend: normalizeBackendIdentity(getBackendBaseUrl(), typeof location === 'undefined' ? 'http://localhost' : location.origin),
        token: localStorage.getItem(TOKEN_KEY),
    }),
    signal => apiClient.getMe(signal),
);

if (typeof window !== 'undefined') {
    const sync = () => { accountSession.getSnapshot(); void accountSession.ensure(); };
    window.addEventListener(SESSION_CHANGED, sync);
    window.addEventListener('auth:expired', sync);
    window.addEventListener('storage', sync);
    window.addEventListener('focus', sync);
}
