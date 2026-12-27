import { TransferActivityContext } from './contexts/TransferActivityContext';
import { getTransferActivity } from './utils/transferActivity';
import { SettingsNavigationContext } from './contexts/SettingsNavigationContext';
import { getPlaybackTransportMode } from './utils/playbackTransportPreference';
import { ManualLyricsProvider } from './contexts/ManualLyricsContext';
import { accountSession } from './utils/accountSession';
import { playbackContext, toggleFavoriteForPlayback } from './utils/playbackInteractions';
import { useAppNavigation } from './hooks/useAppNavigation';
import { useCollectionDetail } from './hooks/useCollectionDetail';
import { useAppOverlays } from './hooks/useAppOverlays';
import { AppOverlays } from './components/app/AppOverlays';
import { useSongMetadataUpdates } from './hooks/useSongMetadataUpdates';
import { songMetadataUpdates } from './utils/songMetadataUpdates';
import { useProfileCollections } from './hooks/useProfileCollections';
import type { CollectionKey } from './types';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, Song } from './types';

// Contexts
import { ToastProvider, useToast } from './contexts/ToastContext';
import { WebUpgradeProvider, useKugouStatus } from './contexts/WebUpgradeContext';
import { usePlayerShell, usePlayerReader } from './hooks/usePlayerSubscriptions';
import { PlayerProvider } from './contexts/PlayerContext';

// Components
import { MainLayout } from './components/layout/MainLayout';
import { MobileLayout } from './components/mobile/MobileLayout'; // Import Mobile Layout
import { CreatePlaylistModal } from './components/CreatePlaylistModal';
import { PlaylistEditModal } from './components/PlaylistEditModal';

// Hooks
import { usePlaylists } from './hooks/usePlaylists';
import { useFavorites } from './hooks/useFavorites';
import { useHistory } from './hooks/useHistory';
import { useLibrary } from './hooks/useLibrary';
import { useDownloads } from './hooks/useDownloads';
import { useUploads } from './hooks/useUploads';
import { useSongSort } from './hooks/useSongSort';
import { useFilteredSongs } from './hooks/useFilteredSongs';
import { usePlaylistOperations } from './hooks/usePlaylistOperations';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useAlbums } from './hooks/useAlbums'; // Import useAlbums
import { useKugouTransferTasks } from './hooks/useWebUpgradeQueries';
import { apiClient, mapApiSongToSong, TOKEN_KEY } from './utils/apiClient';
import { AuthPage } from './components/AuthPage';

