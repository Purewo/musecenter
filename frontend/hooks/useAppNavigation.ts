import { useState, useEffect, useRef } from 'react';
import { View, type CloudSourceType, type SearchTarget } from '../types';
import { searchNavigation, SEARCH_NAVIGATE, isSearchTarget } from '../utils/searchNavigation';
import { searchHistory } from '../utils/searchHistory';
interface NavigationServices { invalidateCollection: () => void; setActiveAlbum: (value: null) => void; history: { refresh: () => unknown }; playlists: { fetchPlaylistDetails: (id: string) => unknown }; }
export function useAppNavigation() {
  const [currentView, setCurrentView] = useState<View>(View.HOME);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);

  
  const [searchQuery, setSearchQuery] = useState('');
  const [committedSearchQuery, setCommittedSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isImmersive, setIsImmersive] = useState(false);
  const [activeCloudSource, setActiveCloudSource] = useState<CloudSourceType>(null);

  const searchHandler = useRef<(term?: string, target?: SearchTarget) => void>(() => {});
  useEffect(() => {
    const navigate = (event: Event) => { const target: unknown = (event as CustomEvent).detail; if (isSearchTarget(target)) searchHandler.current(target.q, target); };
    window.addEventListener(SEARCH_NAVIGATE, navigate);
    return () => window.removeEventListener(SEARCH_NAVIGATE, navigate);
  }, []);
  const bind = ({ invalidateCollection, setActiveAlbum, history, playlists }: NavigationServices) => {
  const handleNavigate = (view: View) => { invalidateCollection();
      if (view === View.RECENTLY_PLAYED) {
          history.refresh();
      }
      setCurrentView(view);
      setSearchQuery('');
      setCommittedSearchQuery('');
      if (view !== View.PLAYLIST_DETAIL) {
          setActivePlaylistId(null);
          setActiveAlbum(null);
      }
      setIsFullScreen(false);
      setIsImmersive(false);
  };

  const handlePlaylistNavigate = (id: string) => { invalidateCollection();
      setActivePlaylistId(id);
      setActiveAlbum(null);
      setCurrentView(View.PLAYLIST_DETAIL);
      setSearchQuery('');
      setCommittedSearchQuery('');
      setIsFullScreen(false);
      setIsImmersive(false);
      playlists.fetchPlaylistDetails(id);
  };


  const handleSearch = (term?: string, target?: SearchTarget) => { invalidateCollection();
      const q = term ?? searchQuery;
      if (q.trim()) {
          searchNavigation.commit(target ?? { kind: 'search', q });
          void searchHistory.submit(q);
          setSearchQuery(q);
          setCommittedSearchQuery(q);
          setCurrentView(View.SEARCH_RESULT);
          setIsSearchOpen(false);
          setIsFullScreen(false);
          setIsImmersive(false);
      }
  };


    searchHandler.current = handleSearch;
    return { handleNavigate, handlePlaylistNavigate, handleSearch };
  };
  return { currentView, setCurrentView, activePlaylistId, setActivePlaylistId, searchQuery, setSearchQuery, committedSearchQuery, setCommittedSearchQuery, isSearchOpen, setIsSearchOpen, isProfileOpen, setIsProfileOpen, isQueueOpen, setIsQueueOpen, isFullScreen, setIsFullScreen, isImmersive, setIsImmersive, activeCloudSource, setActiveCloudSource, bind };
}
