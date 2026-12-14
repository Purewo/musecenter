import { useEffect, useSyncExternalStore } from 'react';
import { accountSession } from '../utils/accountSession';

export function useAccountSession() {
    const session = useSyncExternalStore(accountSession.subscribe, accountSession.getSnapshot, accountSession.getSnapshot);
    useEffect(() => { void accountSession.ensure(); }, [session.generation]);
    return session;
}
