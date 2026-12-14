
import React, { useState, useEffect, useCallback } from 'react';
import { Song } from '../types';
import { fetchWebDavSongs, getConfig, saveConfig } from '../utils/webdav';

export const useLibrary = () => {
  const [songs, setSongs] = useState<Song[]>([]);
  const [isLoading, setIsLoading] = useState(false); // Default to false (lazy)
  const [error, setError] = useState<string | null>(null);
  
  // Pagination State (WebDAV fetches all at once, so we simulate single page)
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  
  // Initialize with current WebDAV config
  const [configForm, setConfigForm] = useState(getConfig());

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    setPage(1); 
    setHasMore(false);
    try {
        const songsList = await fetchWebDavSongs();
        setSongs(songsList);
    } catch (e: any) {
        console.error("Failed to load library songs", e);
        setError(e.message || "Failed to load library");
        setSongs([]);
    } finally {
        setIsLoading(false);
    }
  }, []);

  // WebDAV fetches all data at once, so loadMore is a no-op here
  const loadMore = useCallback(async () => {
      // No-op for direct WebDAV
  }, []);

  // Form handler for legacy forms
  const handleConfigSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      saveConfig(configForm); // Save the form data to persistent storage
      loadData(); // Reload with new config
  };

  // Direct update method for UI components
  const updateConfig = (newConfig: { baseUrl?: string; username?: string; password?: string }) => {
      saveConfig(newConfig);
      setConfigForm(getConfig()); // Update local state to match
      loadData(); // Auto reload
  };

  const handleResetConfig = () => {
      loadData();
  };

  const removeSong = (id: string) => {
      setSongs(prev => prev.filter(s => s.id !== id));
  };

  return {
      songs,
      isLoading,
      isLoadingMore,
      hasMore,
      loadMore,
      error,
      configForm,
      setConfigForm,
      loadData,
      handleConfigSubmit,
      updateConfig, // Exported new method
      handleResetConfig,
      removeSong // Export new method
  };
};
