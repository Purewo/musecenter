import { useEffect, useMemo, useState } from 'react';
import { downloadLedger } from '../utils/downloadLedger';
import { PROFILE_CHANGED } from '../utils/profileEvents';
import { useAccountSession } from './useAccountSession';
import type { DownloadLedgerState } from '../utils/downloadLedger';
import { accountSession } from '../utils/accountSession';

export function useConfirmedDownloads() {
    const session = useAccountSession();
    const [version, setVersion] = useState(0);
    const [writeError, setWriteError] = useState<{ generation: number; message: string } | null>(null);
    const refresh = () => { setWriteError(null); setVersion(value => value + 1); };
    useEffect(() => {
        const changed = (event: Event) => {
            if (event.type === 'storage' || (event as CustomEvent).detail?.keys?.includes('downloads')) refresh();
        };
        window.addEventListener(PROFILE_CHANGED, changed); window.addEventListener('storage', changed);
        return () => { window.removeEventListener(PROFILE_CHANGED, changed); window.removeEventListener('storage', changed); };
    }, []);
    const state: DownloadLedgerState = useMemo(() => {
        if (session.status !== 'ready') return { status: session.status, records: [], count: null, reason: null, error: session.error };
        if (writeError?.generation === session.generation) return { status: 'error', records: [], count: null, reason: 'DOWNLOAD_LEDGER_WRITE_FAILED', error: writeError.message };
        return downloadLedger.read(session.identity!);
    }, [session, version, writeError]);
    const mutate = (action: (identity: NonNullable<typeof session.identity>) => void): boolean => {
        if (!accountSession.isCurrent(session)) return false;
        try { action(session.identity!); refresh(); return true; }
        catch (error) { setWriteError({ generation: session.generation, message: error instanceof Error ? error.message : '下载记录写入失败' }); return false; }
    };
    return { ...state, refresh, reportError: (message: string) => setWriteError({ generation: session.generation, message }), remove: (id: string) => mutate(identity => downloadLedger.remove(identity, id)), clear: () => mutate(identity => downloadLedger.clear(identity)) };
}
