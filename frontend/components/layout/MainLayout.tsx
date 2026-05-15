
import React from 'react';
import { Sidebar } from '../Sidebar';
import { Header } from '../Header';
import { PlayerControl } from '../PlayerControl';
import { NowPlaying } from '../NowPlaying';
import { PlaybackQueue } from '../PlaybackQueue';
import { ViewContainer } from './ViewContainer';
import { usePlayerContext } from '../../contexts/PlayerContext';
import { View, Song } from '../../types';

interface MainLayoutProps {
  // Navigation State
  currentView: View;
  activePlaylistId: string | null;
  activeAlbum: any;
  activeCloudSource: any;
  isFullScreen: boolean;
  isImmersive: boolean;
  isQueueOpen: boolean;
  isSearchOpen: boolean;
  isProfileOpen: boolean;
  searchQuery: string;
  committedSearchQuery: string;
  
  // Setters / Actions
  onNavigate: (view: View) => void;
  onNavigatePlaylist: (id: string) => void;
  onPlayAlbum: (id: string) => void;
  setSearchQuery: (val: string) => void;
  setCommittedSearchQuery: (val: string) => void;
  setIsSearchOpen: (val: boolean) => void;
  setIsProfileOpen: (val: boolean) => void;
  setIsQueueOpen: (val: boolean) => void;
  setIsFullScreen: (val: boolean) => void;
  setIsImmersive: (val: boolean) => void;
  setActiveCloudSource: (val: any) => void;
  executeSearch: (term?: string) => void;

  // Data (Passed from App)
  playlists: any;
  favorites: any;
  history: any;
  webDavLibrary: any;
  downloads: any;
  uploads: any;
  freshSongs: any;
  sortedSongs: Song[];
  
  // Handlers
  openCreateModal: () => void;
  openDeleteModal: (id: string) => void;
  openEditModal: (id: string) => void;
  handlePlaySong: (song: Song, openPlayer?: boolean, context?: Song[]) => void;
  handleContextMenu: (e: React.MouseEvent, song: Song, context?: Song[], theme?: 'light' | 'dark') => void;
  handleToggleLike: (song: Song) => Promise<boolean | null>;
  executePlaylistAction: (id: string, action: string, cb: (s: Song[]) => void) => void;
  
  // Sort
  sortType: any;
  sortDirection: any;
  toggleSort: any;
}

export const MainLayout: React.FC<MainLayoutProps> = (props) => {
  const player = usePlayerContext();

  // Helper to handle play next logic which interacts with player context
  const handlePlayNext = (song: Song) => {
      // Sync like logic is handled in App.tsx wrapper if needed, 
      // but here we just call player method directly for simplicity if no sync needed,
      // OR we call a passed handler if we need to sync favorites state first.
      // For now, direct:
      player.handlePlayNext(song);
  };

  return (
    <div className="flex flex-col h-screen bg-white text-slate-800 font-sans overflow-x-auto overflow-y-hidden min-w-[960px]">
        <div className="flex flex-1 overflow-hidden min-w-[960px]">
            <Sidebar 
                activeView={props.currentView}
                onNavigate={props.onNavigate}
                playlists={props.playlists.playlists}
                activePlaylistId={props.activePlaylistId}
                onNavigatePlaylist={props.onNavigatePlaylist}
                onCreatePlaylist={props.openCreateModal}
                onPlayPlaylist={(id) => props.executePlaylistAction(id, 'Play', (songs) => props.handlePlaySong(songs[0], true, songs))}
                onPlayNext={(id) => props.executePlaylistAction(id, 'Play Next', (songs) => player.handlePlayNextBatch(songs))}
                onAddToQueue={(id) => props.executePlaylistAction(id, 'Add to Queue', (songs) => player.handleAddToQueue(songs))}
                onDeletePlaylist={props.openDeleteModal}
                onRenamePlaylist={props.openEditModal}
                playingPlaylistId={null} 
                isPlaying={player.isPlaying}
                onReorderPlaylist={props.playlists.reorderPlaylists} 
            />
            
            <div className="flex-1 flex flex-col min-w-0 bg-slate-50 relative">
                <Header 
                    currentView={props.currentView}
                    onNavigate={props.onNavigate}
                    inputValue={props.searchQuery}
                    setInputValue={props.setSearchQuery}
                    isSearchOpen={props.isSearchOpen}
                    setIsSearchOpen={props.setIsSearchOpen}
                    executeSearch={props.executeSearch}
                    isProfileOpen={props.isProfileOpen}
                    setIsProfileOpen={props.setIsProfileOpen}
                />
                
                <main className="flex-1 overflow-hidden relative">
                    <ViewContainer 
                        {...props}
                        historySongs={props.history.songs}
                        historyLoading={props.history.isLoading}
                        isLibrarySyncing={props.webDavLibrary.isLoading}
                    />
                </main>

                <PlayerControl 
                    currentSong={player.currentSong}
                    isPlaying={player.isPlaying}
                    onPlayPause={() => player.setIsPlaying(!player.isPlaying)}
                    isFullScreen={props.isFullScreen}
                    isImmersive={props.isImmersive}
                    onToggleFullScreen={() => props.setIsFullScreen(!props.isFullScreen)}
                    currentTime={player.currentTime}
                    duration={player.duration}
                    volume={player.volume}
                    onSeek={player.handleSeek}
                    onVolumeChange={player.handleVolumeChange}
                    playMode={player.playMode}
                    onToggleMode={player.togglePlayMode}
                    onNext={player.handleNext}
                    onPrev={player.handlePrev}
                    isBuffering={player.isBuffering}
                    onToggleQueue={(e) => { e.stopPropagation(); props.setIsQueueOpen(!props.isQueueOpen); }}
                    onToggleLike={props.handleToggleLike}
                    onDownload={(s) => props.downloads.handleStartDownload(s)}
                    onMoreOptions={(e, song) => props.handleContextMenu(e, song, undefined, 'dark')}
                />

                {props.isFullScreen && player.currentSong && (
                    <NowPlaying 
                        song={player.currentSong}
                        playQueue={player.playQueue}
                        onPlay={(s) => props.handlePlaySong(s, true)}
                        onClose={() => { props.setIsFullScreen(false); props.setIsImmersive(false); }}
                        isPlaying={player.isPlaying}
                        isBuffering={player.isBuffering}
                        currentTime={player.currentTime}
                        onSeek={player.handleSeek}
                        isImmersive={props.isImmersive}
                        onToggleImmersive={() => props.setIsImmersive(!props.isImmersive)}
                    />
                )}
                
                <PlaybackQueue 
                    isOpen={props.isQueueOpen}
                    onClose={() => props.setIsQueueOpen(false)}
                    songs={player.playQueue}
                    currentSong={player.currentSong}
                    isPlaying={player.isPlaying}
                    onPlay={(s) => props.handlePlaySong(s)}
                    onRemove={player.handleRemoveFromQueue}
                    onClear={player.handleClearQueue}
                    playMode={player.playMode}
                    onToggleMode={player.togglePlayMode}
                    onPlayNext={handlePlayNext} 
                    theme={props.isFullScreen ? 'dark' : 'light'}
                />
            </div>
        </div>
    </div>
  );
};
