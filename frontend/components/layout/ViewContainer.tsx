
import React from 'react';
import { View, Song, Playlist, CloudSourceType } from '../../types';
import { SortType, SortDirection } from '../../hooks/useSongSort';
import { motion, AnimatePresence } from 'framer-motion';

// Views
import { Home } from '../Home';
import { RecentlyPlayed } from '../RecentlyPlayed';
import { PlaylistDetail } from '../PlaylistDetail';
import { CloudDisk } from '../CloudDisk';
import { LocalDownloads } from '../LocalDownloads';
import { SearchResults } from '../SearchResults';
import { usePlayerContext } from '../../contexts/PlayerContext'; // Import player context
import { useToast } from '../../contexts/ToastContext';

interface ViewContainerProps {
  currentView: View;
  activePlaylistId: string | null;
  activeAlbum: { info: any, songs: Song[] } | null;
  activeCloudSource: CloudSourceType;
  // Navigation Actions
  onNavigate: (view: View) => void;
  onPlayAlbum: (id: string) => void;
  // Data
  historySongs: Song[];
  historyLoading: boolean;
  isLibrarySyncing: boolean;
  freshSongs: Song[];
  playlists: any; // PlaylistManager
  favorites: any;
  webDavLibrary: any;
  downloads: any;
  uploads: any;
  // Filtered & Sorted Data
  sortedSongs: Song[];
  // Actions
  handlePlaySong: (song: Song, openPlayer?: boolean, context?: Song[]) => void;
  handleContextMenu: (e: React.MouseEvent, song: Song, context?: Song[]) => void;
  handleToggleLike: (song: Song) => Promise<boolean | null>;
  // State Setters
  setActiveCloudSource: (source: CloudSourceType) => void;
  // Sort Props
  sortType: SortType;
  sortDirection: SortDirection;
  toggleSort: (type: SortType) => void;
  // Committed Search Query (for Search Results view)
  committedSearchQuery: string;
}

// Workaround for framer-motion type mismatch in some environments
const MotionDiv = motion.div as any;

