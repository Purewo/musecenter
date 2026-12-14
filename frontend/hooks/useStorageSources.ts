
import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../utils/apiClient';
import { StorageSource } from '../types';

// Global Store for Storage Sources
let globalSources: StorageSource[] | null = null;
let subscribers: Set<(sources: StorageSource[]) => void> = new Set();
let fetchPromise: Promise<StorageSource[]> | null = null;

export const useStorageSources = () => {
    const [sources, setSources] = useState<StorageSource[]>(globalSources || []);
    const [loading, setLoading] = useState(globalSources === null);

    const refresh = useCallback(async () => {
        if (fetchPromise) return; // Prevent concurrent fetches
        
        // Only set loading if we don't have data yet to avoid UI flickering
        if (globalSources === null) setLoading(true);
        
        fetchPromise = apiClient.getStorageSources();
        
        try {
            const data = await fetchPromise;
            globalSources = data;
            subscribers.forEach(cb => cb(data));
            // Also update local state if this component is mounted
            setSources(data);
        } catch (error) {
            console.error("Failed to fetch storage sources", error);
        } finally {
            fetchPromise = null;
            setLoading(false);
        }
    }, []);

    const removeSource = useCallback((id: string) => {
        if (globalSources) {
            const newSources = globalSources.filter(s => s.id !== id);
            globalSources = newSources;
            subscribers.forEach(cb => cb(newSources));
            setSources(newSources);
        }
    }, []);

    useEffect(() => {
        const sub = (data: StorageSource[]) => {
            setSources(data);
            setLoading(false);
        };
        subscribers.add(sub);

        // Initial fetch if cache is empty
        if (globalSources === null && !fetchPromise) {
            refresh();
        }

        return () => {
            subscribers.delete(sub);
        };
    }, [refresh]);

    return {
        sources,
        loading,
        refresh,
        removeSource
    };
};
