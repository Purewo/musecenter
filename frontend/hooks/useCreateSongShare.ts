import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { createSongShareClient, getShareClientLocation, SongShareError } from '../utils/shareClient';
import { createShareCreation } from '../utils/shareCreation';
import { accountSession } from '../utils/accountSession';
import { useAccountSession } from './useAccountSession';
import { getBackendBaseUrl, TOKEN_KEY } from '../utils/apiClient';
import type { ShareLocationOptions } from '../utils/shareUrls';

/** Mount once per open dialog. Automatically creates after the existing session
 * is verified. copy() never POSTs; retry() is the only retry action. Close/reopen
 * on account change; this mounted dialog cannot create for a replacement user. */
export function useCreateSongShare(songId: string, options: ShareLocationOptions = {}) {
    const session = useAccountSession();
    const origin = useRef(session.generation);
    const scope = useRef({ backend: getBackendBaseUrl(), token: localStorage.getItem(TOKEN_KEY) }).current;
    const sameScope = () => scope.backend === getBackendBaseUrl() && scope.token === localStorage.getItem(TOKEN_KEY);
    const initialGeneration = origin.current;
    const config = getShareClientLocation(options);
    const key = JSON.stringify(config);
    const creator = useMemo(() => createShareCreation(songId, createSongShareClient(config), Date.now,
        () => sameScope() && session.generation === initialGeneration && accountSession.isCurrent(session)), [songId, key, session, initialGeneration]);
    const state = useSyncExternalStore(creator.subscribe, creator.getSnapshot, creator.getSnapshot);
    const allowed = sameScope() && session.status === 'ready' && session.generation === initialGeneration;
    useEffect(() => allowed ? creator.activate() : undefined, [creator, allowed]);
    const changed = !sameScope() || session.generation !== initialGeneration;
    const authError = changed ? new SongShareError('authentication', '账号已变更') :
        session.status === 'not_authenticated' ? new SongShareError('authentication', '请先登录') :
        session.status === 'error' ? new SongShareError('authentication', '无法验证账号') : null;
    const visible = allowed ? (state.status === 'idle' ? { ...state, status: 'creating' as const } : state) :
        { status: authError ? 'error' as const : 'creating' as const, result: null, error: authError };
    return { ...visible,
        create: creator.create,
        copy: creator.copy,
        getReadyResult: creator.getReadyResult,
        retry: () => {
            if (!sameScope()) return Promise.resolve(null);
            if (!changed && session.status === 'error') {
                const result = accountSession.retry();
                // An explicit verification retry keeps this same account scope.
                origin.current = accountSession.getSnapshot().generation;
                return result;
            }
            return creator.retry();
        },
    };
}