export const ViewContainer: React.FC<ViewContainerProps> = ({
  currentView,
  activePlaylistId,
  activeAlbum,
  activeCloudSource,
  onNavigate,
  onPlayAlbum,
  historySongs,
  historyLoading,
  isLibrarySyncing,
  freshSongs,
  playlists,
  favorites,
  webDavLibrary,
  downloads,
  uploads,
  sortedSongs,
  handlePlaySong,
  handleContextMenu,
  handleToggleLike,
  setActiveCloudSource,
  sortType,
  sortDirection,
  toggleSort,
  committedSearchQuery
}) => {
  const player = usePlayerContext(); // Access player for Play Next
  const { showToast } = useToast();

  const handlePlayNext = (song: Song) => {
      // Direct call to player context
      player.handlePlayNext(song);
      // Toast is handled by MainLayout logic usually, but here we invoke logic.
      // Ideally, we'd trigger a toast here, but we don't have showToast prop.
      // Assuming user feedback is secondary or handled by the parent components re-using this logic.
      // We will rely on visual queue update.
  };
  
  const renderContent = () => {
      switch (currentView) {
          case View.HOME:
              return (
                  <Home 
                    onNavigate={onNavigate} 
                    onPlayAlbum={onPlayAlbum} 
                    historySongs={historySongs}
                    historyLoading={historyLoading}
                    isLibrarySyncing={webDavLibrary.isLoading}
                  />
              );
          case View.RECENTLY_PLAYED:
              return (
                  <RecentlyPlayed 
                      songs={sortedSongs.length > 0 ? sortedSongs : historySongs} 
                      isLoading={false} 
                      isLoadingMore={false}
                      hasMore={false}
                      error={null}
                      currentSongId={null} 
                      isPlaying={false} 
                      onPlay={handlePlaySong}
                      onContextMenu={handleContextMenu}
                      onToggleLike={handleToggleLike} 
                      onLoadMore={() => {}}
                      onRefresh={() => {}}
                      onBack={() => onNavigate(View.HOME)}
                      // Pass Sort Props
                      currentSort={sortType}
                      sortDirection={sortDirection}
                      onSort={toggleSort}
                  />
              );
          case View.FAVORITES:
             return (
                 <PlaylistDetail 
                    playlist={{ id: 'favorites', name: 'My Collection', trackCount: favorites.songs.length, songs: favorites.songs }}
                    songs={sortedSongs} 
                    currentSongId={null} 
                    isPlaying={false}
                    onPlay={(s, o) => handlePlaySong(s, o, sortedSongs)}
                    onContextMenu={handleContextMenu}
                    currentSort={sortType}
                    sortDirection={sortDirection}
                    onSort={toggleSort}
                    onUpdate={async () => false} 
                    onToggleLike={handleToggleLike}
                    // Removed variant="simple" to restore desktop layout
                    onPlayNext={handlePlayNext}
                 />
             );
          case View.FRESH_ARRIVALS:
             return (
                 <PlaylistDetail 
                    playlist={{ 
                        id: 'fresh-arrivals', 
                        name: 'Fresh Arrivals', 
                        description: 'The latest 50 tracks added to your library.', 
                        coverUrl: freshSongs.length > 0 ? freshSongs[0].coverUrl : '', 
                        trackCount: freshSongs.length, 
                        songs: freshSongs 
                    }}
                    songs={sortedSongs}
                    currentSongId={null}
                    isPlaying={false}
                    onPlay={(s, o) => handlePlaySong(s, o, sortedSongs)}
                    onContextMenu={handleContextMenu}
                    currentSort={sortType}
                    sortDirection={sortDirection}
                    onSort={toggleSort}
                    onUpdate={async () => false}
                    onToggleLike={handleToggleLike}
                    // Keep simple for Fresh Arrivals as it might be intended, or remove if user wants consistent desktop experience
                    variant="simple"
                    onBack={() => onNavigate(View.HOME)}
                    onPlayNext={handlePlayNext}
                 />
             );
          case View.PLAYLIST_DETAIL:
             let pl = null;
             
             if (activeAlbum && activeAlbum.info) {
                 pl = {
                     id: activeAlbum.info.id,
                     name: activeAlbum.info.name || activeAlbum.info.title || 'Unknown Album',
                     description: `${activeAlbum.info.artist || 'Unknown Artist'} • ${activeAlbum.info.songCount || 0} Songs`,
                     coverUrl: activeAlbum.info.coverUrl,
                     trackCount: activeAlbum.songs.length,
                     songs: sortedSongs,
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString()
                 };
             } else {
                 pl = playlists.getPlaylist(activePlaylistId);
             }

             return (
                 <PlaylistDetail 
                    playlist={pl}
                    songs={sortedSongs}
                    currentSongId={null}
                    isPlaying={false}
                    onPlay={(s, o) => handlePlaySong(s, o, sortedSongs)}
                    onContextMenu={handleContextMenu}
                    currentSort={sortType}
                    sortDirection={sortDirection}
                    onSort={toggleSort}
                    onUpdate={activeAlbum ? async () => false : playlists.updatePlaylist} 
                    onToggleLike={handleToggleLike}
                    variant="default" 
                    onBack={activeAlbum ? () => onNavigate(View.HOME) : undefined}
                    onPlayNext={handlePlayNext}
                 />
             );
          case View.CLOUD_DISK:
             return (
                 <CloudDisk 
                    songs={sortedSongs}
                    currentSongId={null}
                    isPlaying={false}
                    onPlay={(s, o, ctx) => handlePlaySong(s, o, ctx || sortedSongs)}
                    activeSource={activeCloudSource}
                    onSourceChange={setActiveCloudSource}
                    onContextMenu={handleContextMenu}
                    currentSort={sortType}
                    sortDirection={sortDirection}
                    onSort={toggleSort}
                    onStartUpload={uploads.startUpload}
                    uploadQueue={uploads.uploadQueue}
                    onToggleLike={handleToggleLike} 
                    favoriteSet={new Set()} 
                    showToast={showToast} 
                    onRefreshWebDav={webDavLibrary.loadData}
                    onSaveWebDavConfig={webDavLibrary.updateConfig}
                    webDavLoading={webDavLibrary.isLoading}
                 />
             );
          case View.LOCAL_DOWNLOADS:
              return (
                  <LocalDownloads 
                      downloads={downloads.downloadQueue}
                      uploads={uploads.uploadQueue}
                      onPause={downloads.handleDownloadAction.pause}
                      onResume={downloads.handleDownloadAction.resume}
                      onRemoveDownload={downloads.handleDownloadAction.remove}
                      onPlay={(s) => handlePlaySong(s, true)}
                      onClearCompletedDownloads={downloads.handleDownloadAction.clearCompleted}
                      onStartUpload={uploads.startUpload}
                      onRemoveUpload={uploads.removeUpload}
                      onClearCompletedUploads={uploads.clearCompleted}
                      showToast={showToast}
                  />
              );
          case View.SEARCH_RESULT:
              return (
                  <SearchResults 
                      query={committedSearchQuery}
                      currentSongId={null}
                      isPlaying={false}
                      onPlay={handlePlaySong}
                      onContextMenu={handleContextMenu}
                      onToggleLike={handleToggleLike} 
                  />
              );
          default:
              return null;
      }
  };

  return (
      <AnimatePresence mode="wait">
          <MotionDiv
              key={currentView + (activePlaylistId || '')}
              initial={{ opacity: 0, y: 15, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -15, scale: 0.99 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="h-full w-full overflow-hidden"
          >
              {renderContent()}
          </MotionDiv>
      </AnimatePresence>
  );
};
