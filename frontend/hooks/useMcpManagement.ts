import { useEffect, useSyncExternalStore } from 'react';
import { mcpManagement } from '../utils/mcpManagement';
import { SESSION_CHANGED } from '../utils/profileEvents';

// Both settings surfaces share this store. Pass the actual panel visibility.
export function useMcpManagement(isOpen: boolean) {
    const state = useSyncExternalStore(mcpManagement.subscribe, mcpManagement.getSnapshot, mcpManagement.getSnapshot);
    useEffect(() => {
        if (!isOpen) return;
        const refresh = () => { void mcpManagement.refresh(); };
        const hidden = () => { if (document.visibilityState !== 'visible') mcpManagement.dismissSecret(); };
        refresh();
        window.addEventListener(SESSION_CHANGED, refresh);
        window.addEventListener('storage', refresh);
        document.addEventListener('visibilitychange', hidden);
        return () => {
            mcpManagement.dismissSecret();
            window.removeEventListener(SESSION_CHANGED, refresh);
            window.removeEventListener('storage', refresh);
            document.removeEventListener('visibilitychange', hidden);
        };
    }, [isOpen]);
    return { ...state, refresh: mcpManagement.refresh, create: mcpManagement.create, revoke: mcpManagement.revoke, loadAudits: mcpManagement.loadAudits, dismissSecret: mcpManagement.dismissSecret };
}
