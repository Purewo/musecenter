import { useState, useEffect, useCallback } from 'react';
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
    const [history, setHistory] = useState<UploadHistoryItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [total, setTotal] = useState(0);

    const fetchHistory = useCallback(async (page = 1, pageSize = 50, kind?: 'song' | 'lyrics', status?: 'success' | 'failed') => {
        setLoading(true);
        try {
            const data = await apiClient.getUploadHistory(page, pageSize, kind, status);
            setHistory(data.items || []);
            setTotal(data.total || 0);
        } catch (err) {
            console.error('Failed to fetch upload history', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchHistory();
    }, [fetchHistory]);

    return { history, loading, total, fetchHistory };
}
