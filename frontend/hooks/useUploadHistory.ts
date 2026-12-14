import { accountSession } from '../utils/accountSession';
import { useAccountSession } from './useAccountSession';
import { useState, useEffect, useCallback, useRef } from 'react';
import { apiClient } from '../utils/apiClient';

export interface UploadHistoryItem {
  id: string;
  kind: 'song' | 'lyrics';
  status: 'success' | 'failed';
  filename: string | null;
  fileSize: number | null;
  songId: string | null;
  sourceId: string | null;
  targetPath: string | null;
  actor: string;
  error: string | null;
  createdAt: string;
}

export function useUploadHistory() {
    const session = useAccountSession();
    const latest = useRef(0);
    const [state, setState] = useState({ generation: -1, history: [] as UploadHistoryItem[], total: 0, error: '', loading: false });
    const fetchHistory = useCallback(async (page = 1, pageSize = 50, kind?: 'song' | 'lyrics', status?: 'success' | 'failed') => {
        const auth = accountSession.getSnapshot();
        if (auth.status !== 'ready') return;
        const request = ++latest.current;
        const current = () => request === latest.current && accountSession.isCurrent(auth);
        setState(prev => ({ ...prev, loading: true, error: '' }));
        try {
            const data = await apiClient.getUploadHistory(page, pageSize, kind, status);
            if (current()) setState({ generation: auth.generation, history: data.items || [], total: data.total || 0, loading: false, error: '' });
        } catch (error) {
            if (current()) setState(prev => ({ ...prev, loading: false, error: '历史记录刷新失败，请重试；已确认的上传结果保留' }));
        }
    }, []);
    useEffect(() => {
        ++latest.current;
        setState({ generation: session.generation, history: [], total: 0, loading: false, error: '' });
        void fetchHistory();
        return () => { ++latest.current; };
    }, [session.generation, session.status, fetchHistory]);
    const visible = session.status === 'ready' && state.generation === session.generation;
    return { history: visible ? state.history : [], total: visible ? state.total : 0, loading: visible && state.loading, error: visible ? state.error : '', fetchHistory };
}
