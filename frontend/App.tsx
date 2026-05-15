
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, Song, CloudSourceType } from './types';

// Contexts
import { ToastProvider, useToast } from './contexts/ToastContext';
import { PlayerProvider, usePlayerContext } from './contexts/PlayerContext';

// Components
import { MainLayout } from './components/layout/MainLayout';
import { MobileLayout } from './components/mobile/MobileLayout'; // Import Mobile Layout
import { CreatePlaylistModal } from './components/CreatePlaylistModal';
import { ConfirmModal } from './components/common/ConfirmModal';
import { SongContextMenu } from './components/SongContextMenu';
import { SongInfoModal } from './components/SongInfoModal'; 
import { ShareModal } from './components/ShareModal';
import { MetadataEditModal } from './components/MetadataEditModal';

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
import { apiClient, resolveFileUrl, mapApiSongToSong, TOKEN_KEY } from './utils/apiClient';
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
  const [currentView, setCurrentView] = useState<View>(View.HOME);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [activeAlbum, setActiveAlbum] = useState<{ info: any, songs: Song[] } | null>(null);
  
  const [searchQuery, setSearchQuery] = useState('');
  const [committedSearchQuery, setCommittedSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isImmersive, setIsImmersive] = useState(false);
  const [activeCloudSource, setActiveCloudSource] = useState<CloudSourceType>(null);
  const [freshSongs, setFreshSongs] = useState<Song[]>([]);
  const [freshLoading, setFreshLoading] = useState(true); // New Loading State

  // Modals State
  const [contextMenu, setContextMenu] = useState<{
    isOpen: boolean; x: number; y: number; song: Song | null; context: Song[] | null; theme?: 'light' | 'dark';
  }>({ isOpen: false, x: 0, y: 0, song: null, context: null, theme: 'light' });

  const [infoModalState, setInfoModalState] = useState<{ isOpen: boolean, song: Song | null }>({ isOpen: false, song: null });
  const [shareModalState, setShareModalState] = useState<{ isOpen: boolean, song: Song | null }>({ isOpen: false, song: null });
  const [metadataModalState, setMetadataModalState] = useState<{ isOpen: boolean, song: Song | null }>({ isOpen: false, song: null });

  // Hooks
  const { showToast } = useToast();
  const player = usePlayerContext(); // From Context
  const playlists = usePlaylists();
  const favorites = useFavorites();
  const history = useHistory();
  const webDavLibrary = useLibrary();
  const downloads = useDownloads();
  const uploads = useUploads();
  const albums = useAlbums(); // Use albums hook

  const favoriteSet = useMemo(() => {
      const set = new Set<string>(favorites.songs.map(s => s.song_id ? s.song_id.toString() : s.id));
      favorites.songs.forEach(s => { if (s.url) set.add(s.url); });
      return set;
  }, [favorites.songs]);

  const { 
    playlistModalState, deletePlaylistState, openCreateModal, openEditModal, openDeleteModal, closeModals, 
    handlePlaylistModalSubmit, executeDeletePlaylist 
  } = usePlaylistOperations(playlists, showToast, (id) => {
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
      freshSongs, playlists, favoriteSet, activeAlbum?.songs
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

  const handleNavigate = (view: View) => {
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

  const handlePlaylistNavigate = (id: string) => {
      setActivePlaylistId(id);
      setActiveAlbum(null);
      setCurrentView(View.PLAYLIST_DETAIL);
      setSearchQuery('');
      setCommittedSearchQuery('');
      setIsFullScreen(false);
      setIsImmersive(false);
      playlists.fetchPlaylistDetails(id);
  };

  const handleAlbumNavigate = async (id: string) => {
      setActivePlaylistId(null);
      setSearchQuery('');
      setCommittedSearchQuery('');
      setIsFullScreen(false);
      setIsImmersive(false);
      showToast("Loading album...", "info");
      try {
          const data = await apiClient.getAlbumDetail(id);
          
          // Resolve Cover URL
          if (data.info && data.info.coverUrl) {
              data.info.coverUrl = resolveFileUrl(data.info.coverUrl);
          }

          const mappedSongs = data.tracks.map(mapApiSongToSong);
          mappedSongs.forEach((s, idx) => { s.trackNumber = idx + 1; });
          setActiveAlbum({ info: data.info, songs: mappedSongs });
          setCurrentView(View.PLAYLIST_DETAIL);
      } catch (e) {
          showToast("Failed to load album", "error");
      }
  };

  const handleSearch = (term?: string) => {
      const q = term || searchQuery;
      if (q.trim()) {
          setSearchQuery(q);
          setCommittedSearchQuery(q);
          setCurrentView(View.SEARCH_RESULT);
          setIsSearchOpen(false);
          setIsFullScreen(false);
          setIsImmersive(false);
      }
  };

  const handlePlaySong = (song: Song, openPlayer = false, context?: Song[]) => {
      const syncedSong = syncWithFavorites(song);
      const syncedContext = context ? context.map(syncWithFavorites) : sortedSongs;
      player.handlePlaySong(syncedSong, syncedContext);
      if (openPlayer) {
          // For mobile, NowPlaying is handled locally in MobileLayout via state
          if (!isMobile) setIsFullScreen(true);
          setIsImmersive(false);
      }
  };

  const handleToggleLike = async (song: Song): Promise<boolean | null> => {
      const result = await favorites.toggleLike(song);
      if (result.success && result.isFavorite !== undefined) {
          const newStatus = result.isFavorite;
          showToast(newStatus ? "Added to favorites" : "Removed from favorites", newStatus ? "love" : "success");
          
          const updatedSong = { ...song, isFavorite: newStatus };
          if (player.currentSong?.id === song.id) player.setCurrentSong(updatedSong);
          if (currentView === View.RECENTLY_PLAYED) history.updateSong(updatedSong);
          else if (currentView === View.PLAYLIST_DETAIL && activePlaylistId) playlists.updatePlaylistTrack(activePlaylistId, song.id, { isFavorite: newStatus });
          
          return newStatus;
      }
      showToast("Failed to update favorites", "error");
      return null;
  };

  const handleContextMenu = (e: React.MouseEvent, song: Song, context?: Song[], theme: 'light' | 'dark' = 'light') => {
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
          if (isImmersive) { setIsImmersive(false); return true; }
          if (isFullScreen) { setIsFullScreen(false); return true; }
          if (isSearchOpen) { setIsSearchOpen(false); return true; }
          if (isQueueOpen) { setIsQueueOpen(false); return true; }
          if (activeCloudSource) { setActiveCloudSource(null); return true; }
          return false;
      },
      showToast
  }), [player.isPlaying, isFullScreen, isImmersive, isSearchOpen, isQueueOpen, activeCloudSource, player.currentSong]);

  useKeyboardShortcuts(player, shortcutActions);

  // Render Strategy:
  // If Screen width < 768px -> Render MobileLayout
  // Else -> Render MainLayout (Desktop)
  
  if (isMobile) {
      return (
          <>
            <MobileLayout 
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
                onDeletePlaylist={openDeleteModal} // Pass delete handler
                // Search Props
                searchQuery={committedSearchQuery} // Pass Search Query
                onSearch={handleSearch} // Pass Search Handler
                favoriteSet={favoriteSet} // Pass favoriteSet
            />
            
            {/* Global Modals for Mobile */}
            {contextMenu.isOpen && contextMenu.song && (
                <SongContextMenu 
                    x={contextMenu.x} y={contextMenu.y} song={contextMenu.song} theme={contextMenu.theme}
                    onClose={() => setContextMenu({ ...contextMenu, isOpen: false })}
                    onPlay={() => handlePlaySong(contextMenu.song!)}
                    onPlayNext={(s) => { player.handlePlayNext(syncWithFavorites(s)); showToast("下一首播放", "play_next"); }} 
                    onDownload={(s) => {
                        downloads.handleStartDownload(s);
                        showToast("已加入下载队列", "download_start");
                    }}
                    playlists={playlists.playlists}
                    onAddToPlaylist={(pid, s) => playlists.addToPlaylist(pid, s).then(ok => ok && showToast("Added to playlist", "success"))}
                    onCreatePlaylist={openCreateModal}
                    onRemoveFromPlaylist={
                        (contextMenu.theme !== 'dark' && currentView === View.PLAYLIST_DETAIL && activePlaylistId && !activePlaylistId.startsWith('album-')) 
                        ? (s) => playlists.removeFromPlaylist(activePlaylistId!, s).then(ok => ok && showToast("Removed", "success")) : undefined
                    }
                    onRemoveLocal={(s) => {
                        if (currentView === View.RECENTLY_PLAYED) history.removeSong(s.id);
                        else if (currentView === View.CLOUD_DISK) { webDavLibrary.removeSong(s.id); window.dispatchEvent(new CustomEvent('delete-local-song', { detail: { id: s.id } })); }
                        showToast("Removed from list", "success");
                    }}
                    onToggleLike={handleToggleLike}
                    onInfo={(s) => { setInfoModalState({ isOpen: true, song: s }); setContextMenu(prev => ({ ...prev, isOpen: false })); }}
                    onShare={(s) => { setShareModalState({ isOpen: true, song: s }); setContextMenu(prev => ({ ...prev, isOpen: false })); }}
                    onEdit={(s) => { setMetadataModalState({ isOpen: true, song: s }); setContextMenu(prev => ({ ...prev, isOpen: false })); }}
                    isMobile={true}
                />
            )}

            {infoModalState.isOpen && infoModalState.song && <SongInfoModal song={infoModalState.song} onClose={() => setInfoModalState({ ...infoModalState, isOpen: false })} />}
            {shareModalState.isOpen && shareModalState.song && <ShareModal song={shareModalState.song} onClose={() => setShareModalState({ ...shareModalState, isOpen: false })} />}
            {metadataModalState.isOpen && metadataModalState.song && <MetadataEditModal song={metadataModalState.song} onClose={() => setMetadataModalState({ ...metadataModalState, isOpen: false })} />}
            {playlistModalState.isOpen && <CreatePlaylistModal mode={playlistModalState.mode} initialName={playlistModalState.initialName} initialDescription={playlistModalState.initialDesc} onClose={closeModals} onSubmit={handlePlaylistModalSubmit} />}
            <ConfirmModal isOpen={deletePlaylistState.isOpen} onClose={closeModals} onConfirm={executeDeletePlaylist} title="Delete Playlist?" message="This action cannot be undone." isDanger />
          </>
      );
  }

  return (
    <>
      <MainLayout 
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

      {/* Global Overlays */}
      {contextMenu.isOpen && contextMenu.song && (
          <SongContextMenu 
              x={contextMenu.x} y={contextMenu.y} song={contextMenu.song} theme={contextMenu.theme}
              onClose={() => setContextMenu({ ...contextMenu, isOpen: false })}
              onPlay={() => handlePlaySong(contextMenu.song!)}
              onPlayNext={(s) => { player.handlePlayNext(syncWithFavorites(s)); showToast("下一首播放", "play_next"); }} 
              onDownload={(s) => {
                  downloads.handleStartDownload(s);
                  showToast("已加入下载队列", "download_start");
              }}
              playlists={playlists.playlists}
              onAddToPlaylist={(pid, s) => playlists.addToPlaylist(pid, s).then(ok => ok && showToast("Added to playlist", "success"))}
              onCreatePlaylist={openCreateModal}
              onRemoveFromPlaylist={
                  (contextMenu.theme !== 'dark' && currentView === View.PLAYLIST_DETAIL && activePlaylistId && !activePlaylistId.startsWith('album-')) 
                  ? (s) => playlists.removeFromPlaylist(activePlaylistId!, s).then(ok => ok && showToast("Removed", "success")) : undefined
              }
              onRemoveLocal={(s) => {
                  if (currentView === View.RECENTLY_PLAYED) history.removeSong(s.id);
                  else if (currentView === View.CLOUD_DISK) { webDavLibrary.removeSong(s.id); window.dispatchEvent(new CustomEvent('delete-local-song', { detail: { id: s.id } })); }
                  showToast("Removed from list", "success");
              }}
              onToggleLike={handleToggleLike}
              onInfo={(s) => { setInfoModalState({ isOpen: true, song: s }); setContextMenu(prev => ({ ...prev, isOpen: false })); }}
              onShare={(s) => { setShareModalState({ isOpen: true, song: s }); setContextMenu(prev => ({ ...prev, isOpen: false })); }}
              onEdit={(s) => { setMetadataModalState({ isOpen: true, song: s }); setContextMenu(prev => ({ ...prev, isOpen: false })); }}
              isMobile={false} // Desktop mode
          />
      )}

      {infoModalState.isOpen && infoModalState.song && <SongInfoModal song={infoModalState.song} onClose={() => setInfoModalState({ ...infoModalState, isOpen: false })} />}
      {shareModalState.isOpen && shareModalState.song && <ShareModal song={shareModalState.song} onClose={() => setShareModalState({ ...shareModalState, isOpen: false })} />}
      {metadataModalState.isOpen && metadataModalState.song && <MetadataEditModal song={metadataModalState.song} onClose={() => setMetadataModalState({ ...metadataModalState, isOpen: false })} />}
      {playlistModalState.isOpen && <CreatePlaylistModal mode={playlistModalState.mode} initialName={playlistModalState.initialName} initialDescription={playlistModalState.initialDesc} onClose={closeModals} onSubmit={handlePlaylistModalSubmit} />}
      <ConfirmModal isOpen={deletePlaylistState.isOpen} onClose={closeModals} onConfirm={executeDeletePlaylist} title="Delete Playlist?" message="This action cannot be undone." isDanger />
    </>
  );
};

const App: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => !!localStorage.getItem(TOKEN_KEY));

  useEffect(() => {
    const handleAuthExpired = () => setIsAuthenticated(false);
    window.addEventListener('auth:expired', handleAuthExpired);
    return () => window.removeEventListener('auth:expired', handleAuthExpired);
  }, []);

  if (!isAuthenticated) {
    return <AuthPage onSuccess={() => setIsAuthenticated(true)} />;
  }

  return (
    <ToastProvider>
      <PlayerProvider>
        <InnerApp />
      </PlayerProvider>
    </ToastProvider>
  );
};

export default App;