// --- Inner App (Logic) ---
const InnerApp: React.FC = () => {
  // Mobile Detection - Synchronous initialization to prevent flash
  const [isMobile, setIsMobile] = useState(() => {
      if (typeof window !== 'undefined') {
          return window.innerWidth < 768;
      }
      return false;
  });

  useEffect(() => {
      const checkMobile = () => setIsMobile(window.innerWidth < 768);
      // No need to call checkMobile() immediately as useState initialized it, 
      // but keeping event listener for resize is good.
      window.addEventListener('resize', checkMobile);
      return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // UI State
  const navigation = useAppNavigation();
  const { currentView, setCurrentView, activePlaylistId, setActivePlaylistId, searchQuery, setSearchQuery, committedSearchQuery, setCommittedSearchQuery, isSearchOpen, setIsSearchOpen, isProfileOpen, setIsProfileOpen, isQueueOpen, setIsQueueOpen, isFullScreen, setIsFullScreen, isImmersive, setIsImmersive, activeCloudSource, setActiveCloudSource } = navigation;
  const [freshSongs, setFreshSongs] = useState<Song[]>([]);
  const [freshLoading, setFreshLoading] = useState(true); // New Loading State

  // Hooks
  const { showToast } = useToast();
  const player = usePlayerShell();
  const playerReader = usePlayerReader(); // From Context
  useEffect(() => {
      const status = player.bufferState;
      if (status.phase === 'paused') return;
      // Routine buffer modes are silent; surface failures and required action.
      if (status.phase === 'failed' && status.message) {
          showToast(status.message + (player.currentSong?.source === 'backend' && player.accompaniment.mode === 'original' && getPlaybackTransportMode() === 'redirect' ? '；可在设置中开启中转播放模式后重试' : ''), 'error');
      } else if (status.autoplayBlocked) {
          showToast('浏览器阻止了自动播放，请点击播放继续', 'warning');
      }
  }, [player.bufferState.message, player.bufferState.phase, player.bufferState.autoplayBlocked, player.currentSong?.source, player.accompaniment.mode, showToast]);
  const playlists = usePlaylists();
  const favorites = useFavorites();
  const history = useHistory();
  const webDavLibrary = useLibrary();
  const downloads = useDownloads();
  const uploads = useUploads();
  const kugouStatus = useKugouStatus(true);
  const canCloudTransfer = kugouStatus.data?.capabilities.canTransfer === true;
  const kugouTransfers = useKugouTransferTasks(canCloudTransfer, false);
  useEffect(() => {
      if (!canCloudTransfer) return;
      const onEnqueued = () => { void kugouTransfers.refresh(); };
      window.addEventListener('kugou-transfer:enqueued', onEnqueued);
      return () => window.removeEventListener('kugou-transfer:enqueued', onEnqueued);
  }, [canCloudTransfer, kugouTransfers.refresh]);
  const transferActivity = useMemo(
      () => getTransferActivity(downloads.downloadQueue, uploads.uploadQueue, kugouTransfers.data?.list ?? []),
      [downloads.downloadQueue, uploads.uploadQueue, kugouTransfers.data?.list],
  );
  const profileData = useProfileCollections({ playlists, favorites, history, downloads });
  const overlays = useAppOverlays(profileData.session.generation);
  const { setContextMenu } = overlays;
  const albums = useAlbums();
  const { activeAlbum, setActiveAlbum, invalidate: invalidateCollection, handleAlbumNavigate } = useCollectionDetail({ albums, showToast,
      onStart: () => { setActivePlaylistId(null); setSearchQuery(''); setCommittedSearchQuery(''); setIsFullScreen(false); setIsImmersive(false); },
      onLoaded: () => setCurrentView(View.PLAYLIST_DETAIL),
  });
  const { handleNavigate, handlePlaylistNavigate, handleSearch } = navigation.bind({ invalidateCollection, setActiveAlbum, history, playlists });
  const [downloadEntry, setDownloadEntry] = useState({ tab: 'downloading' as 'downloading' | 'downloaded', sequence: 0 });
  const [visibleGeneration, setVisibleGeneration] = useState(profileData.session.generation);
  useEffect(() => {
      invalidateCollection();
      setIsProfileOpen(false); setActivePlaylistId(null); setActiveAlbum(null);
      closeModals(); setCurrentView(View.HOME); setVisibleGeneration(profileData.session.generation);
  }, [profileData.session.generation]);
  const onProfileCollection = (key: CollectionKey) => { invalidateCollection();
      const destination = profileData.entry(key);
      if (key === 'downloads') setDownloadEntry(value => ({ tab: 'downloaded', sequence: value.sequence + 1 }));
      setActiveAlbum(null); setActivePlaylistId(null); setIsProfileOpen(false);
      setSearchQuery(''); setCommittedSearchQuery(''); setCurrentView(destination.view);
  };
  useSongMetadataUpdates(event => {
      if (event.kind === 'reset') { setFreshSongs([]); return; }
      setFreshSongs(previous => previous.map(songMetadataUpdates.reconcile));
  });

  const favoriteSet = useMemo(() => {
      const set = new Set<string>(favorites.songs.map(s => s.song_id ? s.song_id.toString() : s.id));
      favorites.songs.forEach(s => { if (s.url) set.add(s.url); });
      return set;
  }, [favorites.songs]);

  const { 
    playlistModalState, deletePlaylistState, openCreateModal, openEditModal, openDeleteModal, closeModals, 
    handlePlaylistModalSubmit, executeDeletePlaylist 
  } = usePlaylistOperations(playlists, showToast, (id) => {
      invalidateCollection();
      setActivePlaylistId(id);
      setCurrentView(View.PLAYLIST_DETAIL);
      setActiveAlbum(null);
      playlists.fetchPlaylistDetails(id);
  }, (deletedId) => {
      if (activePlaylistId === deletedId) {
          setCurrentView(View.PLAYLISTS); 
          setActivePlaylistId(null);
      }
  });

  const filteredSongs = useFilteredSongs(
      currentView, activePlaylistId, committedSearchQuery, webDavLibrary.songs, favorites.songs, 
      freshSongs, history.songs, playlists, favoriteSet, activeAlbum?.songs
  );

  const { sortType, sortDirection, toggleSort, sortedSongs } = useSongSort(filteredSongs);

  // --- Handlers ---
  const syncWithFavorites = (song: Song): Song => {
      let isFav = song.isFavorite;
      if (song.song_id && favoriteSet.has(song.song_id.toString())) isFav = true;
      else if (favoriteSet.has(song.id)) isFav = true;
      else if (song.url && favoriteSet.has(song.url)) isFav = true;
      
      if (song.isFavorite !== isFav) return { ...song, isFavorite: isFav };
      return song;
  };

  const handlePlaySong = (song: Song, openPlayer = false, context?: Song[]) => {
      const syncedSong = syncWithFavorites(song);
      const syncedContext = playbackContext(song, context, sortedSongs).map(syncWithFavorites);
      player.handlePlaySong(syncedSong, syncedContext);
      if (openPlayer) {
          // For mobile, NowPlaying is handled locally in MobileLayout via state
          if (!isMobile) setIsFullScreen(true);
          setIsImmersive(false);
      }
  };

  const handleToggleLike = async (song: Song): Promise<boolean | null> => {
      if (song.source === 'kugou-preview') return null;
      const auth = accountSession.getSnapshot();
      const newStatus = await toggleFavoriteForPlayback(song, {
          toggleLike: favorites.toggleLike,
          isCurrent: () => accountSession.isCurrent(auth),
          setCurrentSong: player.setCurrentSong,
      });
      if (!accountSession.isCurrent(auth)) return null;
      if (newStatus !== null) {
          showToast(newStatus ? "Added to favorites" : "Removed from favorites", newStatus ? "love" : "success");
          
          const updatedSong = { ...song, isFavorite: newStatus };
          if (currentView === View.RECENTLY_PLAYED) history.updateSong(updatedSong);
          else if (currentView === View.PLAYLIST_DETAIL && activePlaylistId) playlists.updatePlaylistTrack(activePlaylistId, song.id, { isFavorite: newStatus });
          
          return newStatus;
      }
      showToast("Failed to update favorites", "error");
      return null;
  };

  const handleContextMenu = (e: React.MouseEvent, song: Song, context?: Song[], theme: 'light' | 'dark' = 'light') => {
      if (song.source === 'kugou-preview') return;
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({
          isOpen: true, x: e.clientX, y: e.clientY,
          song: syncWithFavorites(song), context: context || null, theme
      });
  };

  const executePlaylistAction = async (id: string, actionName: string, callback: (songs: Song[]) => void) => {
      let songs: Song[] = [];
      const pl = playlists.getPlaylist(id);
      if (pl && pl.songs && pl.songs.length > 0) songs = pl.songs;
      else {
          showToast(`Fetching tracks...`, 'info');
          const fetched = await playlists.getPlaylistTracks(id);
          if (fetched) songs = fetched;
      }

      if (songs.length > 0) {
          callback(songs.map(syncWithFavorites));
          if (actionName !== 'Play') showToast(`${actionName}: ${songs.length} songs`, actionName === 'Play Next' ? 'play_next' : 'success');
      } else {
          showToast("Playlist is empty", 'warning');
      }
  };

  // Listeners & Effects
  // Use a Ref to ensure we don't trigger double fetches in Strict Mode
  const isFetchingFresh = useRef(false);

  useEffect(() => {
      if (isFetchingFresh.current) return;
      isFetchingFresh.current = true;

      // Pre-fetch fresh songs for mobile home view
      setFreshLoading(true);
      apiClient.getNewArrivals(50)
        .then(data => setFreshSongs(data.list.map(mapApiSongToSong)))
        .catch(err => console.warn(err))
        .finally(() => {
            setFreshLoading(false);
            isFetchingFresh.current = false;
        });
  }, []);

  useEffect(() => {
      const handleCustomPlay = (e: Event) => {
          const detail = (e as CustomEvent).detail;
          if (detail && detail.song) handlePlaySong(detail.song as Song, true, detail.context as Song[]);
      };
      window.addEventListener('play-song', handleCustomPlay);
      return () => window.removeEventListener('play-song', handleCustomPlay);
  }, [player.handlePlaySong, favoriteSet]);

  const shortcutActions = useMemo(() => ({
      togglePlayPause: () => player.setIsPlaying(!player.isPlaying),
      toggleFullScreen: () => setIsFullScreen(prev => !prev),
      toggleImmersive: () => {
          if (!isFullScreen) { setIsFullScreen(true); setIsImmersive(true); } 
          else setIsImmersive(prev => !prev);
      },
      toggleLike: () => { if (player.currentSong) handleToggleLike(player.currentSong); },
      closeOverlays: () => {
          if (overlays.isSettingsOpen) { overlays.setIsSettingsOpen(false); return true; }
          if (isImmersive) { setIsImmersive(false); return true; }
          if (isFullScreen) { setIsFullScreen(false); return true; }
          if (isSearchOpen) { setIsSearchOpen(false); return true; }
          if (isQueueOpen) { setIsQueueOpen(false); return true; }
          if (activeCloudSource) { setActiveCloudSource(null); return true; }
          return false;
      },
      showToast
  }), [overlays.isSettingsOpen, player.isPlaying, isFullScreen, isImmersive, isSearchOpen, isQueueOpen, activeCloudSource, player.currentSong]);

  useKeyboardShortcuts(playerReader, shortcutActions);

  // Render Strategy:
  // If Screen width < 768px -> Render MobileLayout
  // Else -> Render MainLayout (Desktop)
  
  // One editor, one shared manager, same first child in both responsive branches.
  const editPlaylist = playlistModalState.playlistId ? playlists.getPlaylist(playlistModalState.playlistId) : null;
  const playlistModal = playlistModalState.isOpen ? (
      playlistModalState.mode === 'edit' && editPlaylist
        ? <PlaylistEditModal key={editPlaylist.id} playlist={editPlaylist} savePlaylist={playlists.savePlaylist} onClose={closeModals} />
        : playlistModalState.mode === 'create'
          ? <CreatePlaylistModal onClose={closeModals} onSubmit={handlePlaylistModalSubmit} />
          : null
  ) : null;

  const settingsNavigation = { isSettingsOpen: overlays.isSettingsOpen, onOpenSettings: () => overlays.setIsSettingsOpen(true), onCloseSettings: () => overlays.setIsSettingsOpen(false) };
  const sharedOverlays = <AppOverlays overlays={overlays} generation={profileData.session.generation} isMobile={isMobile} player={player} syncWithFavorites={syncWithFavorites} showToast={showToast} downloads={downloads} playlists={playlists} openCreateModal={openCreateModal} currentView={currentView} activePlaylistId={activePlaylistId} webDavLibrary={webDavLibrary} handleToggleLike={handleToggleLike} handlePlaySong={handlePlaySong} deletePlaylistState={deletePlaylistState} closeModals={closeModals} executeDeletePlaylist={executeDeletePlaylist} />;

  if (visibleGeneration !== profileData.session.generation) return <div role="status" className="p-8 text-slate-500">正在切换账号…</div>;
  if (isMobile) {
      return (
          <TransferActivityContext.Provider value={transferActivity}>
          <SettingsNavigationContext.Provider value={settingsNavigation}>
            {playlistModal}
            <MobileLayout
                key={profileData.session.generation}
                profileData={profileData}
                onProfileCollection={onProfileCollection}
                downloadEntry={downloadEntry}
                currentView={currentView}
                activePlaylistId={activePlaylistId} // Pass active ID
                activeAlbum={activeAlbum} // Pass active Album
                sortedSongs={sortedSongs} // Pass sorted/filtered songs for list views
                onNavigate={handleNavigate}
                onNavigatePlaylist={handlePlaylistNavigate} // Pass playlist nav handler
                onPlayAlbum={handleAlbumNavigate}
                historySongs={history.songs}
                historyLoading={history.isLoading} // PASS HISTORY LOADING STATE
                historyHasMore={history.hasMore} // NEW: PASS HAS MORE
                onLoadHistory={history.loadMore} // NEW: PASS LOAD MORE
                freshSongs={freshSongs}
                freshLoading={freshLoading} // PASS FRESH LOADING STATE
                playlists={playlists.playlists}
                albums={albums.albums} // PASS ALBUMS
                handlePlaySong={handlePlaySong}
                handleToggleLike={handleToggleLike}
                webDavLibrary={webDavLibrary}
                activeCloudSource={activeCloudSource}
                setActiveCloudSource={setActiveCloudSource}
                downloads={downloads} // Pass downloads hook to MobileLayout
                uploads={uploads}
                toggleSort={toggleSort}
                sortType={sortType}
                sortDirection={sortDirection}
                handleContextMenu={handleContextMenu} // PASS CONTEXT MENU HANDLER
                onCreatePlaylist={openCreateModal} // Pass create playlist handler
                onEditPlaylist={openEditModal}
                onDeletePlaylist={openDeleteModal} // Pass delete handler
                // Search Props
                searchQuery={committedSearchQuery} // Pass Search Query
                onSearch={handleSearch} // Pass Search Handler
                favoriteSet={favoriteSet} // Pass favoriteSet
            />
            
            {sharedOverlays}
          </SettingsNavigationContext.Provider>
          </TransferActivityContext.Provider>
      );
  }

  return (
    <TransferActivityContext.Provider value={transferActivity}>
      <SettingsNavigationContext.Provider value={settingsNavigation}>
      {playlistModal}
      <MainLayout
          key={profileData.session.generation}
          profileData={profileData}
          onProfileCollection={onProfileCollection}
          downloadEntry={downloadEntry}

          currentView={currentView}
          activePlaylistId={activePlaylistId}
          activeAlbum={activeAlbum}
          activeCloudSource={activeCloudSource}
          isFullScreen={isFullScreen}
          isImmersive={isImmersive}
          isQueueOpen={isQueueOpen}
          isSearchOpen={isSearchOpen}
          isProfileOpen={isProfileOpen}
          searchQuery={searchQuery}
          committedSearchQuery={committedSearchQuery}
          
          onNavigate={handleNavigate}
          onNavigatePlaylist={handlePlaylistNavigate}
          onPlayAlbum={handleAlbumNavigate}
          setSearchQuery={setSearchQuery}
          setCommittedSearchQuery={setCommittedSearchQuery}
          setIsSearchOpen={setIsSearchOpen}
          setIsProfileOpen={setIsProfileOpen}
          setIsQueueOpen={setIsQueueOpen}
          setIsFullScreen={setIsFullScreen}
          setIsImmersive={setIsImmersive}
          setActiveCloudSource={setActiveCloudSource}
          executeSearch={handleSearch}

          playlists={playlists}
          favorites={favorites}
          history={history}
          webDavLibrary={webDavLibrary}
          downloads={downloads}
          uploads={uploads}
          freshSongs={freshSongs}
          sortedSongs={sortedSongs}

          openCreateModal={openCreateModal}
          openDeleteModal={openDeleteModal}
          openEditModal={openEditModal}
          handlePlaySong={handlePlaySong}
          handleContextMenu={handleContextMenu}
          handleToggleLike={handleToggleLike}
          executePlaylistAction={executePlaylistAction}

          sortType={sortType}
          sortDirection={sortDirection}
          toggleSort={toggleSort}
      />

      {sharedOverlays}
    </SettingsNavigationContext.Provider>
    </TransferActivityContext.Provider>
  );
};

const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => !!localStorage.getItem(TOKEN_KEY));

  useEffect(() => {
    const handleAuthExpired = () => setIsAuthenticated(false);
    const handleStorage = (event: StorageEvent) => {
      if (event.key === TOKEN_KEY || event.key === null) setIsAuthenticated(!!localStorage.getItem(TOKEN_KEY));
    };
    window.addEventListener('auth:expired', handleAuthExpired);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('auth:expired', handleAuthExpired);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  if (!isAuthenticated) {
    return <AuthPage onSuccess={() => setIsAuthenticated(true)} />;
  }

  return (
    <ToastProvider>
      <PlayerProvider>
        <WebUpgradeProvider><ManualLyricsProvider><InnerApp /></ManualLyricsProvider></WebUpgradeProvider>
      </PlayerProvider>
    </ToastProvider>
  );
};

export default App;
