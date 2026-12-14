import { SongShareError, toSongShareError } from './shareClient';
import type { SongShareClient } from './shareClient';
export type CreatedShareResult = Awaited<ReturnType<SongShareClient['create']>>;
export interface ShareCreationState {
    status: 'idle' | 'creating' | 'ready' | 'error';
    result: CreatedShareResult | null;
    error: SongShareError | null;
}

/** One dialog lifetime. Activate on open; copy reads ready data, retry is explicit.
 * No cross-dialog/token cache. A cancelled request may already have committed on
 * the server; discarding its response cannot revoke that grant or renew its TTL. */
export function createShareCreation(songId: string, client: SongShareClient, now = Date.now, isCurrent = () => true) {
    let state: ShareCreationState = { status: 'idle', result: null, error: null };
    let pending: Promise<CreatedShareResult | null> | null = null;
    let abort: AbortController | undefined;
    let generation = 0, leases = 0;
    let managed = false;
    const listeners = new Set<() => void>();
    const update = (next: ShareCreationState) => { state = next; listeners.forEach(listener => listener()); };
    const current = () => isCurrent() && (!managed || leases > 0);
    const cancel = () => {
        ++generation; abort?.abort(); pending = null;
        update({ status: 'idle', result: null, error: null });
    };
    const getReadyResult = () => {
        if (!current() || state.status !== 'ready' || !state.result) return null;
        if (now() >= state.result.data.expiresAt * 1000) {
            update({ status: 'error', result: null, error: new SongShareError('expired', '分享已失效', 410, 41000) });
            return null;
        }
        return state.result;
    };
    const create = (): Promise<CreatedShareResult | null> => {
        if (!current()) return Promise.resolve(null);
        if (pending) return pending;
        if (state.status === 'ready') return Promise.resolve(getReadyResult());
        if (state.status === 'error') return Promise.resolve(null);
        const sequence = ++generation;
        abort = new AbortController();
        const signal = abort.signal;
        // Install a single promise before notifying subscribers/client re-entry.
        pending = Promise.resolve().then(async () => {
            if (!current() || sequence !== generation || signal.aborted) return null;
            try {
                const result = await client.create(songId, signal);
                if (!current() || sequence !== generation || signal.aborted) return null;
                if (now() >= result.data.expiresAt * 1000) throw new SongShareError('expired', '分享已失效', 410, 41000);
                update({ status: 'ready', result, error: null });
                return result;
            } catch (error) {
                if (current() && sequence === generation && !signal.aborted) update({ status: 'error', result: null, error: toSongShareError(error) });
                return null;
            } finally { if (sequence === generation) pending = null; }
        });
        update({ status: 'creating', result: null, error: null });
        return pending;
    };
    return {
        getSnapshot: () => state,
        subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        create, // Compatibility: ensure idle dialog, never retry from copy/render.
        getReadyResult,
        copy: async (write: (url: string) => Promise<void>): Promise<'copied' | 'copy_failed' | 'unchanged'> => {
            const result = getReadyResult(), sequence = generation;
            if (!result) return 'unchanged';
            try { await write(result.url); return current() && sequence === generation ? 'copied' : 'unchanged'; }
            catch { return current() && sequence === generation ? 'copy_failed' : 'unchanged'; }
        },
        retry: () => {
            if (!current() || state.status !== 'error' || state.error?.terminal) return Promise.resolve(null);
            update({ status: 'idle', result: null, error: null });
            return create();
        },
        activate: () => {
            managed = true; ++leases; void create();
            let released = false;
            return () => {
                if (released) return;
                released = true; --leases;
                // Suppress late writes immediately, abort after a same-turn
                // StrictMode reattach. Real close still aborts its request.
                queueMicrotask(() => { if (!leases) cancel(); });
            };
        },
        cancel,
    };
}
